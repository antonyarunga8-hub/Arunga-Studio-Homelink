package adapters

import (
	"bufio"
	"context"
	"encoding/binary"
	"encoding/hex"
	"net"
	"strings"
)

// GatewayChecker is implemented by adapters that can verify the local network
// path. Outcome is "pass", "fail" or "unsupported".
type GatewayChecker interface {
	GatewayCheck(ctx context.Context) (outcome, target, detail string)
}

// CheckGateway runs the adapter's local check, or reports it unsupported.
func CheckGateway(ctx context.Context, a Adapter) (outcome, target, detail string) {
	if c, ok := a.(GatewayChecker); ok {
		return c.GatewayCheck(ctx)
	}
	return "unsupported", "", "This gateway type cannot check the local network path."
}

// DefaultGatewayIPv4 parses /proc/net/route and returns the default route's gateway.
func DefaultGatewayIPv4(fs FS) (gw, iface string, err error) {
	f, err := fs.Open("/proc/net/route")
	if err != nil {
		return "", "", err
	}
	defer f.Close()
	sc := bufio.NewScanner(f)
	first := true
	for sc.Scan() {
		if first {
			first = false
			continue
		}
		fields := strings.Fields(sc.Text())
		if len(fields) < 3 || fields[1] != "00000000" {
			continue
		}
		raw, err := hex.DecodeString(fields[2])
		if err != nil || len(raw) != 4 {
			continue
		}
		ip := make(net.IP, 4)
		binary.LittleEndian.PutUint32(ip, binary.BigEndian.Uint32(raw))
		if ip.Equal(net.IPv4zero) {
			continue
		}
		return ip.String(), fields[0], nil
	}
	return "", "", sc.Err()
}

// GatewayCheck on a Linux host: a default route exists and the next hop has
// a complete neighbour (ARP) entry, i.e. it answered recently on the LAN.
func (l *Linux) GatewayCheck(_ context.Context) (string, string, string) {
	gw, iface, err := DefaultGatewayIPv4(l.FS)
	if err != nil {
		return "fail", "", "Could not read the routing table."
	}
	if gw == "" {
		return "fail", "", "This host has no default route, so it cannot reach the internet."
	}
	entries, err := ReadARP(l.FS, nil)
	if err == nil {
		for _, e := range entries {
			if e.IP == gw && e.Complete {
				return "pass", gw, "The default gateway on " + iface + " is answering on the local network."
			}
		}
	}
	return "fail", gw, "The default gateway on " + iface + " has not answered on the local network recently."
}

// GatewayCheck on OpenWrt: the LAN bridge interface is up.
func (o *OpenWrt) GatewayCheck(_ context.Context) (string, string, string) {
	iface := "br-lan"
	if len(o.LANInterfaces) > 0 {
		iface = o.LANInterfaces[0]
	}
	state, err := readAll(o.FS, "/sys/class/net/"+iface+"/operstate")
	if err != nil {
		return "fail", iface, "Could not read the state of the LAN interface " + iface + "."
	}
	if strings.TrimSpace(state) == "up" {
		return "pass", iface, "The LAN interface " + iface + " is up."
	}
	return "fail", iface, "The LAN interface " + iface + " is " + strings.TrimSpace(state) + "."
}
