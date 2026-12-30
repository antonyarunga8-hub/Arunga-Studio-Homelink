package adapters

import (
	"context"
	"errors"
	"os"
	"os/exec"
	"strings"
	"testing"
	"time"
)

// TestKernelPresence runs the OpenWrt adapter against a real Linux neighbour
// table: a bridge named br-lan with two hosts, one of which leaves silently.
// It needs root and changes network interfaces, so it only runs when asked.
// It is evidence about Linux, not about any router.
func TestKernelPresence(t *testing.T) {
	if os.Getenv("HOMELINK_KERNEL_TEST") != "1" {
		t.Skip("set HOMELINK_KERNEL_TEST=1 and run as root on a disposable Linux machine")
	}
	sh := func(script string) {
		t.Helper()
		if out, err := exec.Command("sh", "-ec", script).CombinedOutput(); err != nil {
			t.Fatalf("%s: %v\n%s", script, err, out)
		}
	}
	const macA, macB = "02:00:00:00:00:0a", "02:00:00:00:00:0b"
	t.Cleanup(func() { _ = exec.Command("sh", "-c", "ip netns del hla; ip netns del hlb; ip link del br-lan").Run() })
	sh("ip link add br-lan type bridge; ip addr add 192.168.77.1/24 dev br-lan; ip link set br-lan up")
	for _, h := range [][3]string{{"hla", "192.168.77.10", macA}, {"hlb", "192.168.77.11", macB}} {
		ns, ip, mac := h[0], h[1], h[2]
		sh("ip netns add " + ns + "; ip link add v" + ns + " type veth peer name eth0 netns " + ns +
			"; ip link set v" + ns + " master br-lan up" +
			"; ip -n " + ns + " link set eth0 address " + mac + " up; ip -n " + ns + " addr add " + ip + "/24 dev eth0")
	}
	sh("ping -c1 -W5 192.168.77.10; ping -c1 -W5 192.168.77.11")

	ad := NewOpenWrt()
	ad.LeasesPath = "/nonexistent"
	ad.Ubus = func(context.Context, ...string) ([]byte, error) { return nil, errors.New("no ubus here") }
	online := func(a *OpenWrt) (string, bool, bool) {
		t.Helper()
		d, err := a.Devices(context.Background())
		if err != nil {
			t.Fatal(err)
		}
		on := map[string]bool{}
		for _, i := range d.Items {
			on[strings.ToLower(i.MAC)] = i.Online
		}
		return time.Now().Format("15:04:05"), on[macA], on[macB]
	}
	if _, a, b := online(ad); !a || !b {
		t.Fatalf("both hosts should be online at the start: a=%v b=%v", a, b)
	}

	// Host A leaves without saying so, like a phone going out of range.
	sh("ip -n hla addr flush dev eth0")
	left := time.Now()

	// Without the nudge the table keeps calling it present: the defect.
	quiet := NewOpenWrt()
	quiet.LeasesPath, quiet.Ubus, quiet.Nudge = ad.LeasesPath, ad.Ubus, nil
	time.Sleep(75 * time.Second)
	if _, a, _ := online(quiet); !a {
		t.Log("note: this kernel dropped the entry without a nudge")
	} else {
		t.Log("without a nudge: still shown online 75 s after leaving")
	}

	// With it, reports find out. The host that stayed must stay online throughout.
	for time.Since(left) < 5*time.Minute {
		at, a, b := online(ad)
		if !b {
			t.Fatalf("%s: the host that stayed was reported offline", at)
		}
		if !a {
			t.Logf("reported offline %s after leaving", time.Since(left).Round(time.Second))
			return
		}
		time.Sleep(15 * time.Second)
	}
	t.Fatal("the host that left is still online after 5 minutes")
}
