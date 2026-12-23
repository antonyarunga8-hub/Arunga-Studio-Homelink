package adapters

import (
	"context"
	"testing"
)

func TestDefaultGatewayParsesProcRoute(t *testing.T) {
	fs := fixtureFS{"/proc/net/route": "Iface\tDestination\tGateway \tFlags\tRefCnt\tUse\tMetric\tMask\t\tMTU\tWindow\tIRTT\n" +
		"eth0\t0000A8C0\t00000000\t0001\t0\t0\t0\t00FFFFFF\t0\t0\t0\n" +
		"eth0\t00000000\t0101A8C0\t0003\t0\t0\t100\t00000000\t0\t0\t0\n"}
	gw, iface, err := DefaultGatewayIPv4(fs)
	if err != nil || gw != "192.168.1.1" || iface != "eth0" {
		t.Fatalf("gw=%q iface=%q err=%v", gw, iface, err)
	}
}

func TestLinuxGatewayCheck(t *testing.T) {
	route := "Iface\tDestination\tGateway\n eth0\t00000000\t0101A8C0\t0003\n"
	arpUp := "IP address       HW type     Flags       HW address            Mask     Device\n192.168.1.1      0x1         0x2         aa:bb:cc:dd:ee:01     *        eth0\n"
	arpDown := "IP address       HW type     Flags       HW address            Mask     Device\n192.168.1.1      0x1         0x0         aa:bb:cc:dd:ee:01     *        eth0\n"
	if o, _, _ := (&Linux{FS: fixtureFS{"/proc/net/route": route, "/proc/net/arp": arpUp}}).GatewayCheck(context.Background()); o != "pass" {
		t.Fatalf("up: %s", o)
	}
	if o, _, _ := (&Linux{FS: fixtureFS{"/proc/net/route": route, "/proc/net/arp": arpDown}}).GatewayCheck(context.Background()); o != "fail" {
		t.Fatalf("down: %s", o)
	}
}

func TestOpenWrtGatewayCheckAndDevelopmentUnsupported(t *testing.T) {
	o := &OpenWrt{FS: fixtureFS{"/sys/class/net/br-lan/operstate": "up\n"}, LANInterfaces: []string{"br-lan"}}
	if out, _, _ := o.GatewayCheck(context.Background()); out != "pass" {
		t.Fatal(out)
	}
	if out, _, _ := CheckGateway(context.Background(), NewDevelopment()); out != "unsupported" {
		t.Fatal(out)
	}
}
