package commands

import (
	"context"
	"encoding/json"
	"errors"
	"net"
	"testing"
	"time"

	"github.com/antonyarunga8-hub/Arunga-Studio-Homelink/gateway/internal/adapters"
	"github.com/antonyarunga8-hub/Arunga-Studio-Homelink/gateway/internal/diagnostics"
	"github.com/antonyarunga8-hub/Arunga-Studio-Homelink/gateway/internal/protocol"
)

type nopConn struct{ net.Conn }

func (nopConn) Close() error { return nil }

func newExec(online bool) *Executor {
	r := &diagnostics.Runner{
		Config: diagnostics.Config{DNSName: "example.com", TCPTargets: []string{"1.1.1.1:443"}, Attempts: 1, ProbeTimeout: time.Second},
		Dial: func(context.Context, string, string) (net.Conn, error) {
			if online {
				return nopConn{}, nil
			}
			return nil, errors.New("offline")
		},
		Resolve: func(_ context.Context, h string) ([]string, error) {
			if online {
				return []string{"93.184.215.14"}, nil
			}
			return nil, errors.New("offline")
		},
	}
	restarted := false
	return &Executor{
		Adapter: adapters.NewDevelopment(), Diagnostics: r, AgentVersion: "t", Now: time.Now,
		Hooks: Hooks{
			Inventory:      func(context.Context) (int, error) { return 4, nil },
			StatusRefresh:  func(context.Context) error { return nil },
			ConfigRefresh:  func() error { return nil },
			RequestRestart: func() { restarted = true; _ = restarted },
		},
	}
}

var idSeq = 0

func env(typ, params string) protocol.CommandEnvelope {
	idSeq++
	return protocol.CommandEnvelope{
		ID: string(rune('a'+idSeq%26)) + "00000000000000000000000" + string(rune('0'+idSeq%10)), Type: typ,
		Params: json.RawMessage(params), ExpiresAt: time.Now().Add(time.Minute).Format(time.RFC3339Nano), TimeoutSec: 30,
	}
}

func TestRejectsAnythingOffTheAllowlist(t *testing.T) {
	e := newExec(true)
	for _, typ := range []string{"shell.exec", "", "firmware.flash", "wifi.set_password", "DIAGNOSTICS.RUN"} {
		if r := e.Execute(context.Background(), env(typ, `{}`)); r.Status != "rejected" {
			t.Errorf("%q: status %s", typ, r.Status)
		}
	}
}

func TestValidatesParametersStrictly(t *testing.T) {
	e := newExec(true)
	bad := []string{
		`{"checks":["dns"],"cmd":"x"}`,                      // unknown field
		`{"checks":["portscan"]}`,                           // unknown check
		`{"checks":[]}`,                                     // empty
		`{"checks":["dns","dns"]}`,                          // duplicate
		`{"checks":["dns"],"dnsName":"10.0.0.1"}`,           // IP, not a name
		`{"checks":["dns"],"dnsName":"evil.com; rm -rf /"}`, // injection
		`{"checks":["dns"],"dnsName":"localhost"}`,          // single label
		`[1,2]`, // wrong shape
	}
	for _, p := range bad {
		if r := e.Execute(context.Background(), env("diagnostics.run", p)); r.Status != "rejected" {
			t.Errorf("%s: status %s", p, r.Status)
		}
	}
	if r := e.Execute(context.Background(), env("agent.version", `{"x":1}`)); r.Status != "rejected" {
		t.Error("parameterless command accepted extra params")
	}
}

func TestRefusesExpiredAndDuplicateCommands(t *testing.T) {
	e := newExec(true)
	c := env("agent.version", `{}`)
	c.ExpiresAt = time.Now().Add(-time.Second).Format(time.RFC3339Nano)
	if r := e.Execute(context.Background(), c); r.Status != "rejected" {
		t.Fatal("expired command ran")
	}
	d := env("agent.version", `{}`)
	if r := e.Execute(context.Background(), d); r.Status != "succeeded" {
		t.Fatal(r)
	}
	if r := e.Execute(context.Background(), d); r.Status != "rejected" {
		t.Fatal("duplicate command ran twice")
	}
}

func TestDiagnosticsReportRealOutcomes(t *testing.T) {
	ok := newExec(true).Execute(context.Background(), env("diagnostics.run", `{"checks":["dns","internet","latency","gateway"],"dnsName":"arunga.studio"}`))
	if ok.Status != "succeeded" {
		t.Fatalf("online: %+v", ok)
	}
	checks := ok.Result.(map[string]any)["checks"].([]protocol.DiagnosticCheck)
	if len(checks) != 4 || checks[0].Target != "arunga.studio" {
		t.Fatalf("checks: %+v", checks)
	}
	// The development adapter cannot check a local gateway: it must say so, not pass.
	if checks[3].Outcome != "unsupported" {
		t.Fatalf("development gateway check = %s", checks[3].Outcome)
	}
	bad := newExec(false).Execute(context.Background(), env("diagnostics.run", `{"checks":["dns","internet"]}`))
	if bad.Status != "failed" || bad.Error == "" {
		t.Fatalf("offline: %+v", bad)
	}
}

func TestRefusesCommandsWithoutAValidExpiry(t *testing.T) {
	for _, exp := range []string{"", "tomorrow"} {
		c := env("agent.version", `{}`)
		c.ExpiresAt = exp
		if r := newExec(true).Execute(context.Background(), c); r.Status != "rejected" {
			t.Errorf("expiry %q: status %s", exp, r.Status)
		}
	}
}
