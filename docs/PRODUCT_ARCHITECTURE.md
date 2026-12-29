# Product architecture

How the product's parts fit together from a user's point of view. For the
technical view see [SYSTEM_ARCHITECTURE.md](SYSTEM_ARCHITECTURE.md).

```mermaid
flowchart LR
  subgraph Home["A household's network"]
    R["Router / LAN host<br/>Home Link agent"]
    D["Phones, laptops, TVs…"]
    D -. DHCP / ARP / Wi-Fi state .-> R
  end
  subgraph Cloud["Home Link service"]
    API["API (Express)"]
    DB[("MongoDB")]
    API --- DB
  end
  R -- "outbound HTTPS, signed (HL1)" --> API
  W["Web app"] -- HTTPS --> API
  A["Android app"] -- HTTPS --> API
  I["iOS app"] -- HTTPS --> API
  O["Operators<br/>(platform admin)"] -- "admin console:<br/>no household data" --> API
```

## Product areas

| Area | What the user gets | Web | Android | iOS |
|---|---|:-:|:-:|:-:|
| Account | Sign up, sign in, sessions, password, export, delete | ✓ | ✓ | ✓ |
| Households | Create, switch, rename, transfer, delete | ✓ | create, switch | create, switch |
| Members | Invite, roles, remove, leave | ✓ | view, invite, role, remove | view, invite, role, remove |
| Overview | Health score with reasons, internet, DNS, latency, gateway status | ✓ | ✓ | ✓ |
| Network history | Availability, latency trend, incidents | ✓ | — | — |
| Devices | List, search, filter, rename, categorise, private | ✓ | ✓ | ✓ |
| Diagnostics | Run checks, results, troubleshooting report | ✓ | ✓ | ✓ |
| Gateways | Pair, rename, commands, restart, remove | ✓ | pair, commands, remove | pair, commands, remove |
| Notifications | List, read, preferences | ✓ | list, background check | list |
| Activity | Household audit log | ✓ | — | — |
| Admin console | Operators only | ✓ | — | — |

Mobile apps cover everyday use; full administration (history charts, audit,
notification preferences, household transfer/deletion, admin console) is on
the web. All clients use the same API and the same server-side permissions.

## Honesty rules built into the product

* Every measurement is labelled `measured`, `reported_by_router` or `simulated`.
* The health score always shows the reasons behind it.
* Stale data is marked stale; offline copies are marked as such.
* Features that need hardware or credentials say so rather than pretending.
