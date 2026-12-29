"""Fail unless JUnit XML files under a folder show tests that ran and all passed.

A test task that finds no tests succeeds, which must not count as evidence.
Usage: count-junit.py <folder>
"""
import pathlib
import sys
import xml.etree.ElementTree as ET

names, bad = [], []
for path in pathlib.Path(sys.argv[1]).rglob("*.xml"):
    for case in ET.parse(path).getroot().iter("testcase"):
        name = f"{case.get('classname', '').rsplit('.', 1)[-1]}.{case.get('name')}"
        names.append(name)
        for problem in ("failure", "error", "skipped"):
            if case.find(problem) is not None:
                bad.append(f"{name}: {problem}")

for name in names:
    print(f"- {name}")
print(f"{len(names)} tests ran, {len(bad)} did not pass")
if bad or not names:
    sys.exit("::error title=Android UI tests::" + ("; ".join(bad) or "no tests ran"))
