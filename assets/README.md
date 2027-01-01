# Assets

Logo, diagrams and screenshots of HomeLink. Everything here was made on 1 January 2027. Before adding or changing
a file, read the [asset policy](../docs/visual-documentation/ASSET_POLICY.md).

| Folder | Contents | Kind |
|---|---|---|
| [`branding/`](branding) | Logo and icons. Use: [brand guidelines](../docs/branding/BRAND_GUIDELINES.md) | Artwork |
| [`architecture/`](architecture) | Diagrams of what is implemented | Diagrams, not screenshots |
| [`screenshots/`](screenshots) | Web, Android and iOS. Full list: [screenshot catalogue](../docs/visual-documentation/SCREENSHOT_CATALOGUE.md) | Real screenshots |

SVG files are the editable sources. Sizes are those of the PNG or JPEG.

## Logo

| Version | Files | Size |
|---|---|---|
| Master artwork, stacked on navy | [`homelink-logo-master.jpg`](branding/homelink-logo-master.jpg) | 4000 × 3000 |
| Stacked, for dark backgrounds | [`homelink-logo.png`](branding/homelink-logo.png), [`homelink-logo.svg`](branding/homelink-logo.svg) | 2400 × 1782 |
| Stacked, for light backgrounds | [`homelink-logo-light.png`](branding/homelink-logo-light.png), [`homelink-logo-light.svg`](branding/homelink-logo-light.svg) | 2400 × 1782 |
| Horizontal, for dark backgrounds | [`homelink-logo-horizontal.png`](branding/homelink-logo-horizontal.png), [`homelink-logo-horizontal.svg`](branding/homelink-logo-horizontal.svg) | 3000 × 620 |
| Horizontal, for light backgrounds | [`homelink-logo-horizontal-light.png`](branding/homelink-logo-horizontal-light.png), [`homelink-logo-horizontal-light.svg`](branding/homelink-logo-horizontal-light.svg) | 3000 × 620 |
| One colour, dark | [`homelink-logo-mono.png`](branding/homelink-logo-mono.png), [`homelink-logo-mono.svg`](branding/homelink-logo-mono.svg) | 3000 × 620 |
| One colour, light | [`homelink-logo-mono-white.png`](branding/homelink-logo-mono-white.png), [`homelink-logo-mono-white.svg`](branding/homelink-logo-mono-white.svg) | 3000 × 620 |
| Emblem alone | [`homelink-emblem.png`](branding/homelink-emblem.png), [`homelink-emblem.svg`](branding/homelink-emblem.svg) | 2048 × 2048 |
| App icon, no transparency | [`homelink-icon.png`](branding/homelink-icon.png), [`homelink-icon.svg`](branding/homelink-icon.svg) | 1024 × 1024 |
| Browser icon | [`homelink-favicon.png`](branding/homelink-favicon.png), [`homelink-favicon.svg`](branding/homelink-favicon.svg) | 512 × 512 |

The apps use their own copies in the format they need: `web/public/`, `web/src/components/Logo.tsx`,
`android/app/src/main/res/drawable/` and `ios/HomeLink/Resources/Assets.xcassets/`.

## Diagrams

| Shows | Files | Size |
|---|---|---|
| Apps, API, database, gateway and home network | [`platform-architecture.jpg`](architecture/platform-architecture.jpg), [`platform-architecture.svg`](architecture/platform-architecture.svg) | 2880 × 1600 |
| Pairing, signed reports and commands, step by step | [`gateway-communication.jpg`](architecture/gateway-communication.jpg), [`gateway-communication.svg`](architecture/gateway-communication.svg) | 2660 × 1770 |
| How the server decides what an account may do | [`household-access-control.jpg`](architecture/household-access-control.jpg), [`household-access-control.svg`](architecture/household-access-control.svg) | 2720 × 1600 |

## Screenshots

43 files, named `<platform>-<screen>.jpg`. There is no folder for the gateway, because the agent has no screens.
