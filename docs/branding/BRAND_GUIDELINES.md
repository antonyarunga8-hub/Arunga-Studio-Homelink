# HomeLink brand guidelines

<img src="../../assets/branding/homelink-logo-master.jpg" alt="HomeLink by ArungaStudio" width="480">

## Name

Write **HomeLink**: one word, capital H and L. The attribution is **by ArungaStudio**.
Use "ArungaStudio HomeLink" only where the company name must come first. Code identifiers
(`homelink-agent`, `com.arungastudio.homelink`) stay as they are.

> **Check before launch.** "HomeLink" is already a well-known name for car and garage-door
> controls owned by another company. Get advice on trademarks before using the name or this logo
> in public, in an app store or on a domain.

## The emblem

One shape with three readings:

- **H**: two uprights and a crossbar.
- **Home**: the crossbar is a roof, so the space below it is a house.
- **Link**: two halves, one from each side, meet at the ridge. The dot inside is the gateway, the node
  through which the home connects.

It is drawn on a 64 × 64 grid and fills 46 × 46 of it. The uprights are 11 wide with round ends,
the roof rises 10.5 over 12, and the node has a radius of 5 and stands on the same line as the uprights.

## Files

Sources are the SVG files in [`assets/branding/`](../../assets/branding); the PNG and JPEG files are exports.
All letters are outlines, so no font is needed.

| Use | File |
|---|---|
| Master artwork on navy | `homelink-logo-master.jpg` |
| Stacked, dark background | `homelink-logo.svg`, `.png` |
| Stacked, light background | `homelink-logo-light.svg`, `.png` |
| Horizontal, dark background | `homelink-logo-horizontal.svg`, `.png` |
| Horizontal, light background | `homelink-logo-horizontal-light.svg`, `.png` |
| One colour, dark ink | `homelink-logo-mono.svg`, `.png` |
| One colour, light ink | `homelink-logo-mono-white.svg`, `.png` |
| Emblem alone | `homelink-emblem.svg`, `.png` |
| App icon, square and without transparency | `homelink-icon.svg`, `.png` |
| Browser icon | `homelink-favicon.svg`, `.png` |

## Colours

| Colour | Hex | Use |
|---|---|---|
| Deep Navy | `#081426` | Main background; text on light |
| Midnight Blue | `#102B50` | Panels; right half of the emblem on light |
| Electric Blue | `#287BFA` | Left half of the emblem; main actions |
| Ice Blue | `#A8D5FF` | Right half of the emblem on dark; attribution |
| Cloud White | `#F4F7FC` | Wordmark and text on dark; light background |
| Teal | `#0D9B91` | The node, and "good" states. Nothing else |

Small text needs more contrast than these give in places, so the apps use slightly adjusted
blues and teals on light backgrounds (`web/src/styles.css`, `Theme.kt`).

## Typography

- **Logo**: Outfit, SemiBold for the name and Medium for the attribution (SIL Open Font License 1.1).
- **Web app**: Inter Tight. **Android and iOS**: the system font, so that text sizes and accessibility settings work.

Do not type the logo in another font; use the files.

## Space and size

- Keep a clear space of one upright and a half (a quarter of the emblem's height) on every side.
- Smallest horizontal logo: 32 px or 32 dp high on screen, 10 mm in print. Below that use the emblem.
- Smallest emblem: 16 px.

## Backgrounds

Deep Navy, Midnight Blue, Cloud White and white. On a photo or any other colour, use a one-colour version
on a calm area. Ice Blue disappears on white: use the `-light` files there.

## Do not

- Change the colours, swap the halves or use teal for anything but the node.
- Stretch, rotate, outline or add shadows, glows or gradients.
- Remove the node, or put the emblem in a shield, house or Wi-Fi shape.
- Write "Home Link", "Homelink" or "HOMELINK".

## In the apps

| Place | What | Where |
|---|---|---|
| Web navigation, sign-in, onboarding, admin | Horizontal logo, follows the theme | `web/src/components/Logo.tsx` |
| Web loading and "cannot be reached" | Emblem | same file |
| Browser and iOS home screen icon | Tile icon | `web/public/` |
| Android launcher | Adaptive icon with a one-colour version for themed icons | `ic_launcher*.xml` |
| Android splash, notifications | Emblem; one-colour emblem | `ic_launcher_foreground.xml`, `ic_notification.xml` |
| Android sign-in, onboarding, app lock | Horizontal logo, follows the theme | `logo_on_dark.xml`, `logo_on_light.xml` |
| iOS icon, launch screen | App icon; emblem on navy | `AppIcon`, `LaunchEmblem` |
| iOS sign-in, onboarding, app lock | Horizontal logo, follows the theme | `Logo` |

Android icons are vectors: every supported version (8 and later) uses adaptive icons, so separate
pictures for each screen density are not needed.

If the emblem changes, update the SVG sources first, then all the places above.
