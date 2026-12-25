# TAAL LAB Mail applications

TAAL LAB Mail desktop and mobile clients use the existing React mail application and connect to the hosted service at:

- https://mail.taallab.in

## Desktop builds

The Tauri 2 shell is configured for:

- Windows: MSI and NSIS installers
- macOS: DMG
- Linux: AppImage, DEB and RPM

Create and push a version tag to build and publish the desktop release:

```bash
git tag app-v1.0.0
git push origin app-v1.0.0
```

GitHub Actions builds each desktop platform and publishes the installers in the repository's Releases tab.

## Android

The Android workflow creates an APK. For public distribution, configure Android release signing secrets before publishing it as a production-ready installable package.

## iOS

iOS requires a macOS/Xcode build environment and Apple signing credentials (Apple Developer account, certificate and provisioning profile). Configure those before distributing an IPA through TestFlight or the App Store.

## Important architecture note

The first client release is a native application shell around the hosted mail client. Authentication, mailbox data, provider connections and mail delivery remain on the TAAL LAB Mail service. This avoids creating a second mail backend and keeps desktop/mobile sessions aligned with the web app.
