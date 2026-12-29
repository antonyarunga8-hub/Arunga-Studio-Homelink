package adapters

import (
	"bufio"
	"context"
	"io"
	"net"
	"os"
	"sort"
	"strconv"
	"strings"

	"github.com/antonyarunga8-hub/Arunga-Studio-Homelink/gateway/internal/protocol"
)

// FS abstracts file reads so parsers can be tested against fixtures.
type FS interface {
	Open(name string) (io.ReadCloser, error)
}

type osFS struct{}

func (osFS) Open(name string) (io.ReadCloser, error) { return os.Open(name) }

// Linux reads kernel tables on a generic Linux host acting as the household
// gateway. It sees neighbours from the ARP table only; it cannot tell Wi-Fi
// from Ethernet, so connection is reported as "unknown".
type Linux struct {
	FS FS
	// LANInterfaces limits discovery to these interfaces (e.g. br-lan). Empty = all.
	LANInterfaces []string
	// Nudge makes the kernel re-check neighbours for the next report. Optional.
	Nudge func(ips []string)
}

func NewLinux(lan []string) *Linux {
	return &Linux{FS: osFS{}, LANInterfaces: lan, Nudge: NudgeNeighbours}
}

func (l *Linux) Kind() string { return "linux" }

func (l *Linux) Capabilities() []string {
	return []string{"network.read", "devices.read", "diagnostics.connectivity", "diagnostics.dns", "diagnostics.latency", "diagnostics.gateway"}
}

func (l *Linux) GatewayStats(_ context.Context) protocol.GatewayStats {
	return ReadProcStats(l.FS)
}

func (l *Linux) Devices(_ context.Context) (protocol.Devices, error) {
	entries, err := ReadARP(l.FS, l.LANInterfaces)
	if err != nil {
		return protocol.Devices{}, err
	}
	nudge(l.Nudge, entries)
	items := make([]protocol.Device, 0, len(entries))
	at := map[string]int{}
	for _, e := range entries {
		// A device whose address changed is listed twice: once live, once as a failed lookup.
		if i, seen := at[e.MAC]; seen {
			if e.Complete && !items[i].Online {
				items[i].IPv4, items[i].Online = e.IP, true
			}
			continue
		}
		at[e.MAC] = len(items)
		items = append(items, protocol.Device{MAC: e.MAC, IPv4: e.IP, Connection: "unknown", Online: e.Complete})
	}
	return protocol.Devices{Items: capDevices(items), Source: protocol.SourceMeasured}, nil
}

type ARPEntry struct {
	IP       string
	MAC      string
	Device   string
	Complete bool
}

// ReadARP parses /proc/net/arp.
func ReadARP(fs FS, ifaces []string) ([]ARPEntry, error) {
	f, err := fs.Open("/proc/net/arp")
	if err != nil {
		return nil, err
	}
	defer f.Close()
	allowed := map[string]bool{}
	for _, i := range ifaces {
		allowed[i] = true
	}
	var out []ARPEntry
	sc := bufio.NewScanner(f)
	first := true
	for sc.Scan() {
		if first {
			first = false
			continue
		}
		fields := strings.Fields(sc.Text())
		if len(fields) < 6 {
			continue
		}
		ip, flags, mac, dev := fields[0], fields[2], NormalizeMAC(fields[3]), fields[5]
		if mac == "" || net.ParseIP(ip).To4() == nil {
			continue
		}
		if len(allowed) > 0 && !allowed[dev] {
			continue
		}
		f, _ := strconv.ParseUint(strings.TrimPrefix(flags, "0x"), 16, 32)
		out = append(out, ARPEntry{IP: ip, MAC: mac, Device: dev, Complete: f&0x2 != 0})
	}
	return out, sc.Err()
}

// NudgeNeighbours sends one empty UDP datagram to the discard port of each
// address. The ARP table keeps showing a device that has left until something
// tries to reach it; this makes the kernel ask "are you still there?" for
// entries it has not confirmed lately, so the next report is right. Only
// private addresses already in the table are contacted: this is not a scan.
func NudgeNeighbours(ips []string) {
	for _, ip := range ips {
		c, err := net.Dial("udp4", net.JoinHostPort(ip, "9"))
		if err != nil {
			continue
		}
		_, _ = c.Write([]byte{0})
		_ = c.Close()
	}
}

func nudge(f func([]string), entries []ARPEntry) {
	if f == nil {
		return
	}
	var ips []string
	for _, e := range entries {
		if e.Complete && net.ParseIP(e.IP).IsPrivate() && len(ips) < 512 {
			ips = append(ips, e.IP)
		}
	}
	f(ips)
}

// ReadProcStats reads uptime, load and memory from /proc. Missing files are
// simply omitted from the result.
func ReadProcStats(fs FS) protocol.GatewayStats {
	stats := protocol.GatewayStats{Source: protocol.SourceMeasured}
	if b, err := readAll(fs, "/proc/uptime"); err == nil {
		if f := strings.Fields(b); len(f) > 0 {
			if v, err := strconv.ParseFloat(f[0], 64); err == nil {
				u := uint64(v)
				stats.UptimeSec = &u
			}
		}
	}
	if b, err := readAll(fs, "/proc/loadavg"); err == nil {
		if f := strings.Fields(b); len(f) > 0 {
			if v, err := strconv.ParseFloat(f[0], 64); err == nil {
				stats.Load1 = &v
			}
		}
	}
	if b, err := readAll(fs, "/proc/meminfo"); err == nil {
		var total, avail float64
		for _, line := range strings.Split(b, "\n") {
			f := strings.Fields(line)
			if len(f) < 2 {
				continue
			}
			v, _ := strconv.ParseFloat(f[1], 64)
			switch f[0] {
			case "MemTotal:":
				total = v
			case "MemAvailable:":
				avail = v
			}
		}
		if total > 0 && avail > 0 && avail <= total {
			p := (total - avail) / total * 100
			stats.MemoryUsedPct = &p
		}
	}
	return stats
}

func readAll(fs FS, name string) (string, error) {
	f, err := fs.Open(name)
	if err != nil {
		return "", err
	}
	defer f.Close()
	b, err := io.ReadAll(io.LimitReader(f, 1<<20))
	return string(b), err
}

// capDevices applies the protocol's limit of 512 devices. The order is fixed
// (online first, then by address) so that the same devices are kept each time.
func capDevices(items []protocol.Device) []protocol.Device {
	sort.Slice(items, func(i, j int) bool {
		if items[i].Online != items[j].Online {
			return items[i].Online
		}
		return items[i].MAC < items[j].MAC
	})
	if len(items) > 512 {
		return items[:512]
	}
	return items
}
