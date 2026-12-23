# Android application

**Status: Not implemented.**

The build environment used for v0.1.0 (Windows, 2026-12-23) has no JDK, Gradle or Android SDK, so no Android code could be compiled or tested. Writing an unbuildable project would violate the definition of done, so the app is scheduled as its own phase.

## Planned stack
Kotlin, Jetpack Compose (Material 3 themed with ArungaStudio tokens), Coroutines/Flow, Hilt, Room, WorkManager, Retrofit + Kotlin serialization, Android Keystore (refresh token), BiometricPrompt (app unlock), Splash Screen API.

## Integration contract (ready now)
- Send `X-HL-Client: native` to `/api/v1/auth/*`; the refresh token is returned in the body — store it encrypted with a Keystore-backed key, never in plain SharedPreferences.
- Access token in memory; refresh on 401 (single-flight).
- All household endpoints as in API_REFERENCE.md; the permission list in each household drives which actions render.
- The phone never talks to the router; everything comes from the gateway via the API.

## Prerequisites to start
JDK 17+, Android Studio or command-line SDK (platform 35+, build-tools), an approved application ID (placeholder `com.arungastudio.homelink`), and a signing key held outside the repository.
