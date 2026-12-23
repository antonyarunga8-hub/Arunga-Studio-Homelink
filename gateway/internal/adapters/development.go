package adapters

import (
	"context"
	"strconv"
	"time"

	"github.com/antonyarunga8-hub/Arunga-Studio-Homelink/gateway/internal/protocol"
)

// Development produces a SIMULATED household device inventory so the full
// cloud → web path can be exercised without router hardware. Every report it
// produces is labelled "simulated" and the cloud displays it as development
// data. It never claims to be a router.
//
// All MACs are locally administered (02:…) so they cannot collide with real
// vendor-assigned addresses.
type Development struct {
	Now func() time.Time
}

func NewDevelopment() *Development { return &Development{Now: time.Now} }

func (d *Development) Kind() string { return "development" }

func (d *Development) Capabilities() []string {
	return []string{"network.read", "devices.read", "diagnostics.connectivity", "diagnostics.dns", "diagnostics.latency"}
}

func (d *Development) GatewayStats(_ context.Context) protocol.GatewayStats {
	return protocol.GatewayStats{Source: protocol.SourceSimulated}
}

type simDevice struct {
	mac, host, conn, band string
	signal                int
	periodMin             int // device toggles offline for one slot per period; 0 = always online
}

var simulated = []simDevice{
	{"02:48:4c:00:00:01", "dev-sim-phone-1", "wifi", "5GHz", -52, 0},
	{"02:48:4c:00:00:02", "dev-sim-laptop", "wifi", "5GHz", -61, 0},
	{"02:48:4c:00:00:03", "dev-sim-tv", "ethernet", "", 0, 0},
	{"02:48:4c:00:00:04", "dev-sim-tablet", "wifi", "2.4GHz", -70, 6},
	{"02:48:4c:00:00:05", "", "wifi", "2.4GHz", -78, 4},
	{"02:48:4c:00:00:06", "dev-sim-printer", "wifi", "2.4GHz", -66, 0},
}

func (d *Development) Devices(_ context.Context) (protocol.Devices, error) {
	minute := d.Now().Unix() / 60
	items := make([]protocol.Device, 0, len(simulated))
	for i, s := range simulated {
		online := s.periodMin == 0 || minute%int64(s.periodMin) != 0
		dev := protocol.Device{
			MAC:        s.mac,
			IPv4:       "192.168.50." + strconv.Itoa(20+i),
			Hostname:   s.host,
			Connection: s.conn,
			Band:       s.band,
			Online:     online,
		}
		if s.conn == "wifi" {
			sig := s.signal
			dev.SignalDbm = &sig
		}
		items = append(items, dev)
	}
	return protocol.Devices{Items: items, Source: protocol.SourceSimulated}, nil
}
