# AI-assisted troubleshooting

## What exists

`AI_PROVIDER=none` is the only implemented setting. **No AI service is
contacted** and none is configured. Troubleshooting is done by a deterministic,
rule-based engine (`troubleshoot()` in `packages/contracts/src/troubleshoot.ts`,
engine id `rules-v1`), exposed at `GET /households/:h/troubleshoot`
(`network.read`) and shown on the Diagnostics screen in web, Android and iOS.

The response always includes `ai: { available: false, reason }`, and every
client shows "AI assistance: not available".

## How the rule engine works

Input is only evidence Home Link already holds for that household: gateway
status and last-seen time, the latest telemetry, open incidents, and the latest
diagnostic results. Each finding has:

* **observation** — what was measured, with values;
* **hypothesis** — a likely cause, clearly marked as such, with a confidence
  (`high`, `medium`, `low`), or none;
* **steps** — safe things a person can do (restart the router themselves,
  check cables, move closer, run diagnostics). It never suggests or performs a
  disruptive action on their behalf.

The report also lists **limitations**: what Home Link cannot see (for example
Wi-Fi coverage in a room, a single device's connection, ISP-side faults), and
whether the evidence is sufficient.

## Rules for any future AI provider

If an AI provider is ever added (needs explicit approval, account and budget):

* Send only the structured evidence above. Never send credentials, keys,
  tokens, full MAC addresses, device names that identify people, IP addresses,
  or data from other households.
* AI output explains; it does not measure. Any number it mentions must come
  from the evidence.
* AI can never queue gateway commands. Commands are created only by an
  authenticated user's explicit request (see [COMMAND_SECURITY.md](COMMAND_SECURITY.md)).
* Label AI-written text as such, and keep the rule-based report available.

## Verification

Rule outcomes: unit tests in `packages/contracts/src/phase2.test.ts`. The
endpoint: an integration test in `server/test/phase2.test.ts` and the live
end-to-end script. Access goes through the same household check as every
other route; there is no troubleshooting-specific isolation test.
