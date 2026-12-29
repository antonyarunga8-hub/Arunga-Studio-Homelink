package agent

import (
	"context"
	"crypto/ed25519"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net"
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"github.com/antonyarunga8-hub/Arunga-Studio-Homelink/gateway/internal/adapters"
	"github.com/antonyarunga8-hub/Arunga-Studio-Homelink/gateway/internal/buffer"
	"github.com/antonyarunga8-hub/Arunga-Studio-Homelink/gateway/internal/diagnostics"
	"github.com/antonyarunga8-hub/Arunga-Studio-Homelink/gateway/internal/identity"
	"github.com/antonyarunga8-hub/Arunga-Studio-Homelink/gateway/internal/protocol"
	"github.com/antonyarunga8-hub/Arunga-Studio-Homelink/gateway/internal/transport"
)

// fakeSender is an in-memory stand-in for the cloud used only for unit-test
// isolation. It is not a hardware or network verification.
type fakeSender struct {
	mu         sync.Mutex
	telemetry  []protocol.Telemetry
	raw        [][]byte
	results    map[string]protocol.CommandResult
	commands   []protocol.CommandEnvelope
	failWith   error
	pending    int
	acceptKey  ed25519.PublicKey // when set, heartbeats signed by other keys are 401
	currentKey ed25519.PrivateKey
	rotated    ed25519.PrivateKey
	heartbeats int
	serverTime string
	// loseRotateResponse makes RotateKey take effect but report a network error.
	loseRotateResponse bool
}

func (f *fakeSender) check() error {
	if f.failWith != nil {
		return f.failWith
	}
	if f.acceptKey != nil && f.currentKey != nil && !f.currentKey.Public().(ed25519.PublicKey).Equal(f.acceptKey) {
		return &transport.APIError{Status: 401, Code: "unauthorized"}
	}
	return nil
}

func (f *fakeSender) Heartbeat(context.Context, protocol.Heartbeat) (*protocol.HeartbeatResponse, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if err := f.check(); err != nil {
		return nil, err
	}
	f.heartbeats++
	return &protocol.HeartbeatResponse{OK: true, PendingCommands: f.pending}, nil
}
func (f *fakeSender) SendTelemetry(_ context.Context, t protocol.Telemetry) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	if err := f.check(); err != nil {
		return err
	}
	f.telemetry = append(f.telemetry, t)
	return nil
}
func (f *fakeSender) SendRawTelemetry(_ context.Context, b []byte) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	if err := f.check(); err != nil {
		return err
	}
	f.raw = append(f.raw, b)
	return nil
}
func (f *fakeSender) PollCommands(context.Context) (*protocol.CommandPollResponse, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if err := f.check(); err != nil {
		return nil, err
	}
	out := f.commands
	f.commands = nil
	f.pending = 0
	return &protocol.CommandPollResponse{Items: out, ServerTime: f.serverTime}, nil
}
func (f *fakeSender) SendCommandResult(_ context.Context, id string, r protocol.CommandResult) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.results == nil {
		f.results = map[string]protocol.CommandResult{}
	}
	f.results[id] = r
	return nil
}
func (f *fakeSender) RotateKey(_ context.Context, k ed25519.PrivateKey) (*protocol.KeyRotateResponse, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if err := f.check(); err != nil {
		return nil, err
	}
	f.rotated = k
	f.acceptKey = k.Public().(ed25519.PublicKey)
	if f.loseRotateResponse {
		return nil, errors.New("connection reset")
	}
	return &protocol.KeyRotateResponse{OK: true, KeyFingerprint: "fp"}, nil
}
func (f *fakeSender) SetPrivateKey(k ed25519.PrivateKey) {
	f.mu.Lock()
	f.currentKey = k
	f.mu.Unlock()
}

func offlineDiagnostics() *diagnostics.Runner {
	return &diagnostics.Runner{
		Config:  diagnostics.Config{DNSName: "x", TCPTargets: []string{"a:1"}, Attempts: 1, ProbeTimeout: time.Second},
		Dial:    func(context.Context, string, string) (net.Conn, error) { return nil, errors.New("offline") },
		Resolve: func(context.Context, string) ([]string, error) { return nil, errors.New("offline") },
	}
}

func newAgent(s Sender) *Agent {
	return &Agent{
		Adapter:           adapters.NewDevelopment(),
		Diagnostics:       offlineDiagnostics(),
		Client:            s,
		Log:               slog.New(slog.NewTextHandler(io.Discard, nil)),
		HeartbeatInterval: time.Minute,
		TelemetryInterval: time.Minute,
		CommandInterval:   time.Minute,
		Now:               time.Now,
	}
}

func TestCollectLabelsDevelopmentDataAsSimulated(t *testing.T) {
	tel := newAgent(&fakeSender{}).Collect(context.Background())
	if tel.Devices.Source != protocol.SourceSimulated || tel.Internet.Source != protocol.SourceMeasured {
		t.Fatalf("sources = %s / %s", tel.Devices.Source, tel.Internet.Source)
	}
	if _, err := time.Parse(time.RFC3339Nano, tel.ObservedAt); err != nil {
		t.Fatalf("observedAt not RFC3339: %v", err)
	}
}

func TestRunSendsTelemetryThenStopsOnCancel(t *testing.T) {
	s := &fakeSender{}
	ctx, cancel := context.WithTimeout(context.Background(), 300*time.Millisecond)
	defer cancel()
	if err := newAgent(s).Run(ctx); err != nil {
		t.Fatal(err)
	}
	if len(s.telemetry) != 1 {
		t.Fatalf("want 1 telemetry report, got %d", len(s.telemetry))
	}
}

func TestRunStopsWhenRevoked(t *testing.T) {
	err := newAgent(&fakeSender{failWith: transport.ErrRevoked}).Run(context.Background())
	if !errors.Is(err, transport.ErrRevoked) {
		t.Fatalf("want ErrRevoked, got %v", err)
	}
}

func TestBackoffIsBoundedAndJittered(t *testing.T) {
	d := time.Duration(0)
	for i := 0; i < 20; i++ {
		d = nextBackoff(d)
		if d <= 0 || d > 5*time.Minute {
			t.Fatalf("backoff out of range: %v", d)
		}
	}
	if d < 150*time.Second {
		t.Fatalf("backoff should approach the cap, got %v", d)
	}
	first := nextBackoff(0)
	if first < 2500*time.Millisecond || first > 5*time.Second {
		t.Fatalf("first backoff = %v", first)
	}
}

func TestOfflineReportsAreBufferedAndReplayed(t *testing.T) {
	buf, err := buffer.New(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	s := &fakeSender{failWith: errors.New("network down")}
	a := newAgent(s)
	a.Buffer = buf
	for i := 0; i < 3; i++ {
		if _, err := a.sendTelemetry(context.Background()); err == nil {
			t.Fatal("expected failure while offline")
		}
	}
	if buf.Len() != 3 {
		t.Fatalf("want 3 buffered, got %d", buf.Len())
	}
	s.failWith = nil
	a.drainBuffer(context.Background())
	if buf.Len() != 0 || len(s.raw) != 3 {
		t.Fatalf("replay: buffered=%d sent=%d", buf.Len(), len(s.raw))
	}
	var tel protocol.Telemetry
	if err := json.Unmarshal(s.raw[0], &tel); err != nil || tel.ObservedAt == "" {
		t.Fatalf("replayed report not intact: %v", err)
	}
}

func TestRejectedReportsAreNotBuffered(t *testing.T) {
	buf, _ := buffer.New(t.TempDir())
	s := &fakeSender{failWith: &transport.APIError{Status: 400, Code: "invalid_request"}}
	a := newAgent(s)
	a.Buffer = buf
	_, _ = a.sendTelemetry(context.Background())
	if buf.Len() != 0 {
		t.Fatal("a report the server rejected must not be buffered for retry")
	}
}

func TestPollExecutesCommandsAndReportsResults(t *testing.T) {
	s := &fakeSender{commands: []protocol.CommandEnvelope{
		{ID: "aaaaaaaaaaaaaaaaaaaaaaaa", Type: "agent.version", Params: json.RawMessage(`{}`), ExpiresAt: time.Now().Add(time.Minute).Format(time.RFC3339Nano), TimeoutSec: 10},
		{ID: "bbbbbbbbbbbbbbbbbbbbbbbb", Type: "shell.exec", Params: json.RawMessage(`{"cmd":"rm -rf /"}`), ExpiresAt: time.Now().Add(time.Minute).Format(time.RFC3339Nano), TimeoutSec: 10},
	}}
	if err := newAgent(s).pollCommands(context.Background()); err != nil {
		t.Fatal(err)
	}
	if s.results["aaaaaaaaaaaaaaaaaaaaaaaa"].Status != "succeeded" {
		t.Fatalf("agent.version: %+v", s.results["aaaaaaaaaaaaaaaaaaaaaaaa"])
	}
	if s.results["bbbbbbbbbbbbbbbbbbbbbbbb"].Status != "rejected" {
		t.Fatalf("unknown command must be rejected: %+v", s.results["bbbbbbbbbbbbbbbbbbbbbbbb"])
	}
}

func TestRestartCommandStopsRunWithErrRestart(t *testing.T) {
	s := &fakeSender{pending: 1, commands: []protocol.CommandEnvelope{
		{ID: "cccccccccccccccccccccccc", Type: "agent.restart", Params: json.RawMessage(`{}`), ExpiresAt: time.Now().Add(time.Minute).Format(time.RFC3339Nano), TimeoutSec: 30},
	}}
	a := newAgent(s)
	a.HeartbeatInterval = 200 * time.Millisecond // heartbeat soon after telemetry
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := a.Run(ctx); !errors.Is(err, ErrRestart) {
		t.Fatalf("want ErrRestart, got %v", err)
	}
	if s.results["cccccccccccccccccccccccc"].Status != "succeeded" {
		t.Fatal("restart result must be reported before restarting")
	}
}

func TestKeyRotationSwitchesKeyAndPersists(t *testing.T) {
	dir := t.TempDir()
	id, _ := identity.LoadOrCreate(dir)
	_ = id.SaveRecord(identity.Record{GatewayID: "g", Kind: "development", KeyCreatedAt: time.Now().Add(-40 * 24 * time.Hour)})
	s := &fakeSender{}
	a := newAgent(s)
	a.Identity = id
	a.RotateKeyAfter = 30 * 24 * time.Hour
	oldPub := id.PublicKeyBase64()
	a.maybeRotateKey(context.Background())
	if s.rotated == nil || id.PublicKeyBase64() == oldPub || id.PendingKey != nil {
		t.Fatal("key was not rotated")
	}
	reloaded, _ := identity.LoadOrCreate(dir)
	if reloaded.PublicKeyBase64() != id.PublicKeyBase64() || reloaded.PendingKey != nil {
		t.Fatal("rotated key not persisted")
	}
	if time.Since(reloaded.Record.KeyCreatedAt) > time.Minute {
		t.Fatal("key age not reset")
	}
}

func TestInterruptedRotationRecoversToKeyTheCloudAccepts(t *testing.T) {
	dir := t.TempDir()
	id, _ := identity.LoadOrCreate(dir)
	_ = id.SaveRecord(identity.Record{GatewayID: "g", Kind: "development"})
	pending, _ := id.BeginRotation()

	// Case 1: the cloud already switched to the pending key (power failed after the server committed).
	s := &fakeSender{acceptKey: pending.Public().(ed25519.PublicKey), currentKey: id.PrivateKey}
	a := newAgent(s)
	a.Identity = id
	if err := a.RecoverRotation(context.Background()); err != nil {
		t.Fatal(err)
	}
	if id.PendingKey != nil || !id.PrivateKey.Equal(pending) {
		t.Fatal("should have committed the pending key")
	}

	// Case 2: the cloud never saw the new key.
	next, _ := id.BeginRotation()
	s2 := &fakeSender{acceptKey: id.PrivateKey.Public().(ed25519.PublicKey), currentKey: id.PrivateKey}
	a2 := newAgent(s2)
	a2.Identity = id
	if err := a2.RecoverRotation(context.Background()); err != nil {
		t.Fatal(err)
	}
	if id.PendingKey != nil || id.PrivateKey.Equal(next) {
		t.Fatal("should have discarded the unconfirmed key")
	}
}

// brokenAdapter is a router whose device list cannot be read.
type brokenAdapter struct{ *adapters.Development }

func (brokenAdapter) Kind() string { return "openwrt" }
func (brokenAdapter) Devices(context.Context) (protocol.Devices, error) {
	return protocol.Devices{}, errors.New("read /proc/net/arp: permission denied")
}

func TestUnreadableDeviceListDoesNotStopReporting(t *testing.T) {
	s := &fakeSender{}
	a := newAgent(s)
	a.Adapter = brokenAdapter{adapters.NewDevelopment()}
	if _, err := a.sendTelemetry(context.Background()); err != nil {
		t.Fatalf("report not sent: %v", err)
	}
	d := s.telemetry[0].Devices
	if d.Available == nil || *d.Available || d.Source != protocol.SourceReportedByRouter || d.Items == nil {
		t.Fatalf("devices = %+v", d)
	}
	// A person asking for a fresh list must be told it failed, not "0 devices".
	s.commands = []protocol.CommandEnvelope{{ID: "dddddddddddddddddddddddd", Type: "inventory.refresh", ExpiresAt: time.Now().Add(time.Minute).Format(time.RFC3339Nano), TimeoutSec: 10}}
	if err := a.pollCommands(context.Background()); err != nil {
		t.Fatal(err)
	}
	if r := s.results["dddddddddddddddddddddddd"]; r.Status != "failed" {
		t.Fatalf("inventory.refresh = %+v", r)
	}
}

func TestLostRotationResponseRecoversWithoutRestart(t *testing.T) {
	dir := t.TempDir()
	id, _ := identity.LoadOrCreate(dir)
	_ = id.SaveRecord(identity.Record{GatewayID: "g", Kind: "development", KeyCreatedAt: time.Now().Add(-40 * 24 * time.Hour)})
	s := &fakeSender{loseRotateResponse: true, currentKey: id.PrivateKey, acceptKey: id.PrivateKey.Public().(ed25519.PublicKey)}
	a := newAgent(s)
	a.Identity = id
	a.Buffer, _ = buffer.New(t.TempDir())
	a.RotateKeyAfter = 30 * 24 * time.Hour
	a.HeartbeatInterval = time.Millisecond
	a.CommandInterval = time.Millisecond
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	if err := a.Run(ctx); err != nil {
		t.Fatal(err)
	}
	if id.PendingKey != nil || s.rotated == nil || !id.PrivateKey.Equal(s.rotated) || !s.currentKey.Equal(s.rotated) {
		t.Fatal("agent did not switch to the key the cloud accepts")
	}
}

func TestUnsettledRotationNeverReplacesOrLosesThePendingKey(t *testing.T) {
	dir := t.TempDir()
	id, _ := identity.LoadOrCreate(dir)
	_ = id.SaveRecord(identity.Record{GatewayID: "g", Kind: "development", KeyCreatedAt: time.Now().Add(-40 * 24 * time.Hour)})
	pending, _ := id.BeginRotation()
	// The cloud has the pending key and the client already uses it (saving it failed).
	s := &fakeSender{acceptKey: pending.Public().(ed25519.PublicKey), currentKey: pending}
	a := newAgent(s)
	a.Identity = id
	a.RotateKeyAfter = 30 * 24 * time.Hour
	a.maybeRotateKey(context.Background())
	if s.rotated != nil {
		t.Fatal("started another rotation while one was unsettled")
	}
	reloaded, _ := identity.LoadOrCreate(dir)
	if !reloaded.PrivateKey.Equal(pending) {
		t.Fatal("the only key the cloud accepts was discarded")
	}
}

func TestReplayKeepsReportsWhileTheKeyIsUnsettled(t *testing.T) {
	id, _ := identity.LoadOrCreate(t.TempDir())
	_, _ = id.BeginRotation()
	a := newAgent(&fakeSender{failWith: &transport.APIError{Status: 401, Code: "unauthorized"}})
	a.Identity = id
	a.Buffer, _ = buffer.New(t.TempDir())
	_ = a.Buffer.Push([]byte(`{}`))
	a.drainBuffer(context.Background())
	if a.Buffer.Len() != 1 {
		t.Fatal("saved report was dropped because of an outdated key")
	}
}

func TestCommandsRunWhenTheRouterClockIsWrong(t *testing.T) {
	now := time.Now()
	s := &fakeSender{serverTime: now.Format(time.RFC3339Nano), commands: []protocol.CommandEnvelope{
		{ID: "eeeeeeeeeeeeeeeeeeeeeeee", Type: "agent.version", ExpiresAt: now.Add(30 * time.Second).Format(time.RFC3339Nano), TimeoutSec: 10},
		{ID: "ffffffffffffffffffffffff", Type: "agent.version", ExpiresAt: now.Add(-time.Second).Format(time.RFC3339Nano), TimeoutSec: 10},
	}}
	a := newAgent(s)
	a.Now = func() time.Time { return time.Now().Add(4 * time.Minute) }
	if err := a.pollCommands(context.Background()); err != nil {
		t.Fatal(err)
	}
	if r := s.results["eeeeeeeeeeeeeeeeeeeeeeee"]; r.Status != "succeeded" {
		t.Fatalf("valid command refused: %+v", r)
	}
	if r := s.results["ffffffffffffffffffffffff"]; r.Status != "rejected" {
		t.Fatalf("expired command ran: %+v", r)
	}
}

func TestRunningAgentAdoptsAKeyRotatedByTheCommandLine(t *testing.T) {
	dir := t.TempDir()
	running, _ := identity.LoadOrCreate(dir)
	_ = running.SaveRecord(identity.Record{GatewayID: "g", Kind: "development"})
	old := running.PrivateKey
	// `homelink-agent rotate-key` is a separate process with its own copy.
	cli, _ := identity.LoadOrCreate(dir)
	next, _ := cli.BeginRotation()
	if err := cli.CommitRotation(); err != nil {
		t.Fatal(err)
	}
	s := &fakeSender{currentKey: old, acceptKey: next.Public().(ed25519.PublicKey)}
	a := newAgent(s)
	a.Identity = running
	a.Buffer, _ = buffer.New(t.TempDir())
	ctx, cancel := context.WithTimeout(context.Background(), 2500*time.Millisecond)
	defer cancel()
	if err := a.Run(ctx); err != nil {
		t.Fatal(err)
	}
	if len(s.telemetry) == 0 || !s.currentKey.Equal(next) {
		t.Fatal("the running agent kept using the replaced key")
	}
}

func TestRunStopsWhenDecommissionedByTheCommandLine(t *testing.T) {
	dir := t.TempDir()
	id, _ := identity.LoadOrCreate(dir)
	_ = id.SaveRecord(identity.Record{GatewayID: "g", Kind: "development"})
	cli, _ := identity.LoadOrCreate(dir)
	if err := cli.Decommission(); err != nil {
		t.Fatal(err)
	}
	s := &fakeSender{}
	a := newAgent(s)
	a.Identity = id
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	if err := a.Run(ctx); err != nil || ctx.Err() != nil {
		t.Fatalf("Run = %v, timed out = %v", err, ctx.Err())
	}
	if len(s.telemetry) != 0 {
		t.Fatal("reported after being decommissioned")
	}
}

func TestHeartbeatsAreSentAlongsideTelemetry(t *testing.T) {
	s := &fakeSender{}
	a := newAgent(s) // both intervals are one minute, as the server asks
	ctx, cancel := context.WithTimeout(context.Background(), 3500*time.Millisecond)
	defer cancel()
	_ = a.Run(ctx)
	if s.heartbeats == 0 {
		t.Fatal("no heartbeat: the cloud would never learn a new agent version or its capabilities")
	}
}

func TestStoppingDoesNotRecordAnOutage(t *testing.T) {
	s := &fakeSender{failWith: errors.New("network down")}
	a := newAgent(s)
	a.Buffer, _ = buffer.New(t.TempDir())
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	_, _ = a.sendTelemetry(ctx)
	if a.Buffer.Len() != 0 {
		t.Fatal("a report cut short by stopping was saved")
	}
}

func TestStatusShowsARejectedReport(t *testing.T) {
	dir := t.TempDir()
	id, _ := identity.LoadOrCreate(dir)
	_ = id.SaveRecord(identity.Record{GatewayID: "g", Kind: "development"})
	s := &fakeSender{failWith: &transport.APIError{Status: 400, Code: "invalid_request"}}
	a := newAgent(s)
	a.Identity = id
	ctx, cancel := context.WithTimeout(context.Background(), 200*time.Millisecond)
	defer cancel()
	_ = a.Run(ctx)
	data, err := os.ReadFile(filepath.Join(dir, "status.json"))
	if err != nil {
		t.Fatal(err)
	}
	var st Status
	if json.Unmarshal(data, &st) != nil || st.LastError == "" || st.LastSuccessAt != "" {
		t.Fatalf("status hides the rejection: %s", data)
	}
}
