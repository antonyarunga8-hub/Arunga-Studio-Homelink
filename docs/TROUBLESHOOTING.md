# Troubleshooting

## Server

| Symptom | Likely cause | Fix |
|---|---|---|
| Exits at start with `Invalid environment` | Missing or unsafe variable | The message names it. See [ENVIRONMENT_VARIABLES.md](ENVIRONMENT_VARIABLES.md). |
| `/health/ready` returns 503 | MongoDB unreachable | Check `MONGODB_URI`, Atlas IP access list, cluster status. |
| Web app shows "Cannot reach Home Link" | API down, wrong `VITE_API_BASE_URL`, or CORS | Check `/health/live` and `/health/ready`; make sure the web origin is in `CORS_ORIGINS`. |
| Signed out every few minutes in the browser | Refresh cookie not stored | Cross-site deployments need HTTPS and `COOKIE_SAMESITE=none`. |
| "Too many requests" | Rate limit | Wait for the window (15 min for login). Behind more than one proxy, raise `TRUST_PROXY` so limits apply per client, not per proxy. |
| Account locked | 10 failed logins | Wait 15 minutes, or reset the password. |

## Gateway agent

| Symptom | Likely cause | Fix |
|---|---|---|
| `enroll` says code invalid or expired | Codes last 15 minutes and work once | Create a new code. |
| `refusing plain HTTP` | API URL is `http://` | Use HTTPS (plain HTTP only for localhost testing). |
| `clock_skew` errors | Router clock wrong | Enable NTP (`uci show system.ntp`). The agent buffers reports meanwhile. |
| `gateway_revoked`, agent exits | Gateway was removed in the app | `homelink-agent decommission`, then pair again if wanted. |
| `dev_gateway_disabled` | Development adapter against a production server | Use `--adapter openwrt` or `linux`. |
| No Wi-Fi details | Wired-only router or hostapd not exposed over ubus | Expected; connection shows as unknown/ethernet. |
| Gateway shows "stale" or "offline" | No heartbeat for 3 / 15 minutes | `homelink-agent status`; check internet on the router; `logread -e homelink-agent`. |

## Mobile apps

| Symptom | Fix |
|---|---|
| Android debug build can't connect | The debug build targets `http://10.0.2.2:4000/` (emulator → host). On a real phone, build with `-PhomelinkApiBaseUrl=https://…`, or with `-PhomelinkDebugHost=localhost` and run `adb reverse tcp:4000 tcp:4000`. |
| No Android alerts in background | Turn on **Background alerts** in Account; allow notifications (Android 13+). The OS may delay checks; these are not push notifications. |
| iOS (or Android after a minute away) asks to unlock when opened | That is the "Lock with Face ID, Touch ID or passcode" setting in Account. |
| "Couldn't refresh, so this may be out of date" | A refresh failed although older data is on screen. Use **Try again**. |
| "Offline — showing data saved …" banner | The app could not reach the server and is showing the last saved response. It refreshes when you reconnect. |
