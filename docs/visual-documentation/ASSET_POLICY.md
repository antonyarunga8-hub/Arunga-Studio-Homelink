# Asset policy

Pictures in this repository must be as trustworthy as the code.

## Screenshots

1. **Real only.** Every screenshot comes from the running application. No mock-ups, generated pictures or edited content.
2. **No invented operational data.** No made-up devices, measurements, incidents, alerts or people.
   If a screen is empty, show it empty. If it cannot be shown honestly, leave it out and say so in the
   [catalogue](SCREENSHOT_CATALOGUE.md).
3. **Test accounts say so.** Names such as "Test account" and "Test household" are allowed because they
   cannot be mistaken for real use. They exist only on a temporary server that is deleted afterwards.
4. **Simulated gateways are never shown as real.** The capture server refuses them (`ALLOW_DEV_GATEWAYS=false`).
5. **Nothing private.** No passwords, tokens, pairing or invitation codes, real email addresses,
   home addresses, or IP and MAC addresses of a household. Look at every picture at full size before committing it.
6. **Clean.** No developer tools, terminals, error overlays or cursor.

## Files

- Screenshots are JPEG, quality 85 or higher, at the full size they were captured: `assets/screenshots/<platform>/`.
- Names are lowercase with hyphens, platform first: `web-household-dashboard.jpg`.
- Logos and diagrams: the SVG is the source. PNG and JPEG files are exports of it.
- Diagrams show only what is implemented. Mark planned parts as planned.
- Add every file to [`assets/README.md`](../../assets/README.md), and remove files nothing uses.

## When to refresh

After a visible change to a screen, the navigation, the colours or the logo, and before each release.

Run the **Screenshots** workflow on GitHub (Actions → Screenshots → Run workflow), download the three results,
check them against the rules above and replace the files. Update the date and version in the catalogue.
