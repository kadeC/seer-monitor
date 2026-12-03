# Seer Monitor — Rainmeter-Inspired Desktop Telemetry & Cooling Suite

A lightweight cross-platform desktop hardware monitoring and cooling control suite built with **Tauri v2 (Rust)** and **React + TypeScript**. Combines the ultra-clean frosted-glass desktop aesthetics of Rainmeter skins (Mond / JaxCore) with Corsair iCUE-style real-time telemetry, interactive PWM fan curves, native system tray integration, launch-at-login support, and signed auto-updates.

## Platform Support & Native Installers

| Platform | Installer Formats | Branding & Packaging |
| :--- | :--- | :--- |
| **Windows** | `.exe` (NSIS Setup Wizard) & `.msi` (WiX) | Custom obsidian/glacier NSIS sidebar & header artwork, MIT license agreement, per-user/per-machine choice (`installMode: both`), automatic WebView2 bootstrapper |
| **macOS** | `.dmg` (Apple Silicon `aarch64` & Intel `x86_64`) | Custom 660×400 dark drag-to-Applications DMG backdrop, `icon.icns`, macOS 11.0+ |
| **Linux** | `.deb`, `.rpm`, `.AppImage`, Arch `.tar.gz` | Freedesktop desktop entry (`Utility`), icons, MIT license metadata |

## Desktop Features

- **System Tray & Close-to-Tray**: Closing the main window minimizes silently to the OS tray (configurable in **HUD Studio → System Integration & Updates**). Left-click toggles the window; right-click provides quick *Cooling Profile* switching (*Zero RPM / Quiet / Balanced / Extreme*), *Check for Updates*, and *Quit*.
- **Launch at Login**: Uses `tauri-plugin-autostart` with `--minimized` so Seer Monitor starts quietly in your tray on Windows, macOS, and Linux.
- **Built-in Signed Auto-Updater**: Uses `tauri-plugin-updater` + `tauri-plugin-process` to download, verify, install, and relaunch signed releases from GitHub Releases (`latest.json`).

## Automated Release Pipeline, Signing & Notarization

The GitHub Actions workflow at `.github/workflows/release.yml` automatically builds native installers for Windows, macOS (Apple Silicon & Intel), and Linux whenever you push a `v*` tag (e.g., `git tag v0.1.0 && git push --tags`) or run the workflow manually.

### Optional Secrets for Public Distribution
All signing/notarization steps activate automatically when their GitHub Repository Secrets are present (unsigned builds continue to work out of the box if omitted):

1. **Signed Auto-Updates (`latest.json` + `.sig`)**:
   - Run `npx tauri signer generate -w ~/.tauri/seer-monitor.key` locally.
   - Replace `plugins.updater.pubkey` and `OWNER` in `src-tauri/tauri.conf.json` with your generated public key and GitHub username.
   - Add `TAURI_SIGNING_PRIVATE_KEY` (contents of the `.key` file) and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` to GitHub Secrets.
2. **macOS Code-Signing & Apple Notarization**:
   - Add `APPLE_CERTIFICATE` (base64 `.p12`), `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD` (app-specific password), and `APPLE_TEAM_ID`.
3. **Windows Authenticode Signing**:
   - Add `WINDOWS_CERTIFICATE` (base64 `.pfx`) and `WINDOWS_CERTIFICATE_PASSWORD`.

## Building Locally

```bash
npm install
npm run tauri:dev      # Run native desktop app in development
npm run tauri:build    # Build native installers for your current OS
```

Output installers are written to `src-tauri/target/release/bundle/`.
