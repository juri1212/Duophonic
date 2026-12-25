# Duophonic

A macOS menu bar app, its launch page (`website/`) and its App Store listing (`appstore/`). How to build and run: [app](README.md#development), [website](website/README.md#development), [listing](appstore/README.md).

- Unit tests: `xcodebuild test -scheme Duophonic -destination 'platform=macOS' -derivedDataPath build -quiet -skip-testing:DuophonicTests/AudioRoutingTests`. For the routing tests, use `-only-testing:` instead and add `-parallel-testing-enabled NO`.
- Another running Duophonic may be the user's own. Never quit it without asking.
- T3 installs `website/node_modules` in new worktrees in the background. It is done when `website/node_modules/.package-lock.json` exists.
- Look at a film scene with `/?t=42&hold` on the dev server, and wait for `html.film-held`. Cuts are the `at:` values in `website/src/film/film.js`. The page's hero is at `/#top`.
- Measure speed on `npm run preview`: the dev server waits for every shader.
- `scripts/upload-app-store-listing.sh` changes the live App Store Connect record. Only run it when asked.
