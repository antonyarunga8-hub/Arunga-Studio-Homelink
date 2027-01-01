"""Captures the real Android app on a running emulator, driven through adb.

Usage: android.py <adb> <email> <password> <output dir> <homelink-agent> <agent state dir>
Needs the debug app installed and the lab server on the host (10.0.2.2:4000).
"""
import pathlib
import re
import subprocess
import sys
import time
import xml.etree.ElementTree as ET

adb, email, password, out, agent, state = sys.argv[1:7]
out = pathlib.Path(out)
out.mkdir(parents=True, exist_ok=True)


def sh(*args):
    return subprocess.run([adb, "shell", *args], capture_output=True, text=True, timeout=60).stdout


def nodes():
    sh("uiautomator", "dump", "/sdcard/ui.xml")
    xml = sh("cat", "/sdcard/ui.xml")
    return list(ET.fromstring(xml[xml.index("<?xml"):]).iter("node")) if "<?xml" in xml else []


def find(match, timeout=40):
    """A node whose text or description is `match`, or whose class is `match` when it starts with 'class:'."""
    end = time.time() + timeout
    while time.time() < end:
        hits = [n for n in nodes() if (n.get("class") == match[6:] if match.startswith("class:") else match in (n.get("text"), n.get("content-desc")))]
        if hits:
            return hits
        time.sleep(1)
    capture("FAILED")
    sys.exit(f"not on screen: {match}")


def tap(node):
    x1, y1, x2, y2 = map(int, re.findall(r"\d+", node.get("bounds")))
    sh("input", "tap", str((x1 + x2) // 2), str((y1 + y2) // 2))
    time.sleep(1)


def capture(name):
    time.sleep(2)
    png = subprocess.run([adb, "exec-out", "screencap", "-p"], capture_output=True, timeout=60).stdout
    (out / f"{name}.png").write_bytes(png)
    print("captured", name, len(png))


def demo(*args):
    sh("am", "broadcast", "-a", "com.android.systemui.demo", "-e", "command", *args)


# A tidy status bar: Android's own demo mode, which only affects the system clock and icons.
sh("settings", "put", "global", "sysui_demo_allowed", "1")
demo("enter")
demo("clock", "-e", "hhmm", "0900")
demo("notifications", "-e", "visible", "false")
demo("battery", "-e", "level", "100", "-e", "plugged", "false")
demo("network", "-e", "wifi", "show", "-e", "level", "4", "-e", "mobile", "hide")
sh("cmd", "uimode", "night", "yes")
sh("settings", "put", "secure", "show_ime_with_hard_keyboard", "0")

sh("am", "start", "-n", "com.arungastudio.homelink.debug/com.arungastudio.homelink.MainActivity")
find("Sign in")
capture("android-authentication")
fields = find("class:android.widget.EditText")
tap(fields[0])
sh("input", "text", email)
tap(find("class:android.widget.EditText")[1])
sh("input", "text", password)
sh("input", "keyevent", "111")  # hides the keyboard
tap(find("Sign in")[-1])

find("Set up your household")
capture("android-onboarding")
tap(find("class:android.widget.EditText")[0])
sh("input", "text", "Test%shousehold")
sh("input", "keyevent", "111")
tap(find("Create household")[-1])

find("Overview")
time.sleep(4)
capture("android-home-empty")
tap(find("Devices")[-1])
time.sleep(3)
capture("android-devices-empty")  # only the empty list: the filled one shows network addresses

# The real agent measures this computer's own connection for a few minutes
subprocess.run(["node", "scripts/screenshots/pair-agent.mjs", agent, state, email, password], check=True)
time.sleep(300)
tap(find("Overview")[-1])
time.sleep(20)
capture("android-home")
for tab, name in (("Diagnostics", "android-diagnostics"), ("Alerts", "android-alerts"), ("More", "android-more")):
    tap(find(tab)[-1])
    time.sleep(3)
    capture(name)
for row, name in (("Gateways", "android-gateway-management"), ("Members & access", "android-household-members"), ("Account & security", "android-account-security")):
    tap(find(row)[0])
    time.sleep(3)
    capture(name)
    tap(find("Back")[0])

sh("cmd", "uimode", "night", "no")
time.sleep(3)
tap(find("Overview")[-1])
time.sleep(2)
capture("android-home-light")
sh("input", "keyevent", "3")
time.sleep(2)
sh("input", "swipe", "540", "1900", "540", "500", "300")
time.sleep(3)
capture("android-launcher-icon")
