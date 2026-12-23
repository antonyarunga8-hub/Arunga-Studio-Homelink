// Package agent runs the gateway's outbound reporting loop: heartbeats and
// telemetry, with bounded exponential backoff when the cloud is unreachable.
// It accepts no inbound connections and executes no cloud-supplied commands
// (the allowlisted command channel is a later phase).
package agent

import (
	"context"
	"errors"
	"log/slog"
	"time"

	"github.com/antonyarunga8-hub/Arunga-Studio-Homelink/gateway/internal/adapters"
	"github.com/antonyarunga8-hub/Arunga-Studio-Homelink/gateway/internal/diagnostics"
	"github.com/antonyarunga8-hub/Arunga-Studio-Homelink/gateway/internal/protocol"
	"github.com/antonyarunga8-hub/Arunga-Studio-Homelink/gateway/internal/transport"
)

const Version = "0.1.0"

type Sender interface {
	Heartbeat(ctx context.Context, hb protocol.Heartbeat) error
	SendTelemetry(ctx context.Context, t protocol.Telemetry) error
}

type Agent struct {
	Adapter           adapters.Adapter
	Diagnostics       *diagnostics.Runner
	Client            Sender
	Log               *slog.Logger
	HeartbeatInterval time.Duration
	TelemetryInterval time.Duration
	Now               func() time.Time
}

// Collect builds one telemetry report from the adapter and live diagnostics.
func (a *Agent) Collect(ctx context.Context) (protocol.Telemetry, error) {
	devices, err := a.Adapter.Devices(ctx)
	if err != nil {
		return protocol.Telemetry{}, err
	}
	if devices.Items == nil {
		devices.Items = []protocol.Device{}
	}
	return protocol.Telemetry{
		ObservedAt: a.Now().UTC().Format(time.RFC3339Nano),
		Gateway:    a.Adapter.GatewayStats(ctx),
		Internet:   a.Diagnostics.Run(ctx),
		Devices:    devices,
	}, nil
}

// Run blocks until ctx is cancelled or the gateway is revoked.
func (a *Agent) Run(ctx context.Context) error {
	backoff := time.Duration(0)
	nextHeartbeat := time.Time{}
	nextTelemetry := time.Time{}

	for {
		now := a.Now()
		var err error
		switch {
		case !now.Before(nextTelemetry):
			var t protocol.Telemetry
			t, err = a.Collect(ctx)
			if err == nil {
				err = a.Client.SendTelemetry(ctx, t)
			}
			if err == nil {
				a.Log.Info("telemetry sent", "devices", len(t.Devices.Items), "source", t.Devices.Source, "reachable", t.Internet.Reachable)
				nextTelemetry = now.Add(a.TelemetryInterval)
				nextHeartbeat = now.Add(a.HeartbeatInterval) // telemetry also refreshes last-seen
			}
		case !now.Before(nextHeartbeat):
			hb := protocol.Heartbeat{AgentVersion: Version, UptimeSec: a.Adapter.GatewayStats(ctx).UptimeSec}
			err = a.Client.Heartbeat(ctx, hb)
			if err == nil {
				nextHeartbeat = now.Add(a.HeartbeatInterval)
			}
		}

		if errors.Is(err, transport.ErrRevoked) {
			a.Log.Error("this gateway was removed from its household; stopping. Run `decommission` and enroll again to reuse it.")
			return err
		}
		if err != nil {
			backoff = nextBackoff(backoff)
			a.Log.Warn("cloud request failed; backing off", "error", err, "retryIn", backoff)
		} else {
			backoff = 0
		}

		wait := backoff
		if wait == 0 {
			next := nextHeartbeat
			if nextTelemetry.Before(next) {
				next = nextTelemetry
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

func nextBackoff(cur time.Duration) time.Duration {
	if cur == 0 {
		return 5 * time.Second
	}
	cur *= 2
	if cur > 5*time.Minute {
		cur = 5 * time.Minute
	}
	return cur
}
