# iOS application

**Status: Not implemented.**

An iOS build requires macOS with Xcode (or a macOS CI runner). The v0.1.0 environment is Windows, so no Swift code could be compiled or tested.

## Planned stack
Swift, SwiftUI (primary), UIKit interop only where needed, Swift Concurrency, URLSession, Keychain (refresh token, `kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly`), LocalAuthentication (app unlock), UserNotifications/APNs, SwiftData for cache.

## Integration contract (ready now)
Same as Android: `X-HL-Client: native`, refresh token in body, access token in memory, household-scoped endpoints, permission list drives UI. iOS will not attempt Wi-Fi scanning or LAN client enumeration — the gateway supplies that data.

## Prerequisites to start
A Mac with current Xcode, an Apple Developer account (external account — requires approval), an approved bundle ID (placeholder `com.arungastudio.homelink`), and a macOS CI runner for automated builds.
