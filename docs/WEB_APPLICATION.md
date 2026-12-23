# Web application

`web/` — React 18, Vite 6, TypeScript, Tailwind CSS 3, React Router 7, TanStack Query 5, React Hook Form + Zod 4.

## Routes

| Path | Screen | Guard |
| --- | --- | --- |
| `/login`, `/register` | Brand hero + glass auth card | signed-out only |
| `/` | Redirect to first household or onboarding | signed-in |
| `/onboarding` | Name your household | signed-in |
| `/h/:householdId` | Overview: health ring with reasons and formula, latency/loss/DNS/uptime, 24 h latency chart, device count, gateway status | member |
| `/h/:householdId/devices` | Device explorer: search, filters, detail panel, rename/categorise (if permitted) | member |
| `/h/:householdId/gateways` | Gateways, pairing flow (one-time code + agent command), revoke with confirmation dialog | member; pair/remove owner only |
| `/h/:householdId/activity` | Audit log | owner/admin |
| `/h/:householdId/settings` | Account, theme, sign out, sign out everywhere, privacy note | member |

## Data
- `src/lib/api.ts` — fetch wrapper; in-memory access token; single-flight silent refresh on 401; uniform `ApiRequestError`.
- `src/lib/queries.ts` — all server state through TanStack Query; live views refetch every 30 s.
- Validation schemas are imported from `@homelink/contracts`, so forms enforce the same rules as the API.

## Design system
- Tokens in `src/styles.css` (`--bg`, `--ink`, `--accent`, `--ok`, …) mapped into Tailwind (`tailwind.config.js`). Brand palette: `#081426`, `#102B50`, `#287BFA`, `#A8D5FF`, `#F4F7FC`, `#0D9B91`. Light theme uses a darker accent for contrast.
- `.glass` surface: translucent tint, 18 px backdrop blur, hairline luminous border, soft shadow; solid fallback when `backdrop-filter` is unsupported or `prefers-reduced-transparency` is set.
- Components in `src/components/ui.tsx`: `Glass`, `Button`, `Input`, `Badge`, `StatusDot`, loading/error/empty/offline states, `DevDataBanner`.
- Layout: asymmetric bento grid on the overview (health 7/12, metrics 5/12, chart 8/12, side stack 4/12), single column on phones.

## Accessibility
Skip link; visible focus rings; 44 px minimum touch targets; status never by colour alone (text labels with dots and ring); chart has an `aria-label` and a visually hidden data table; form errors wired with `aria-invalid`/`aria-describedby`; `prefers-reduced-motion` disables animation; native `<dialog>` for confirmations.

## Honesty rules in the UI
- Development gateways show a persistent banner and "Simulated" badges.
- Stale telemetry shows a warning and the health score becomes "unknown".
- Device categories are shown as "(not identified)" unless set by the household.

## Environment
`VITE_API_BASE_URL` (empty in dev; Vite proxies `/api` to `localhost:4000`). `VITE_ENABLE_PAYMENTS=false`.

## Not yet done
Browser E2E (Playwright), axe accessibility audit, PWA manifest, members/invitations, notifications, admin screens, i18n.
