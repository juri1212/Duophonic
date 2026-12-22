# Mac App Store listing

Duophonic has been [in the Mac App Store](https://apps.apple.com/app/id6836431356) since 22 December 2026. This folder has everything its product page needs. The folder follows the layout of [fastlane `deliver`](https://docs.fastlane.tools/actions/deliver/), which uploads it to App Store Connect (see [Uploading](#uploading)).

```
appstore/
├── metadata/            name, subtitle, description, keywords… per language (en-US, de-DE)
│   └── review_information/   contact and notes for App Review
└── screenshots/en-US/   2560 × 1600 screenshots, in order
```

## Screenshots

| | |
|---|---|
| ![](screenshots/en-US/1-two-listeners.png) | ![](screenshots/en-US/2-any-two-outputs.png) |
| ![](screenshots/en-US/3-in-sync.png) | ![](screenshots/en-US/4-volume.png) |
| ![](screenshots/en-US/5-thoughtful.png) | |

They aren't mockups: each one is a SwiftUI preview in [`Duophonic/Marketing/AppStoreScreenshots.swift`](../Duophonic/Marketing/AppStoreScreenshots.swift) that puts the real menu bar window on a staged desktop, so its Liquid Glass picks up the wallpaper as it does on a real Mac. After changing the UI, regenerate them with Xcode open:

```bash
swift scripts/export-app-store-screenshots.swift      # all of them
swift scripts/export-app-store-screenshots.swift 2 3  # just some
```

Xcode only renders previews at full resolution up to about 1500 × 975 pixels, so the script renders each screenshot as 16 overlapping tiles and blends them together. It takes about a minute per screenshot. The first run asks you to allow the connection in Xcode.

Each screenshot has its own wallpaper and composition, so the gallery doesn't read as one picture five times: the app's icon and name on the first, a row of device glyphs on the second, two waveforms playing together on the third, a close-up of the sliders on the fourth, and the feature cards on the last.

The App Store shows the first three screenshots in search results, so the most important message comes first. They're 16:10 at 2560 × 1600, one of the four sizes the Mac App Store accepts, without an alpha channel. The German listing uses the English screenshots, because the app isn't localized yet.

## Listing

| Field | en-US | Limit |
|---|---|---|
| Name | Duophonic: Share Audio | 30 |
| Subtitle | Two headphones at once | 30 |
| Promotional text | Movie night on a train? … | 170 |
| Keywords | multi-output, dual, output, bluetooth, … | 100 bytes |
| Primary / secondary category | Utilities / Music | |
| Marketing URL | https://duophonic.be4th.com/ | |
| Support URL | GitHub issues | |

- **Name and subtitle carry the most search weight.** "Share Audio" and "two headphones at once" ("zwei Kopfhörer gleichzeitig") are what people type when they look for this. The keywords don't repeat any of their words, because the App Store already indexes the name and subtitle.
- **No Apple trademarks in the name, subtitle or keywords, not even "Mac".** App Review rejects "AirPods" there (guidelines 2.3.7 and 5.2.5), and it rejected 1.0 for the subtitle "Two headphones, one Mac". Saying it works with AirPods, or plays your Mac's sound, in the description and promotional text is fine.
- **Promotional text** can be changed at any time without a new app version. Use it for seasonal hooks, such as travel or holidays.
- **The marketing URL is the [website](../website/README.md)**, which the product page links to. A change to it only reaches the App Store with a new app version.
- **The description makes no claims beyond the README.** It deliberately doesn't promise AirPlay, whose latency hasn't been tested with a multi-output device. It lists the limitations up front, which helps prevent one-star reviews.

## App Store Connect questionnaire

- **App Privacy:** Data Not Collected. The app has no network access, which the sandbox enforces, since it has no network entitlement. This matches [`Duophonic/PrivacyInfo.xcprivacy`](../Duophonic/PrivacyInfo.xcprivacy), which declares the app's only required-reason API, UserDefaults (reason CA92.1).
- **Privacy policy URL:** [`PRIVACY.md`](../PRIVACY.md) on GitHub, which is required even when no data is collected.
- **Age rating:** answer "None" everywhere → 4+.
- **Export compliance:** answered by `ITSAppUsesNonExemptEncryption = NO` in Info.plist, so uploads don't ask.
- **Content rights:** no third-party content.
- **Pricing:** your call.

## Uploading

The [Update App Store Listing](../.github/workflows/app-store-listing.yml) workflow uploads everything in this folder with [`scripts/upload-app-store-listing.sh`](../scripts/upload-app-store-listing.sh): the text of every language, the categories, the copyright, the App Review information and the screenshots. It never uploads a build and never submits for review. Changes to this folder on main aren't uploaded on their own; they go out with the next release. It runs:

- **on a release tag**, after the build upload. It creates the version for the tag, such as 1.0.1, if it doesn't exist yet, and fills it.
- **by hand**, under Actions → Update App Store Listing → Run workflow, optionally for a given version.

Screenshots are synced by checksum. Unchanged ones stay, changed ones are replaced, and ones deleted here are deleted in App Store Connect too. So this folder is the source of truth: edits made in App Store Connect are overwritten by the next upload.

It uses the same opt-in (`APP_STORE_UPLOAD` variable) and the same API key secrets as the build upload. The key needs the App Manager role. To upload from your Mac instead:

```bash
bundle install
APP_STORE_CONNECT_API_KEY="$(cat AuthKey_XXXX.p8)" APP_STORE_CONNECT_KEY_ID=XXXX \
  APP_STORE_CONNECT_ISSUER_ID=… bundle exec scripts/upload-app-store-listing.sh [version]
```

Every version after 1.0 also needs a "What's New" text. Before tagging a release, write it to `metadata/en-US/release_notes.txt` and `metadata/de-DE/release_notes.txt`, or enter it in App Store Connect.

While no version is editable in App Store Connect, which is the case once a version is released, running the workflow without a version fails. Edit the promotional text in App Store Connect then, and here too, so that the next upload doesn't undo it.

App privacy, age rating, pricing and availability aren't part of the upload. They're set once in App Store Connect and carry over to later versions.

## Before submitting

Step 1 is done, and a release tag takes care of step 2. These steps need the paid Apple Developer Program membership:

1. Register the bundle ID `com.juri1212.Duophonic` and create the app record in App Store Connect (platform macOS, primary language English (U.S.)).
2. Archive with Product → Archive and upload. The GitHub release workflow builds Developer ID builds for direct download. Those can't go to the App Store, which needs Apple Distribution signing.
3. Test the TestFlight build on a clean Mac account: the App Store build is signed differently, so check that sharing turns on, Open at Login works, and quitting restores the output.
4. The listing uploads by itself (see [Uploading](#uploading)). Answer the questionnaire above in App Store Connect, select the build on the version page, and submit for review.
5. App Review gets [`review_information/notes.txt`](metadata/review_information/notes.txt). It explains that Duophonic only lives in the menu bar, which reviewers otherwise sometimes report as "the app doesn't launch". The contact phone number App Store Connect asks for isn't in the repo, which is public: enter it in App Store Connect once. The upload leaves it alone.

Only ship sandboxed builds: the Mac App Store requires the App Sandbox. The Conversation Awareness branch (`t3code/airpods-conversation-awareness-toggle`) removes it, so it can't be part of an App Store version.
