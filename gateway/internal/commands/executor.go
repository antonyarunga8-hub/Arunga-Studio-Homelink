// Package commands executes cloud-requested commands from a fixed, compiled-in
// allowlist. It is deliberately NOT a general command runner:
//
//   - There is no shell, no exec of cloud-supplied strings, no file access,
//     no port scanning and no arbitrary host targets.
//   - Every command type maps to one Go function written here.
//   - Parameters are decoded strictly (unknown fields rejected) and validated
//     again on the gateway, independently of the server's checks.
//   - Expired commands and command IDs seen before are refused.
//   - Each command runs under a bounded timeout.
package commands

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"runtime"
	"sync"
	"time"

	"github.com/antonyarunga8-hub/Arunga-Studio-Homelink/gateway/internal/adapters"
	"github.com/antonyarunga8-hub/Arunga-Studio-Homelink/gateway/internal/diagnostics"
	"github.com/antonyarunga8-hub/Arunga-Studio-Homelink/gateway/internal/protocol"
)

// Allowlist is the complete set of command types this agent will execute.
var Allowlist = map[string]bool{
	"diagnostics.run":   true,
	"inventory.refresh": true,
	"status.refresh":    true,
	"agent.version":     true,
	"config.refresh":    true,
	"agent.restart":     true,
}

var dnsNameRe = regexp.MustCompile(`^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$`)
var letterRe = regexp.MustCompile(`[a-z]`)

var allowedChecks = map[string]bool{"gateway": true, "dns": true, "internet": true, "latency": true}

const maxTimeout = 120 * time.Second

// Hooks connect the executor to the running agent without giving it broader access.
type Hooks struct {
	// Inventory collects and sends a fresh report; returns the device count.
	Inventory func(ctx context.Context) (int, error)
	// StatusRefresh sends a heartbeat now.
	StatusRefresh func(ctx context.Context) error
	// ConfigRefresh reloads the enrollment record from disk.
	ConfigRefresh func() error
	// RequestRestart asks the agent loop to restart after the result is sent.
	RequestRestart func()
}

type Executor struct {
	Adapter      adapters.Adapter
	Diagnostics  *diagnostics.Runner
	Hooks        Hooks
	AgentVersion string
	Now          func() time.Time

	mu          sync.Mutex
	seen        []string
	clockOffset time.Duration
}

// SyncClock records how far the cloud's clock is ahead of this gateway's.
// Command expiry is set by the cloud, and router clocks are often wrong.
func (e *Executor) SyncClock(serverTime string) {
	t, err := time.Parse(time.RFC3339Nano, serverTime)
	if err != nil {
		return
	}
	e.mu.Lock()
	e.clockOffset = t.Sub(e.Now())
	e.mu.Unlock()
}

func (e *Executor) cloudNow() time.Time {
	e.mu.Lock()
	defer e.mu.Unlock()
	return e.Now().Add(e.clockOffset)
}

func (e *Executor) alreadySeen(id string) bool {
	e.mu.Lock()
	defer e.mu.Unlock()
	for _, s := range e.seen {
		if s == id {
			return true
		}
	}
	e.seen = append(e.seen, id)
	if len(e.seen) > 256 {
		e.seen = e.seen[len(e.seen)-256:]
	}
	return false
}

func rejected(msg string) protocol.CommandResult {
	return protocol.CommandResult{Status: "rejected", Error: msg}
}

func failed(msg string) protocol.CommandResult {
	return protocol.CommandResult{Status: "failed", Error: msg}
}

func decodeStrict(raw json.RawMessage, v any) error {
	if len(bytes.TrimSpace(raw)) == 0 || string(bytes.TrimSpace(raw)) == "null" {
		raw = json.RawMessage("{}")
	}
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.DisallowUnknownFields()
	if err := dec.Decode(v); err != nil {
		return err
	}
	if dec.More() {
		return errors.New("trailing data")
	}
	return nil
}

type diagnosticsParams struct {
	Checks  []string `json:"checks"`
	DNSName string   `json:"dnsName,omitempty"`
}

type emptyParams struct{}

// Execute validates and runs one command. It never panics and always returns a result.
func (e *Executor) Execute(ctx context.Context, c protocol.CommandEnvelope) (res protocol.CommandResult) {
	defer func() {
		if r := recover(); r != nil {
			res = failed("internal error while running the command")
		}
	}()
	if !Allowlist[c.Type] {
		return rejected("command type is not supported by this agent")
	}
	if e.alreadySeen(c.ID) {
		return rejected("command was already received")
	}
	exp, err := time.Parse(time.RFC3339Nano, c.ExpiresAt)
	if err != nil {
		return rejected("command has no valid expiry time")
	}
	if e.cloudNow().After(exp) {
		return rejected("command expired before it could run")
	}
	timeout := time.Duration(c.TimeoutSec) * time.Second
	if timeout <= 0 || timeout > maxTimeout {
		timeout = maxTimeout
	}
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()

	switch c.Type {
	case "diagnostics.run":
		var p diagnosticsParams
		if err := decodeStrict(c.Params, &p); err != nil {
			return rejected("invalid parameters")
		}
		if len(p.Checks) == 0 || len(p.Checks) > len(allowedChecks) {
			return rejected("invalid checks")
		}
		dup := map[string]bool{}
		for _, ch := range p.Checks {
			if !allowedChecks[ch] || dup[ch] {
				return rejected("invalid checks")
			}
			dup[ch] = true
		}
		dnsName := e.Diagnostics.Config.DNSName
		if p.DNSName != "" {
			if len(p.DNSName) > 253 || !dnsNameRe.MatchString(p.DNSName) || !letterRe.MatchString(p.DNSName) {
				return rejected("invalid DNS name")
			}
			dnsName = p.DNSName
		}
		return e.runDiagnostics(ctx, p.Checks, dnsName)

	case "inventory.refresh":
		if err := decodeStrict(c.Params, &emptyParams{}); err != nil {
			return rejected("invalid parameters")
		}
		n, err := e.Hooks.Inventory(ctx)
		if err != nil {
			return failed("could not refresh the device list")
		}
		return protocol.CommandResult{Status: "succeeded", Result: map[string]any{"devices": n, "message": fmt.Sprintf("Sent a fresh device list (%d devices).", n)}}

	case "status.refresh":
		if err := decodeStrict(c.Params, &emptyParams{}); err != nil {
			return rejected("invalid parameters")
		}
		if err := e.Hooks.StatusRefresh(ctx); err != nil {
			return failed("could not send status")
		}
		return protocol.CommandResult{Status: "succeeded", Result: map[string]any{"message": "Status sent."}}

	case "agent.version":
		if err := decodeStrict(c.Params, &emptyParams{}); err != nil {
			return rejected("invalid parameters")
		}
		return protocol.CommandResult{Status: "succeeded", Result: map[string]any{
			"agentVersion": e.AgentVersion,
			"platform":     runtime.GOOS + "/" + runtime.GOARCH,
			"goVersion":    runtime.Version(),
		}}

	case "config.refresh":
		if err := decodeStrict(c.Params, &emptyParams{}); err != nil {
			return rejected("invalid parameters")
		}
		if err := e.Hooks.ConfigRefresh(); err != nil {
			return failed("could not reload configuration")
		}
		return protocol.CommandResult{Status: "succeeded", Result: map[string]any{"message": "Configuration reloaded."}}

	case "agent.restart":
		if err := decodeStrict(c.Params, &emptyParams{}); err != nil {
			return rejected("invalid parameters")
		}
		e.Hooks.RequestRestart()
		return protocol.CommandResult{Status: "succeeded", Result: map[string]any{"message": "The monitoring agent will restart now. The household network is not affected."}}
	}
	return rejected("command type is not supported by this agent")
}

func (e *Executor) runDiagnostics(ctx context.Context, checks []string, dnsName string) protocol.CommandResult {
	var results []protocol.DiagnosticCheck
	anyFail := false
	for _, ch := range checks {
		var r protocol.DiagnosticCheck
		switch ch {
		case "gateway":
			outcome, target, detail := adapters.CheckGateway(ctx, e.Adapter)
			r = protocol.DiagnosticCheck{Check: "gateway", Outcome: outcome, Target: target, Detail: detail, MeasuredAt: e.Now().UTC().Format(time.RFC3339Nano)}
		case "dns":
			r = e.Diagnostics.CheckDNS(ctx, dnsName, e.Now)
		case "internet":
			r = e.Diagnostics.CheckTCP(ctx, "internet", 1, e.Now)
		case "latency":
			r = e.Diagnostics.CheckTCP(ctx, "latency", 3, e.Now)
		}
		if r.Outcome == "fail" {
			anyFail = true
		}
		results = append(results, r)
	}
	status := "succeeded"
	errMsg := ""
	if anyFail {
		status = "failed"
		errMsg = "One or more checks failed. See the results for details."
	}
	return protocol.CommandResult{Status: status, Result: map[string]any{"checks": results}, Error: errMsg}
}
