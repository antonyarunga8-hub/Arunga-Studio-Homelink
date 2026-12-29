package adapters

import (
	"context"
	"errors"
	"io"
	"strings"
	"testing"
	"time"
)

// Fixtures are hand-written in the documented OpenWrt formats. Passing these
// tests does NOT mean the adapter has been verified on router hardware.
type fixtureFS map[string]string

func (f fixtureFS) Open(name string) (io.ReadCloser, error) {
	s, ok := f[name]
	if !ok {
		return nil, errors.New("not found: " + name)
	}
	return io.NopCloser(strings.NewReader(s)), nil
}

const arpFixture = `IP address       HW type     Flags       HW address            Mask     Device
192.168.1.10     0x1         0x2         AA:BB:CC:00:00:01     *        br-lan
192.168.1.11     0x1         0x0         aa:bb:cc:00:00:02     *        br-lan
192.168.1.12     0x1         0x2         00:00:00:00:00:00     *        br-lan
10.0.0.1         0x1         0x2         aa:bb:cc:00:00:09     *        eth1
192.168.1.13     0x1         0x2         01:00:5e:00:00:fb     *        br-lan
`

const leasesFixture = `1735000000 aa:bb:cc:00:00:01 192.168.1.10 phone-anna 01:aa:bb:cc:00:00:01
1735000000 aa:bb:cc:00:00:03 192.168.1.14 * *
1735000000 not-a-mac 192.168.1.15 bad *
`

func TestReadARPFiltersInterfaceAndInvalidMACs(t *testing.T) {
	entries, err := ReadARP(fixtureFS{"/proc/net/arp": arpFixture}, []string{"br-lan"})
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 2 {
		t.Fatalf("want 2 entries, got %d: %+v", len(entries), entries)
	}
	if entries[0].MAC != "aa:bb:cc:00:00:01" || !entries[0].Complete {
		t.Errorf("unexpected first entry %+v", entries[0])
	}
	if entries[1].Complete {
		t.Errorf("incomplete ARP entry reported as complete")
	}
}

func TestOpenWrtMergesLeasesARPAndStations(t *testing.T) {
	ubus := func(_ context.Context, args ...string) ([]byte, error) {
		if !allowedUbusCall(args) {
			t.Fatalf("adapter attempted non-allowlisted ubus call %v", args)
		}
		switch strings.Join(args, " ") {
		case "list hostapd.*":
			return []byte("hostapd.phy0-ap0\n"), nil
		case "call hostapd.phy0-ap0 get_status":
			return []byte(`{"freq": 5180}`), nil
		case "call hostapd.phy0-ap0 get_clients":
			return []byte(`{"freq":5180,"clients":{"AA:BB:CC:00:00:03":{"signal":-63}}}`), nil
		}
		return nil, errors.New("unexpected")
	}
	o := &OpenWrt{
		FS:            fixtureFS{"/proc/net/arp": arpFixture, "/tmp/dhcp.leases": leasesFixture},
		Ubus:          ubus,
		LANInterfaces: []string{"br-lan"},
		LeasesPath:    "/tmp/dhcp.leases",
	}
	got, err := o.Devices(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if got.Source != "reported_by_router" {
		t.Errorf("source = %s", got.Source)
	}
	byMAC := map[string]int{}
	for i, d := range got.Items {
		byMAC[d.MAC] = i
	}
	if len(got.Items) != 3 {
		t.Fatalf("want 3 devices, got %d: %+v", len(got.Items), got.Items)
	}
	phone := got.Items[byMAC["aa:bb:cc:00:00:01"]]
	if phone.Hostname != "phone-anna" || !phone.Online || phone.Connection != "unknown" {
		t.Errorf("phone = %+v", phone)
	}
	wifi := got.Items[byMAC["aa:bb:cc:00:00:03"]]
	if wifi.Connection != "wifi" || wifi.Band != "5GHz" || wifi.SignalDbm == nil || *wifi.SignalDbm != -63 || wifi.Hostname != "" {
		t.Errorf("wifi station = %+v", wifi)
	}
	if got.Items[byMAC["aa:bb:cc:00:00:02"]].Online {
		t.Errorf("incomplete ARP-only device should be offline")
	}
}

func TestUbusAllowlist(t *testing.T) {
	bad := [][]string{
		{"call", "system", "reboot"},
		{"call", "hostapd.x;rm -rf /", "get_clients"},
		{"call", "hostapd.phy0", "del_client"},
		{"list"},
	}
	for _, a := range bad {
		if allowedUbusCall(a) {
			t.Errorf("allowlist accepted %v", a)
		}
	}
	if _, err := execUbus(context.Background(), "call", "system", "reboot"); err == nil {
		t.Error("execUbus ran a non-allowlisted call")
	}
}

func TestProcStats(t *testing.T) {
	s := ReadProcStats(fixtureFS{
		"/proc/uptime":  "12345.67 999.0\n",
		"/proc/loadavg": "0.25 0.20 0.10 1/100 1234\n",
		"/proc/meminfo": "MemTotal: 1000 kB\nMemFree: 100 kB\nMemAvailable: 250 kB\n",
	})
	if s.UptimeSec == nil || *s.UptimeSec != 12345 || s.Load1 == nil || *s.Load1 != 0.25 || s.MemoryUsedPct == nil || *s.MemoryUsedPct != 75 {
		t.Errorf("stats = %+v", s)
	}
}

func TestDevelopmentIsLabelledSimulated(t *testing.T) {
	d := &Development{Now: func() time.Time { return time.Unix(0, 0) }}
	got, _ := d.Devices(context.Background())
	if got.Source != "simulated" || d.GatewayStats(context.Background()).Source != "simulated" {
		t.Fatal("development adapter must label all data as simulated")
	}
	for _, it := range got.Items {
		if !strings.HasPrefix(it.MAC, "02:") {
			t.Errorf("simulated MAC %s is not locally administered", it.MAC)
		}
	}
}

func TestOpenWrtWithoutARPIsUnavailableNotEveryoneOffline(t *testing.T) {
	o := &OpenWrt{
		FS:         fixtureFS{"/tmp/dhcp.leases": leasesFixture},
		Ubus:       func(context.Context, ...string) ([]byte, error) { return nil, errors.New("no hostapd") },
		LeasesPath: "/tmp/dhcp.leases",
	}
	if d, err := o.Devices(context.Background()); err == nil {
		t.Fatalf("want an error, got %+v", d)
	}
}

func TestLeaseWithMalformedAddressIsKeptWithoutIt(t *testing.T) {
	l, err := ReadLeases(fixtureFS{"l": "1 aa:bb:cc:00:00:01 not-an-ip phone *\n"}, "l")
	if err != nil || l["aa:bb:cc:00:00:01"].IP != "" || l["aa:bb:cc:00:00:01"].Hostname != "phone" {
		t.Fatalf("leases = %+v, %v", l, err)
	}
}

func TestChangedAddressDoesNotTurnADeviceOffline(t *testing.T) {
	const header = "IP address HW type Flags HW address Mask Device\n"
	for _, rows := range []string{
		"192.168.1.5 0x1 0x0 aa:bb:cc:00:00:01 * eth0\n192.168.1.9 0x1 0x2 aa:bb:cc:00:00:01 * eth0\n",
		"192.168.1.9 0x1 0x2 aa:bb:cc:00:00:01 * eth0\n192.168.1.5 0x1 0x0 aa:bb:cc:00:00:01 * eth0\n",
	} {
		l := &Linux{FS: fixtureFS{"/proc/net/arp": header + rows}}
		got, err := l.Devices(context.Background())
		if err != nil || len(got.Items) != 1 || !got.Items[0].Online || got.Items[0].IPv4 != "192.168.1.9" {
			t.Fatalf("devices = %+v, %v", got.Items, err)
		}
	}
}

func TestOpenWrtGuestNetworkAndUnauthorisedStations(t *testing.T) {
	arp := "IP address HW type Flags HW address Mask Device\n" +
		"192.168.3.7 0x1 0x2 aa:bb:cc:00:00:03 * br-guest\n" +
		"10.0.0.1 0x1 0x2 aa:bb:cc:00:00:09 * eth1\n" +
		"192.168.1.20 0x1 0x0 aa:bb:cc:00:00:04 * br-lan\n"
	var nudged []string
	o := &OpenWrt{
		FS: fixtureFS{"/proc/net/arp": arp, "/tmp/dhcp.leases": leasesFixture},
		Ubus: func(_ context.Context, args ...string) ([]byte, error) {
			switch args[len(args)-1] {
			case "hostapd.*":
				return []byte("hostapd.phy0-ap0\n"), nil
			case "get_clients":
				return []byte(`{"clients":{"aa:bb:cc:00:00:07":{"signal":-50,"authorized":false},"aa:bb:cc:00:00:08":{"signal":-50,"authorized":true}}}`), nil
			}
			return []byte(`{}`), nil
		},
		LANInterfaces: []string{"br-lan"},
		LeasesPath:    "/tmp/dhcp.leases",
		Nudge:         func(ips []string) { nudged = ips },
	}
	got, err := o.Devices(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	online := map[string]bool{}
	for _, d := range got.Items {
		online[d.MAC] = d.Online
	}
	if !online["aa:bb:cc:00:00:03"] {
		t.Error("a device with a lease on the guest network was reported offline")
	}
	if _, listed := online["aa:bb:cc:00:00:09"]; listed {
		t.Error("the provider's equipment was listed as a household device")
	}
	if _, listed := online["aa:bb:cc:00:00:07"]; listed {
		t.Error("a station that never logged in was listed")
	}
	if !online["aa:bb:cc:00:00:08"] {
		t.Error("an authorised station is missing")
	}
	if len(nudged) != 1 || nudged[0] != "192.168.3.7" {
		t.Errorf("nudged %v", nudged)
	}
}
