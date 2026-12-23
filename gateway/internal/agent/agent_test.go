package agent

import (
	"context"
	"errors"
	"io"
	"log/slog"
	"net"
	"testing"
	"time"

	"github.com/antonyarunga8-hub/Arunga-Studio-Homelink/gateway/internal/adapters"
	"github.com/antonyarunga8-hub/Arunga-Studio-Homelink/gateway/internal/diagnostics"
	"github.com/antonyarunga8-hub/Arunga-Studio-Homelink/gateway/internal/protocol"
	"github.com/antonyarunga8-hub/Arunga-Studio-Homelink/gateway/internal/transport"
)

type fakeSender struct {
	telemetry []protocol.Telemetry
	failWith  error
}

func (f *fakeSender) Heartbeat(context.Context, protocol.Heartbeat) error { return f.failWith }
func (f *fakeSender) SendTelemetry(_ context.Context, t protocol.Telemetry) error {
	if f.failWith != nil {
		return f.failWith
	}
	f.telemetry = append(f.telemetry, t)
	return nil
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
		Now:               time.Now,
	}
}

func TestCollectLabelsDevelopmentDataAsSimulated(t *testing.T) {
	tel, err := newAgent(&fakeSender{}).Collect(context.Background())
	if err != nil {
		t.Fatal(err)
	}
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

func TestBackoffIsBounded(t *testing.T) {
	d := time.Duration(0)
	for i := 0; i < 20; i++ {
		d = nextBackoff(d)
	}
	if d != 5*time.Minute {
		t.Fatalf("backoff = %v", d)
	}
}
