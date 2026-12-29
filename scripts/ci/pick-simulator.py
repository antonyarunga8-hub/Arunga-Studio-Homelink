"""Print the UDID of an iPhone simulator the selected Xcode can test on.

Usage: xcrun simctl list devices available -j | pick-simulator.py <sdk version>

Runner images also carry runtimes newer than the selected Xcode supports, so
take the newest iOS version that is not above its SDK. The device model comes
second. Fails if there is none.
"""
import json
import re
import sys

PREFERRED = "iPhone 16"


def pick(devices, sdk):
    limit = tuple(int(n) for n in sdk.split(".")[:2])
    found = []
    for runtime, entries in devices.items():
        match = re.search(r"SimRuntime\.iOS-(\d+)-(\d+)", runtime)
        if not match:
            continue
        version = (int(match[1]), int(match[2]))
        if version > limit:
            continue
        for d in entries:
            if d["name"].startswith("iPhone") and d.get("isAvailable", True):
                found.append((version, d["name"] == PREFERRED, d["name"], d["udid"]))
    return max(found) if found else None


if __name__ == "__main__":
    best = pick(json.load(sys.stdin)["devices"], sys.argv[1])
    if best is None:
        sys.exit(f"No available iPhone simulator for iOS {sys.argv[1]} or older")
    version, _, name, udid = best
    print(f"{name}, iOS {version[0]}.{version[1]}", file=sys.stderr)
    print(udid)
