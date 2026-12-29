// Package agent runs the gateway's outbound loop: telemetry, heartbeats,
// allowlisted command polling, offline buffering and key rotation, with
// jittered exponential backoff when the cloud is unreachable. The agent
// accepts no inbound connections.
package agent

import (
	"context"
	"crypto/ed25519"
	"encoding/json"
	"errors"
	"log/slog"
	"math/rand/v2"
	"path/filepath"
	"sync/atomic"
	"time"

	"github.com/antonyarunga8-hub/Arunga-Studio-Homelink/gateway/internal/adapters"
	"github.com/antonyarunga8-hub/Arunga-Studio-Homelink/gateway/internal/buffer"
	"github.com/antonyarunga8-hub/Arunga-Studio-Homelink/gateway/internal/commands"
	"github.com/antonyarunga8-hub/Arunga-Studio-Homelink/gateway/internal/diagnostics"
	"github.com/antonyarunga8-hub/Arunga-Studio-Homelink/gateway/internal/identity"
	"github.com/antonyarunga8-hub/Arunga-Studio-Homelink/gateway/internal/protocol"
	"github.com/antonyarunga8-hub/Arunga-Studio-Homelink/gateway/internal/transport"
)

const Version = "0.3.0"

// errInventory marks a failure to read the device list, as opposed to a failure to reach the cloud.
var errInventory = errors.New("could not read the device list")

// ErrRestart is returned by Run when an authorised agent.restart command was received.
var ErrRestart = errors.New("restart requested")

// Sender is the cloud API surface the agent uses (implemented by transport.Client).
type Sender interface {
	Heartbeat(ctx context.Context, hb protocol.Heartbeat) (*protocol.HeartbeatResponse, error)
	SendTelemetry(ctx context.Context, t protocol.Telemetry) error
	SendRawTelemetry(ctx context.Context, body []byte) error
	PollCommands(ctx context.Context) (*protocol.CommandPollResponse, error)
	SendCommandResult(ctx context.Context, id string, r protocol.CommandResult) error
	RotateKey(ctx context.Context, newKey ed25519.PrivateKey) (*protocol.KeyRotateResponse, error)
	SetPrivateKey(k ed25519.PrivateKey)
}

type Agent struct {
	Adapter           adapters.Adapter
	Diagnostics       *diagnostics.Runner
	Client            Sender
	Buffer            *buffer.Queue // optional
	Identity          *identity.Identity
	Log               *slog.Logger
	HeartbeatInterval time.Duration
	TelemetryInterval time.Duration
	CommandInterval   time.Duration
	// RotateKeyAfter rotates the device key when it is older than this; 0 disables.
	RotateKeyAfter time.Duration
	Now            func() time.Time
	// ReloadConfig re-reads the enrollment record (config.refresh command).
	ReloadConfig func() error

	restart  atomic.Bool
	executor *commands.Executor
	status   Status

	statusWritten time.Time
}

// Status is written to <state>/status.json for `homelink-agent status` and support.
type Status struct {
	AgentVersion    string `json:"agentVersion"`
	UpdatedAt       string `json:"updatedAt"`
	LastSuccessAt   string `json:"lastSuccessAt,omitempty"`
	LastError       string `json:"lastError,omitempty"`
	BufferedReports int    `json:"bufferedReports"`
	ConsecutiveFail int    `json:"consecutiveFailures"`
}

// Capabilities returns the adapter's capabilities plus the agent's own.
func (a *Agent) Capabilities() []string {
	caps := append([]string{}, a.Adapter.Capabilities()...)
	caps = append(caps, "commands.v1", "agent.restart", "keys.rotate")
	if a.Buffer != nil {
		caps = append(caps, "telemetry.buffer")
	}
	return caps
}

// Collect builds one telemetry report from the adapter and live diagnostics.
// If the device list cannot be read the report still carries the internet
// measurements and says the list is unavailable, so a fault in one router
// file never makes a working gateway look offline.
func (a *Agent) Collect(ctx context.Context) protocol.Telemetry {
	devices, err := a.Adapter.Devices(ctx)
	if err != nil {
		a.Log.Warn("device list unavailable; sending the report without it", "error", err)
		unavailable := false
		devices = protocol.Devices{Source: adapters.SourceFor(a.Adapter.Kind()), Available: &unavailable}
	}
	if devices.Items == nil {
		devices.Items = []protocol.Device{}
	}
	return protocol.Telemetry{
		ObservedAt: a.Now().UTC().Format(time.RFC3339Nano),
		Gateway:    a.Adapter.GatewayStats(ctx),
		Internet:   a.Diagnostics.Run(ctx),
		Devices:    devices,
	}
}

func (a *Agent) heartbeat(ctx context.Context) (*protocol.HeartbeatResponse, error) {
	hb := protocol.Heartbeat{AgentVersion: Version, UptimeSec: a.Adapter.GatewayStats(ctx).UptimeSec, Capabilities: a.Capabilities()}
	if a.Buffer != nil {
		n := a.Buffer.Len()
		hb.BufferedReports = &n
	}
	return a.Client.Heartbeat(ctx, hb)
}

// sendTelemetry collects and sends a report; on a retryable failure the
// report is buffered for later. Returns the device count.
func (a *Agent) sendTelemetry(ctx context.Context) (int, error) {
	t := a.Collect(ctx)
	if ctx.Err() != nil {
		// Stopping cancelled the probes, so this report would record an outage that never happened.
		return 0, ctx.Err()
	}
	err := a.Client.SendTelemetry(ctx, t)
	if err != nil && a.Buffer != nil && a.worthRetrying(err) {
		if data, merr := json.Marshal(t); merr == nil {
			if perr := a.Buffer.Push(data); perr != nil {
				a.Log.Warn("could not buffer report", "error", perr)
			}
		}
	}
	if err == nil {
		a.Log.Info("telemetry sent", "devices", len(t.Devices.Items), "source", t.Devices.Source, "reachable", t.Internet.Reachable)
	}
	return len(t.Devices.Items), err
}

// worthRetrying also covers a rejected signature: the report is fine, only the
// key (or the clock) it was signed with is not.
func (a *Agent) worthRetrying(err error) bool {
	return transport.Retryable(err) || transport.IsSignatureRejected(err)
}

func (a *Agent) keyOutdated(err error) bool {
	return a.Identity != nil && a.Identity.PendingKey != nil && transport.IsSignatureRejected(err)
}

// adoptRotatedKey handles a signature refused although this process has no
// rotation under way: `homelink-agent rotate-key` may have replaced the key on
// disk while the service kept the old one in memory.
func (a *Agent) adoptRotatedKey() bool {
	if a.Identity == nil || a.Identity.PendingKey != nil {
		return false
	}
	changed, err := a.Identity.Reload()
	if err != nil {
		a.Log.Warn("could not re-read the device key", "error", err)
		return false
	}
	if changed {
		a.Log.Info("using the device key rotated by another process")
		a.Client.SetPrivateKey(a.Identity.PrivateKey)
	}
	return changed
}

func (a *Agent) drainBuffer(ctx context.Context) {
	if a.Buffer == nil {
		return
	}
	sent, err := a.Buffer.Drain(func(b []byte) error { return a.Client.SendRawTelemetry(ctx, b) }, a.worthRetrying, 20)
	if sent > 0 {
		a.Log.Info("replayed buffered reports", "count", sent, "remaining", a.Buffer.Len())
	}
	if err != nil {
		a.Log.Warn("buffer replay paused", "error", err)
	}
}

func (a *Agent) ensureExecutor() *commands.Executor {
	if a.executor == nil {
		a.executor = &commands.Executor{
			Adapter:      a.Adapter,
			Diagnostics:  a.Diagnostics,
			AgentVersion: Version,
			Now:          a.Now,
			Hooks: commands.Hooks{
				Inventory: func(ctx context.Context) (int, error) {
					if _, err := a.Adapter.Devices(ctx); err != nil {
						return 0, errInventory
					}
					return a.sendTelemetry(ctx)
				},
				StatusRefresh: func(ctx context.Context) error {
					_, err := a.heartbeat(ctx)
					return err
				},
				ConfigRefresh: func() error {
					if a.ReloadConfig == nil {
						return nil
					}
					return a.ReloadConfig()
				},
				RequestRestart: func() { a.restart.Store(true) },
			},
		}
	}
	return a.executor
}

// pollCommands fetches and executes allowlisted commands, reporting each result.
func (a *Agent) pollCommands(ctx context.Context) error {
	poll, err := a.Client.PollCommands(ctx)
	if err != nil {
		return err
	}
	ex := a.ensureExecutor()
	ex.SyncClock(poll.ServerTime)
	for _, c := range poll.Items {
		a.Log.Info("command received", "id", c.ID, "type", c.Type)
		res := ex.Execute(ctx, c)
		var sendErr error
		for attempt := 0; attempt < 3; attempt++ {
			sendErr = a.Client.SendCommandResult(ctx, c.ID, res)
			if sendErr == nil || !transport.Retryable(sendErr) {
				break
			}
			select {
			case <-ctx.Done():
				return ctx.Err()
			case <-time.After(time.Duration(attempt+1) * 2 * time.Second):
			}
		}
		a.Log.Info("command finished", "id", c.ID, "type", c.Type, "status", res.Status, "reportError", sendErr)
	}
	return nil
}

// RecoverRotation resolves a key rotation interrupted by power loss or by a
// lost response: whichever key the cloud accepts becomes current.
func (a *Agent) RecoverRotation(ctx context.Context) error {
	if a.Identity == nil || a.Identity.PendingKey == nil {
		return nil
	}
	// Test the stored key explicitly; the client may already be using the new one.
	a.Client.SetPrivateKey(a.Identity.PrivateKey)
	_, err := a.heartbeat(ctx)
	if err == nil {
		a.Log.Info("cloud still uses the previous key; discarding unconfirmed rotation")
		return a.Identity.AbortRotation()
	}
	if !transport.IsSignatureRejected(err) {
		return err
	}
	a.Client.SetPrivateKey(a.Identity.PendingKey)
	if _, err2 := a.heartbeat(ctx); err2 != nil {
		a.Client.SetPrivateKey(a.Identity.PrivateKey)
		return err2
	}
	a.Log.Info("completed interrupted key rotation")
	return a.Identity.CommitRotation()
}

func (a *Agent) maybeRotateKey(ctx context.Context) {
	if a.Identity == nil || a.Identity.Record == nil || a.RotateKeyAfter <= 0 {
		return
	}
	// Never overwrite a pending key: it may be the only one the cloud accepts.
	if a.Identity.PendingKey != nil {
		if err := a.RecoverRotation(ctx); err != nil {
			a.Log.Warn("key rotation still unsettled", "error", err)
		}
		return
	}
	created := a.Identity.Record.KeyCreatedAt
	if created.IsZero() || a.Now().Sub(created) < a.RotateKeyAfter {
		return
	}
	if err := a.RotateKey(ctx); err != nil {
		a.Log.Warn("scheduled key rotation failed; will retry later", "error", err)
	}
}

// RotateKey generates a new device key, registers it and switches to it.
func (a *Agent) RotateKey(ctx context.Context) error {
	if a.Identity.PendingKey != nil {
		if err := a.RecoverRotation(ctx); err != nil {
			return err
		}
	}
	newKey, err := a.Identity.BeginRotation()
	if err != nil {
		return err
	}
	resp, err := a.Client.RotateKey(ctx, newKey)
	if err != nil {
		if !transport.Retryable(err) {
			_ = a.Identity.AbortRotation()
		}
		// On a retryable error the pending key is kept; RecoverRotation settles it.
		return err
	}
	// The cloud has switched, so use the new key even if saving it fails; the
	// pending file stays and is settled on the next start.
	a.Client.SetPrivateKey(newKey)
	if err := a.Identity.CommitRotation(); err != nil {
		return err
	}
	a.Log.Info("device key rotated", "fingerprint", resp.KeyFingerprint)
	return nil
}

const statusSaveInterval = 5 * time.Minute

func (a *Agent) writeStatus(err error) {
	at := a.Now()
	now := at.UTC().Format(time.RFC3339)
	before := a.status
	a.status.AgentVersion = Version
	a.status.UpdatedAt = now
	if err == nil {
		a.status.LastSuccessAt = now
		a.status.LastError = ""
		a.status.ConsecutiveFail = 0
	} else {
		a.status.LastError = err.Error()
		a.status.ConsecutiveFail++
	}
	if a.Buffer != nil {
		a.status.BufferedReports = a.Buffer.Len()
	}
	if a.Identity == nil {
		return
	}
	// The state directory is flash memory on routers: save changes at once, but
	// "still fine" (or "still failing") only every few minutes.
	same := before.LastError == a.status.LastError && before.BufferedReports == a.status.BufferedReports
	if age := at.Sub(a.statusWritten); same && age >= 0 && age < statusSaveInterval {
		return
	}
	a.statusWritten = at
	if data, merr := json.MarshalIndent(a.status, "", "  "); merr == nil {
		_ = identity.WriteFileAtomic(filepath.Join(a.Identity.Dir, "status.json"), data, 0o600)
	}
}

// Run blocks until ctx is cancelled (returns nil), the gateway is revoked
// (returns transport.ErrRevoked) or a restart was requested (ErrRestart).
func (a *Agent) Run(ctx context.Context) error {
	if a.CommandInterval == 0 {
		a.CommandInterval = 30 * time.Second
	}
	if err := a.RecoverRotation(ctx); errors.Is(err, transport.ErrRevoked) {
		return err
	}
	backoff := time.Duration(0)
	var nextHeartbeat, nextTelemetry, nextCommands time.Time

	for {
		if ctx.Err() != nil {
			return nil
		}
		if a.Identity != nil && a.Identity.Removed() {
			a.Log.Info("this gateway was decommissioned; stopping")
			return nil
		}
		now := a.Now()
		var err, rejected error
		switch {
		case !now.Before(nextTelemetry):
			_, err = a.sendTelemetry(ctx)
			if err == nil {
				nextTelemetry = now.Add(a.TelemetryInterval)
				a.drainBuffer(ctx)
				a.maybeRotateKey(ctx)
			} else if !a.worthRetrying(err) && !errors.Is(err, transport.ErrRevoked) {
				// The server rejected this report; try again next interval rather than hammering.
				a.Log.Error("telemetry rejected by server", "error", err)
				nextTelemetry = now.Add(a.TelemetryInterval)
				rejected, err = err, nil
			}
		case !now.Before(nextCommands):
			// Before heartbeats: a person is waiting on these results.
			err = a.pollCommands(ctx)
			if err == nil {
				nextCommands = now.Add(a.CommandInterval)
			}
		case !now.Before(nextHeartbeat):
			var resp *protocol.HeartbeatResponse
			resp, err = a.heartbeat(ctx)
			if err == nil {
				nextHeartbeat = now.Add(a.HeartbeatInterval)
				if resp.PendingCommands > 0 {
					nextCommands = now
				}
			}
		}

		if a.keyOutdated(err) {
			// The answer to our last rotation was lost: the cloud has the new key.
			a.Log.Warn("signature rejected during a key rotation; settling which key is current")
			err = a.RecoverRotation(ctx)
		} else if transport.IsSignatureRejected(err) && a.adoptRotatedKey() {
			continue
		}

		if errors.Is(err, transport.ErrRevoked) {
			a.writeStatus(err)
			a.Log.Error("this gateway was removed from its household; stopping. Run `decommission` and enroll again to reuse it.")
			return err
		}
		if a.restart.Load() {
			a.Log.Info("restarting agent on request")
			return ErrRestart
		}
		if err != nil && ctx.Err() == nil {
			backoff = nextBackoff(backoff)
			a.Log.Warn("cloud request failed; backing off", "error", err, "retryIn", backoff.Round(time.Second))
		} else {
			backoff = 0
		}
		if err != nil {
			a.writeStatus(err)
		} else {
			a.writeStatus(rejected)
		}

		wait := backoff
		if wait == 0 {
			next := nextHeartbeat
			for _, t := range []time.Time{nextTelemetry, nextCommands} {
				if t.Before(next) {
					next = t
				}
			}
			wait = next.Sub(a.Now())
			if wait < time.Second {
				wait = time.Second
			}
		}
		select {
		case <-ctx.Done():
			return nil
		case <-time.After(wait):
		}
	}
}

// nextBackoff doubles from 5 s up to 5 min and applies jitter (50–100 %) so a
// fleet of gateways does not reconnect in lockstep after an outage.
func nextBackoff(cur time.Duration) time.Duration {
	base := 5 * time.Second
	if cur > 0 {
		base = cur * 2
	}
	if base > 5*time.Minute {
		base = 5 * time.Minute
	}
	half := base / 2
	return half + time.Duration(rand.Int64N(int64(half)+1))
}
