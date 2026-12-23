// Package diagnostics runs real, bounded connectivity measurements from the
// agent host: DNS resolution and TCP connect latency. These are always
// genuine measurements, including when the agent runs in development mode.
//
// TCP connect time is used instead of ICMP ping because ICMP requires raw
// socket privileges; the agent runs without root where possible.
package diagnostics

import (
	"context"
	"net"
	"sort"
	"time"

	"github.com/antonyarunga8-hub/Arunga-Studio-Homelink/gateway/internal/protocol"
)

type Config struct {
	DNSName      string
	TCPTargets   []string
	Attempts     int
	ProbeTimeout time.Duration
}

func DefaultConfig() Config {
	return Config{
		DNSName:      "example.com",
		TCPTargets:   []string{"1.1.1.1:443", "8.8.8.8:443", "9.9.9.9:443"},
		Attempts:     2,
		ProbeTimeout: 3 * time.Second,
	}
}

type Dialer func(ctx context.Context, network, addr string) (net.Conn, error)
type Resolver func(ctx context.Context, host string) ([]string, error)

type Runner struct {
	Config  Config
	Dial    Dialer
	Resolve Resolver
}

func NewRunner(cfg Config) *Runner {
	d := &net.Dialer{}
	return &Runner{Config: cfg, Dial: d.DialContext, Resolve: net.DefaultResolver.LookupHost}
}

func ms(d time.Duration) *float64 {
	v := float64(d.Microseconds()) / 1000
	return &v
}

func (r *Runner) Run(ctx context.Context) protocol.Internet {
	dns := protocol.Probe{Target: r.Config.DNSName}
	{
		c, cancel := context.WithTimeout(ctx, r.Config.ProbeTimeout)
		start := time.Now()
		addrs, err := r.Resolve(c, r.Config.DNSName)
		cancel()
		if err == nil && len(addrs) > 0 {
			dns.OK = true
			dns.LatencyMs = ms(time.Since(start))
		} else {
			dns.Error = "resolution failed"
		}
	}

	var probes []protocol.Probe
	var latencies []float64
	for _, target := range r.Config.TCPTargets {
		for a := 0; a < r.Config.Attempts; a++ {
			p := protocol.Probe{Target: target}
			c, cancel := context.WithTimeout(ctx, r.Config.ProbeTimeout)
			start := time.Now()
			conn, err := r.Dial(c, "tcp", target)
			elapsed := time.Since(start)
			cancel()
			if err == nil {
				_ = conn.Close()
				p.OK = true
				p.LatencyMs = ms(elapsed)
				latencies = append(latencies, *p.LatencyMs)
			} else {
				p.Error = "connect failed"
			}
			probes = append(probes, p)
		}
	}
	if len(probes) > 10 {
		probes = probes[:10]
	}

	failed := 0
	for _, p := range probes {
		if !p.OK {
			failed++
		}
	}
	out := protocol.Internet{
		Reachable:     len(latencies) > 0,
		DNS:           dns,
		Probes:        probes,
		PacketLossPct: float64(failed) / float64(len(probes)) * 100,
		Source:        protocol.SourceMeasured,
	}
	if len(latencies) > 0 {
		out.MedianLatencyMs = median(latencies)
	}
	return out
}

func median(v []float64) *float64 {
	s := append([]float64(nil), v...)
	sort.Float64s(s)
	n := len(s)
	var m float64
	if n%2 == 1 {
		m = s[n/2]
	} else {
		m = (s[n/2-1] + s[n/2]) / 2
	}
	return &m
}
