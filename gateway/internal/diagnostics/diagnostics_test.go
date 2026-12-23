package diagnostics

import (
	"context"
	"errors"
	"net"
	"testing"
	"time"
)

func TestComputesLossAndMedianFromProbes(t *testing.T) {
	r := &Runner{
		Config: Config{DNSName: "example.com", TCPTargets: []string{"ok:1", "bad:1"}, Attempts: 2, ProbeTimeout: time.Second},
		Dial: func(_ context.Context, _, addr string) (net.Conn, error) {
			if addr == "bad:1" {
				return nil, errors.New("refused")
			}
			c1, c2 := net.Pipe()
			_ = c2.Close()
			return c1, nil
		},
		Resolve: func(context.Context, string) ([]string, error) { return []string{"93.184.215.14"}, nil },
	}
	got := r.Run(context.Background())
	if !got.Reachable || !got.DNS.OK || got.Source != "measured" {
		t.Fatalf("unexpected result %+v", got)
	}
	if len(got.Probes) != 4 || got.PacketLossPct != 50 {
		t.Fatalf("want 4 probes at 50%% loss, got %d at %.0f%%", len(got.Probes), got.PacketLossPct)
	}
	if got.MedianLatencyMs == nil {
		t.Fatal("median latency missing")
	}
}

func TestUnreachableWhenAllProbesFail(t *testing.T) {
	r := &Runner{
		Config:  Config{DNSName: "x", TCPTargets: []string{"a:1"}, Attempts: 1, ProbeTimeout: time.Second},
		Dial:    func(context.Context, string, string) (net.Conn, error) { return nil, errors.New("down") },
		Resolve: func(context.Context, string) ([]string, error) { return nil, errors.New("nxdomain") },
	}
	got := r.Run(context.Background())
	if got.Reachable || got.DNS.OK || got.PacketLossPct != 100 || got.MedianLatencyMs != nil {
		t.Fatalf("unexpected result %+v", got)
	}
}

func TestMedian(t *testing.T) {
	if m := *median([]float64{5, 1, 3}); m != 3 {
		t.Errorf("odd median = %v", m)
	}
	if m := *median([]float64{4, 1, 3, 2}); m != 2.5 {
		t.Errorf("even median = %v", m)
	}
}
