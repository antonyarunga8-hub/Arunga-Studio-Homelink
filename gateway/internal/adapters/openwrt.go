package adapters

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"net"
	"os/exec"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/antonyarunga8-hub/Arunga-Studio-Homelink/gateway/internal/protocol"
)

// UbusRunner executes read-only ubus queries. The production implementation
// only ever runs the fixed `ubus` binary with argument shapes checked by
// allowedUbusCall — no shell, no user- or cloud-supplied arguments.
type UbusRunner func(ctx context.Context, args ...string) ([]byte, error)

var hostapdObjectRe = regexp.MustCompile(`^hostapd\.[A-Za-z0-9_.-]{1,32}$`)

func allowedUbusCall(args []string) bool {
	switch {
	case len(args) == 2 && args[0] == "list" && args[1] == "hostapd.*":
		return true
	case len(args) == 3 && args[0] == "call" && hostapdObjectRe.MatchString(args[1]) &&
		(args[2] == "get_clients" || args[2] == "get_status"):
		return true
	}
	return false
}

func execUbus(ctx context.Context, args ...string) ([]byte, error) {
	if !allowedUbusCall(args) {
		return nil, errors.New("ubus call not in allowlist")
	}
	c, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	return exec.CommandContext(c, "ubus", args...).Output()
}

// OpenWrt reads DHCP leases, the ARP table and hostapd station lists.
//
// Verification status: parsers are unit-tested against fixture data shaped
// like OpenWrt 23.05 output. NOT yet verified on physical OpenWrt hardware.
type OpenWrt struct {
	FS            FS
	Ubus          UbusRunner
	LANInterfaces []string
	LeasesPath    string
	// Nudge makes the kernel re-check neighbours for the next report. Optional.
	Nudge func(ips []string)
}

func NewOpenWrt() *OpenWrt {
	return &OpenWrt{FS: osFS{}, Ubus: execUbus, LANInterfaces: []string{"br-lan"}, LeasesPath: "/tmp/dhcp.leases", Nudge: NudgeNeighbours}
}

func (o *OpenWrt) Kind() string { return "openwrt" }

func (o *OpenWrt) Capabilities() []string {
	return []string{"network.read", "devices.read", "wifi.stations.read", "diagnostics.connectivity", "diagnostics.dns", "diagnostics.latency", "diagnostics.gateway"}
}

func (o *OpenWrt) GatewayStats(_ context.Context) protocol.GatewayStats { return ReadProcStats(o.FS) }

type lease struct {
	IP       string
	Hostname string
}

// ReadLeases parses dnsmasq's lease file: "<expiry> <mac> <ip> <hostname> <client-id>".
func ReadLeases(fs FS, path string) (map[string]lease, error) {
	f, err := fs.Open(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	out := map[string]lease{}
	sc := bufio.NewScanner(f)
	for sc.Scan() {
		fields := strings.Fields(sc.Text())
		if len(fields) < 4 {
			continue
		}
		mac := NormalizeMAC(fields[1])
		if mac == "" {
			continue
		}
		ip := fields[2]
		if net.ParseIP(ip).To4() == nil {
			ip = "" // one malformed address must not make the cloud reject the report
		}
		out[mac] = lease{IP: ip, Hostname: SanitizeHostname(fields[3])}
	}
	return out, sc.Err()
}

type station struct {
	SignalDbm *int
	Band      string
}

func bandFromFreq(mhz int) string {
	switch {
	case mhz >= 2400 && mhz < 2500:
		return "2.4GHz"
	case mhz >= 5150 && mhz < 5925:
		return "5GHz"
	case mhz >= 5925 && mhz <= 7125:
		return "6GHz"
	}
	return ""
}

// WifiStations queries hostapd over ubus for associated stations.
func (o *OpenWrt) WifiStations(ctx context.Context) (map[string]station, error) {
	out := map[string]station{}
	listing, err := o.Ubus(ctx, "list", "hostapd.*")
	if err != nil {
		return out, err
	}
	for _, obj := range strings.Fields(string(listing)) {
		if !hostapdObjectRe.MatchString(obj) {
			continue
		}
		band := ""
		if raw, err := o.Ubus(ctx, "call", obj, "get_status"); err == nil {
			var st struct {
				Freq int `json:"freq"`
			}
			if json.Unmarshal(raw, &st) == nil {
				band = bandFromFreq(st.Freq)
			}
		}
		raw, err := o.Ubus(ctx, "call", obj, "get_clients")
		if err != nil {
			continue
		}
		var resp struct {
			Clients map[string]struct {
				Signal     *int  `json:"signal"`
				Authorized *bool `json:"authorized"`
			} `json:"clients"`
		}
		if err := json.Unmarshal(raw, &resp); err != nil {
			continue
		}
		for mac, c := range resp.Clients {
			m := NormalizeMAC(mac)
			if m == "" {
				continue
			}
			if c.Authorized != nil && !*c.Authorized {
				continue // still logging in, or using a wrong password: not on the network
			}
			s := station{Band: band}
			if c.Signal != nil && *c.Signal <= 0 && *c.Signal >= -120 {
				s.SignalDbm = c.Signal
			}
			out[m] = s
		}
	}
	return out, nil
}

func (o *OpenWrt) Devices(ctx context.Context) (protocol.Devices, error) {
	// Without the ARP table nobody can be seen as connected, so the list would
	// wrongly show the whole household offline. Report it as unavailable instead.
	all, err := ReadARP(o.FS, nil)
	if err != nil {
		return protocol.Devices{}, err
	}
	leases, _ := ReadLeases(o.FS, o.LeasesPath) // Optional: DHCP may run elsewhere.
	// Homes with VLANs or a guest network have more than one LAN interface. A
	// device this router gave an address to is on one of them; anything else
	// outside the main LAN (such as the provider's equipment) is ignored.
	var arp []ARPEntry
	for _, e := range all {
		_, leased := leases[e.MAC]
		if leased || len(o.LANInterfaces) == 0 || slices.Contains(o.LANInterfaces, e.Device) {
			arp = append(arp, e)
		}
	}
	nudge(o.Nudge, arp)
	stations, _ := o.WifiStations(ctx) // Wi-Fi data is optional: wired-only routers have no hostapd.

	type merged struct{ d protocol.Device }
	byMAC := map[string]*merged{}
	get := func(mac string) *merged {
		if m, ok := byMAC[mac]; ok {
			return m
		}
		m := &merged{d: protocol.Device{MAC: mac, Connection: "unknown"}}
		byMAC[mac] = m
		return m
	}
	for mac, l := range leases {
		m := get(mac)
		m.d.IPv4 = l.IP
		m.d.Hostname = l.Hostname
	}
	for _, e := range arp {
		m := get(e.MAC)
		if m.d.IPv4 == "" {
			m.d.IPv4 = e.IP
		}
		if e.Complete {
			m.d.Online = true
		}
	}
	for mac, s := range stations {
		m := get(mac)
		m.d.Connection = "wifi"
		m.d.Band = s.Band
		m.d.SignalDbm = s.SignalDbm
		m.d.Online = true // associated to an access point right now
	}
	items := make([]protocol.Device, 0, len(byMAC))
	for _, m := range byMAC {
		items = append(items, m.d)
	}
	return protocol.Devices{Items: capDevices(items), Source: protocol.SourceReportedByRouter}, nil
}
