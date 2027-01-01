# <img src="docs/images/AppIcon-Default-64x64@1x.png" alt="Duophonic logo" width="48" />&nbsp;&nbsp;Duophonic

Listening together matters, because sharing is caring.

> In synthesizers, Duophonic means the ability to play two notes at once.
Duophonic for Mac lets you do the same with sound — listening together.

Easily send macOS audio to two outputs at once — perfect for parties, demos, or running headphones and speakers together. Lightweight, system-aware, and built with Core Audio so everything stays in sync.

|  |  | |
|---:|:---|:---|
| <img src="docs/images/main-view.png" alt="Main UI" width="440" /> | <img src="docs/images/main-view-expanded.png" alt="Main UI" width="440" /> | <img src="docs/images/settings-view.png" alt="Settings UI" width="440" /> |

**[Website](https://duophonic.be4th.com/)** · **[Mac App Store](https://apps.apple.com/app/id6836431356)**

## Quick Download & Install

Get it free from the [Mac App Store](https://apps.apple.com/app/id6836431356), or download it from GitHub.

One-liner for lazy folks:

```bash
curl -sSLO https://github.com/juri1212/Duophonic/releases/latest/download/Duophonic.zip && \
unzip -q Duophonic.zip && \
rm -f Duophonic.zip && \
mv "Duophonic.app" /Applications/ && \
open /Applications/Duophonic.app
```
> Note: Unless the release is notarized, macOS blocks the first launch. See [Troubleshooting](#troubleshooting).

Requires macOS 26.1 or later.

## Features

- Simple UI to create a system-wide aggregate output that plays to two devices at once.
- Choose a primary and secondary output device from the detected hardware list.
- Per-device volume sliders (for devices that support software volume control).
- Volume keys that change both outputs together and keep their proportion, which macOS can't do for a multi-output device. Optional, because it needs the Input Monitoring permission.
- Drift compensation on the secondary device keeps both outputs in sync during long sessions.
- Switch either output while playing — the multi-output device is updated in place, so playback keeps running. Picking the other slot's device swaps them.
- Follows your hardware: devices that connect or disconnect show up immediately, and a reconnected device rejoins playback automatically.
- Remembers your two outputs between launches and preselects the current output plus a pair of headphones the first time.
- Safe lifecycle handling: the app restores the previous outputs (for audio and for alerts) and removes the multi-output device when disabled, on quit, or when you pick another output in Control Center. If the app was killed, it cleans up on the next launch.
- Ideal for **listening with two pairs of AirPods** (or any two Bluetooth headsets). Create an aggregate output, set each AirPod pair as one of the outputs, and enjoy synced playback between both sets.



## Usage

- Open the app. It lists all detected output-capable audio devices (internal speakers, headphones, external DACs, Bluetooth devices, etc.).
- Click either output to choose its device from the list (the first output is the clock source).
- Use the sliders to set per-device volumes (sliders are disabled if the device does not expose a software volume control).
- Turn on the `Audio Sharing` switch at the top to play on both outputs.
- To use the volume keys while sharing, turn on `Volume Keys Change Both` and allow Duophonic under `System Settings` → `Privacy & Security` → `Input Monitoring`. macOS may ask to reopen the app.
- To stop sharing, turn the switch off, quit the app, or select another output in Control Center — the previous output will be restored.

## Notes & Limitations

- The aggregate device is created as a temporary, app-managed device and is removed when disabled. If the app is terminated unexpectedly the aggregate remains until Duophonic is opened again, which either resumes or removes it. You can also remove it in the Audio MIDI Setup app.
- macOS can't change the volume of a multi-output device, so the Control Center slider doesn't work while it's enabled, and the volume keys only do with `Volume Keys Change Both` turned on. macOS may still show its own "no volume" indicator for a key press, because a sandboxed app can only watch the keys, not intercept them.
- Some devices (notably certain Bluetooth or USB audio interfaces) may not expose software volume controls; in that case the slider will be disabled and you'll need to adjust hardware volume on the device itself.
- When a Bluetooth headset's microphone is in use (e.g. during a call), macOS switches it to a lower-quality mode for both playback and recording.

## How It Works

The app uses Core Audio APIs to create a stacked aggregate device that contains the two selected output devices, so both play the same channels. The primary device is the clock source (no drift compensation) while the secondary device is resampled with drift compensation so both outputs stay in sync.

With `Volume Keys Change Both` turned on, a listen-only event tap watches for media keys while sharing. It never receives typed text. Each press moves the louder output by one step and the other one in proportion, so both reach silence together and keep their relation at either end. Changing one output on its own, with its slider or on the headphones, sets a new proportion.

When enabled the app sets the new aggregate as both the default output and the default system output (alerts), after remembering the previous ones. Changing an output while enabled replaces the aggregate's sub-devices in place. When you disable the feature (or quit the app) it restores the previous outputs and removes the aggregate device it created.

## Step by step Installation

- Download the latest release and unzip it with a single command:

```bash
curl -sSLO https://github.com/juri1212/Duophonic/releases/latest/download/Duophonic.zip
unzip Duophonic.zip
rm -f Duophonic.zip
```

- Move the app to `/Applications` and open it:

```bash
mv "Duophonic.app" /Applications/
open /Applications/Duophonic.app
```

## Troubleshooting

- If macOS says the app can't be opened or verified, open `System Settings` → `Privacy & Security`, scroll to the message about Duophonic and click `Open Anyway`. Alternatively, remove the quarantine flag once: `xattr -dr com.apple.quarantine /Applications/Duophonic.app`.
- If "Open at Login" stays pending, allow Duophonic in `System Settings` → `General` → `Login Items`.
- If the downloaded file is different than the example above, replace the file name in the `curl` command with the correct file name shown on the release page.
- Each release ships a `Duophonic.zip.sha256` file to check the download isn't corrupted with `shasum -a 256 -c Duophonic.zip.sha256`.
- To check the download was built from this repository by its release workflow, verify its build provenance with the [GitHub CLI](https://cli.github.com) before unzipping: `gh attestation verify Duophonic.zip -R juri1212/Duophonic`. Do this especially before removing the quarantine flag, as that skips the macOS malware check for unnotarized apps.

## Privacy

Duophonic collects no data and makes no network connections. See the [privacy policy](PRIVACY.md).

## Uninstall

To remove the app and its preferences:

```bash
rm -rf /Applications/Duophonic.app
rm -rf ~/Library/Containers/com.juri1212.Duophonic
```

## Development

Run these after cloning to enable repository hooks and install the formatter:

```bash
git config core.hooksPath .githooks
brew install swift-format
```

Run the unit tests with `⌘U` in Xcode or:

```bash
xcodebuild test -scheme Duophonic -destination 'platform=macOS'
```

### Running from the command line

Build and launch the app without opening Xcode. This works from any checkout, including a git worktree, because the build output goes into the checkout's own (git-ignored) `build/` folder:

```bash
xcodebuild -project Duophonic.xcodeproj -scheme Duophonic -configuration Debug \
  -destination 'platform=macOS' -derivedDataPath build build
open build/Build/Products/Debug/Duophonic.app
```

Quit any other running copy of Duophonic first (e.g. the one in `/Applications`), because only one can run at a time and the new one quits itself. To see the app's console output, including that it quit for this reason, run the binary directly instead of using `open`:

```bash
build/Build/Products/Debug/Duophonic.app/Contents/MacOS/Duophonic
```

Core Audio access is behind the `AudioHardware` protocol. `CoreAudioHardware` talks to the system, while the tests and SwiftUI previews use `InMemoryAudioHardware`.

macOS ties the Input Monitoring permission for the volume keys to the app's signature. Debug builds are signed ad hoc, so after a rebuild you may have to remove Duophonic from the list in System Settings and allow it again.

### Testing routing without a second device

[BlackHole](https://github.com/ExistentialAudio/BlackHole) provides virtual outputs that loop their audio back to an input, so you can stand in for real speakers and check what reaches them:

```bash
brew install sox blackhole-2ch blackhole-16ch
```

- `AudioRoutingTests` plays a test tone into a private aggregate of both BlackHole devices and asserts it arrives at each. It also checks that the tone keeps playing while the aggregate is changed in place. The suite is skipped when BlackHole isn't installed. The first run asks for microphone access (Debug builds only), which macOS requires before it records anything other than silence. The tests turn both BlackHole devices up to full volume while they measure and restore your volumes afterwards. CI runs the suite in its own job, which installs BlackHole on the runner.
- `scripts/verify-routing.sh` checks the running app: pick both BlackHole devices in Duophonic, enable it, then run the script. Your terminal needs microphone access.

### App Store listing

The App Store screenshots, description and review notes live in [`appstore/`](appstore/README.md), together with the script that renders the screenshots from SwiftUI previews.

### Releasing

Push a tag like `v1.2.0` to build the app and publish a GitHub release; the tag sets the version. To ship a signed and notarized app that opens without Gatekeeper warnings, add these repository secrets:

| Secret | Value |
|---|---|
| `MACOS_CERTIFICATE_P12` | Base64 of the exported *Developer ID Application* certificate (`base64 -i cert.p12`) |
| `MACOS_CERTIFICATE_PASSWORD` | Password of that `.p12` |
| `APPLE_TEAM_ID` | Your Apple Developer team ID |
| `NOTARY_APPLE_ID` | Apple ID used for notarization |
| `NOTARY_PASSWORD` | An app-specific password for that Apple ID |

Without them, releases are signed ad hoc.

#### App Store

The same tag can also upload the app to App Store Connect, where it shows up in TestFlight. Submitting it for review is up to you in App Store Connect. To set it up:

1. In the [developer portal](https://developer.apple.com/account/resources), create an *Apple Distribution* and a *Mac Installer Distribution* certificate. Then create a *Mac App Store Connect* provisioning profile for `com.juri1212.Duophonic` that uses the distribution certificate.
2. Install both certificates, select them in Keychain Access, and export them together as one `.p12`.
3. In [App Store Connect](https://appstoreconnect.apple.com/apps), create a new macOS app with the bundle ID `com.juri1212.Duophonic`. Uploads fail until this app record exists.
4. In App Store Connect under *Users and Access → Integrations*, create a team API key with the *App Manager* role.
5. Add these repository secrets (in addition to `APPLE_TEAM_ID`) and set the repository variable `APP_STORE_UPLOAD` to `true`:

| Secret | Value |
|---|---|
| `MAS_CERTIFICATES_P12` | Base64 of the `.p12` with both certificates (`base64 -i certs.p12`) |
| `MAS_CERTIFICATES_PASSWORD` | Password of that `.p12` |
| `MAS_PROVISIONING_PROFILE` | Base64 of the provisioning profile (`base64 -i Duophonic.provisionprofile`) |
| `APP_STORE_CONNECT_API_KEY` | Contents of the downloaded `AuthKey_<id>.p8` |
| `APP_STORE_CONNECT_KEY_ID` | The key's ID |
| `APP_STORE_CONNECT_ISSUER_ID` | The issuer ID shown above the keys |

The provisioning profile expires after a year; renew it and update the secret.
