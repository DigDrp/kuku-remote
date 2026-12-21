# KuKu Remote Private Edition

This branch is the private-deployment workstream. It must never silently use KuKu Cloud,
official account services, or official relay infrastructure.

## Current build boundary

This branch defaults the core crate, shared backend and Tauri app to `private-edition`.
The feature is intentionally incompatible with `cloud`; enabling Cloud at any layer is a
compile-time error. For reproducible release builds, disable Cargo defaults and select the
role plus `private-edition` explicitly.

Desktop full client:

```bash
pnpm install --frozen-lockfile
pnpm run build:private-ui
pnpm run tauri:build:private
```

Android role builds (use the matching Android target and SDK/NDK setup):

```bash
cargo build -p kuku-remote-app --target aarch64-linux-android --no-default-features --features flavor-full,private-edition
cargo build -p kuku-remote-app --target aarch64-linux-android --no-default-features --features flavor-controller,private-edition
cargo build -p kuku-remote-app --target aarch64-linux-android --no-default-features --features flavor-agent,private-edition
```

The helper `pnpm run tauri:build:private` builds the desktop full flavor. Set
`KUKU_PRIVATE_FEATURES` only when intentionally building a different role.

### Optional Android Private Host

The app identifier in this branch is `com.digdrp.kukuremote`, intentionally separate from the upstream package. The Android host role is opt-in and is not enabled in normal desktop builds:

```bash
KUKU_ANDROID_TARGET=aarch64-linux-android \
KUKU_ANDROID_FLAVOR=flavor-agent \
KUKU_CUSTOM_MOBILE_APP_ID=com.digdrp.kukuremote \
pnpm run check:private-android-host
```

This command performs a Rust compile check for the Android host feature; it does not yet assemble or sign an APK. The feature is Android-only, requires the custom app ID to match `src-tauri/tauri.conf.json`, and rejects official package IDs. It deliberately does **not** enable the upstream unrestricted/no-auth mobile-host mode.

Before hosting is enabled, the private Android agent must have at least one local authentication factor (strong static PIN, dynamic security code, or host TOTP) **and** manual approval enabled. A configured Relay alone cannot satisfy this check. The existing mobile anti-fraud challenge remains active. iOS never receives this host unlock and remains controller / screen-sharing only.

## Network policy acceptance criteria

The private client must use LAN discovery/direct connections first, then direct P2P,
then explicitly configured self-hosted relay endpoints. A failed private route must return
a visible error. No consent dialog may offer an official relay as a fallback, and no
automatic fallback to KuKu Cloud is permitted.

## Identity and authorization

Keep the existing E2EE handshake, Ed25519 host identity pinning, controller identity,
trusted-controller vault, dynamic host code, explicit host approval, and audit log.
A device ID is a locator only; it is never proof of identity or authorization.

## Platform capability boundary

Windows, Linux, macOS, and Android are intended to retain supported controller/host roles.
Upstream iOS is a controller with screen-share capability only; do not advertise it as a
full remote-host platform unless a separate iOS implementation proves otherwise.

## Verification still required

A build with the feature guard proves only that cloud-gated Rust modules are excluded.
Before calling a release private, also audit frontend endpoints, hard-coded hostnames/IPs,
DNS/SNI targets, telemetry, updater and download mirrors, OAuth/browser handoffs, WebView
requests, native plugins, Android manifests, iOS entitlements, and CI release workflows.
Run network-capture tests with official domains blocked and verify no official traffic occurs.

## CI validation

Pushes to the `private-edition` branch run the repository CI workflow. For a focused Linux validation, use a commit subject containing `[only:linux]`; this keeps the first validation pass narrower than the full platform matrix. A green CI run is required before merging this branch.
