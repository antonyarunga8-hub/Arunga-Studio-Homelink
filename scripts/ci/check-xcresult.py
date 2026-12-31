"""Fail unless the result bundle shows that tests really ran and all passed.

Usage: xcrun xcresulttool get test-results summary --path X | check-xcresult.py [label]
Prints one Markdown line for the job summary.
"""
import json
import sys


def check(summary):
    total = summary.get("totalTestCount", 0)
    passed = summary.get("passedTests", 0)
    failed = summary.get("failedTests", 0)
    skipped = summary.get("skippedTests", 0)
    line = f"{passed} passed, {failed} failed, {skipped} skipped, {total} in total"
    ok = total > 0 and passed == total and summary.get("result") == "Passed"
    return ok, line


if __name__ == "__main__":
    ok, line = check(json.load(sys.stdin))
    label = f" ({sys.argv[1]})" if len(sys.argv) > 1 else ""
    print(f"- Simulator tests{label}: {line}")
    if not ok:
        sys.exit("The result bundle does not show a full pass")
