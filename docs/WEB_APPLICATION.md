# Web application

`web/` — React 18, Vite 6, TypeScript, Tailwind CSS 3, React Router 7, TanStack Query 5, React Hook Form + Zod 4.

## Routes

| Path | Screen | Guard |
| --- | --- | --- |
| `/login`, `/register` | Brand hero + glass auth card | signed-out only |
| `/` | Redirect to first household or onboarding | signed-in |
| `/onboarding` | Name your household | signed-in |
| `/h/:householdId` | Overview: health ring with reasons and formula, latency/loss/DNS/uptime, 24 h latency chart, device count, gateway status | member |
| `/h/:householdId/devices` | Device explorer: search, filters, detail panel, rename/categorise/remove (if permitted) | member |
| `/h/:householdId/devices/:deviceId` | Opens that device in the explorer (used by notifications) | member |
| `/h/:householdId/network` | Network history: availability, latency trend over 6 h – 7 days, incidents | member |
| `/h/:householdId/diagnostics` | Guided troubleshooting, run diagnostics, command history | member; running needs `diagnostics.run` |
| `/h/:householdId/gateways` | Gateways, pairing flow (one-time code + agent command + privacy notice), rename, commands, restart with confirmation, remove | member; actions by permission |
| `/h/:householdId/members` | Members, roles, invitations (link, email binding, expiry), remove, leave | `members.read`; actions by rank |
| `/h/:householdId/notifications` | Alerts list, mark read, preferences | member |
| `/h/:householdId/activity` | Audit log | `audit.read` |
| `/h/:householdId/settings` | Household rename/time zone, ownership transfer, deletion, theme | member; actions by permission |
| `/h/:householdId/account` | Profile, password, sessions, sign out everywhere, email verification, export, account deletion | signed-in |
| `/account` | The same account page for people without a household | signed-in |
| `/invite` | Invitation preview and accept (token in URL fragment) | waits for auth status |
| `/forgot-password`, `/reset-password`, `/verify-email` | Account recovery and verification | public |
| `/admin` | Platform admin console: overview, users, households, gateways, audit, jobs | platform role |

## Data
- `src/lib/api.ts` — fetch wrapper; in-memory access token; single-flight token refresh on 401 (not for sign-in, registration, password reset or email confirmation); uniform `ApiRequestError`.
- `src/lib/queries.ts` — all server state through TanStack Query; live views refetch every 15 to 60 s; if a refetch fails the page keeps its data and says it could not refresh; command lists poll every 3 s while a command is queued or delivered.
- Long lists (activity, incidents, commands, notifications, admin) load in pages with "Load older".
- Session expiry: when the server refuses a refresh the app returns to sign-in with "Your session ended". If the server cannot be reached at start, a retry screen appears instead of sign-in. Offline: a banner appears and queries pause.
- Validation schemas are imported from `@homelink/contracts`, so forms enforce the same rules as the API.

## Design system
- Tokens in `src/styles.css` (`--bg`, `--ink`, `--accent`, `--ok`, …) mapped into Tailwind (`tailwind.config.js`). Brand palette: `#081426`, `#102B50`, `#287BFA`, `#A8D5FF`, `#F4F7FC`, `#0D9B91`. Light theme uses a darker accent for contrast.
- `.glass` surface: translucent tint, 18 px backdrop blur, hairline luminous border, soft shadow; solid fallback when `backdrop-filter` is unsupported or `prefers-reduced-transparency` is set.
- Components in `src/components/ui.tsx`: `Glass`, `Button`, `Input`, `Badge`, `StatusDot`, loading/error/empty/offline states, `DevDataBanner`.
- Layout: asymmetric bento grid on the overview (health 7/12, metrics 5/12, chart 8/12, side stack 4/12), single column on phones.

## Accessibility
Skip link; visible focus rings; 44 px minimum touch targets; status never by colour alone (text labels with dots and ring); chart has an `aria-label` and a visually hidden data table of the last 30 points; form errors wired with `aria-invalid`/`aria-describedby`; `prefers-reduced-motion` disables animation; native `<dialog>` for confirmations.

## Honesty rules in the UI
- Development gateways show a persistent banner and "Simulated" badges.
- Stale telemetry shows a warning and the health score becomes "unknown".
- Device categories are shown as "(not identified)" unless set by the household.

## Security headers
`firebase.json` holds the hosting headers, including a CSP without inline scripts. `npm run build -w web` then `npm run preview -w web` serves the production build with the same policy (except HSTS) on port 4173.

## Environment
`VITE_API_BASE_URL` (empty in dev; Vite proxies `/api` to `localhost:4000`). `VITE_ENABLE_PAYMENTS=false`.

## Not yet done
Browser E2E (Playwright), automated axe accessibility audit, PWA manifest, i18n (English only).
