# Development

## Toolchain

- macOS with Xcode 26.x (iOS simulator runtimes as needed).
- JDK 17, Android SDK (platform 36+, NDK 27.1.12297006), at least one emulator image.
- Node ≥ 22.11. Yarn is pinned in the repo (`.yarn/releases`, Yarn 4); the global `yarn` 1.x just forwards to it.
- Ruby + Bundler (CocoaPods runs through `bundle exec`).
- `ffmpeg`/`ffprobe` — dev only, to generate fixtures. Never a library dependency.

If your global `~/.npmrc` references environment variables that are not set (e.g. private registry tokens), `npx` and Yarn 1 fail with `Failed to replace env in config`. Export a placeholder for that variable in the command.

## First setup

```sh
yarn install
yarn nitrogen                 # regenerate Nitro bindings (run after every *.nitro.ts change)
cd example && yarn pods       # bundle install + pod install
```

## Run the example

```sh
cd example && yarn start      # Metro
yarn ios                      # or: yarn android
```

Command-line builds, same as CI uses:

```sh
# iOS (simulator, debug)
cd example/ios && xcodebuild -workspace MontraExample.xcworkspace -scheme MontraExample \
  -configuration Debug -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' \
  -derivedDataPath build CODE_SIGNING_ALLOWED=NO build
# Android (debug, arm64 only to save time)
cd example/android && ./gradlew assembleDebug -PreactNativeArchitectures=arm64-v8a
```

## Checks

```sh
yarn lint        # eslint + prettier
yarn typecheck   # every workspace
yarn test        # Jest, pure TS logic
yarn ci          # everything above + fixtures + native tests; must be green before handing work back
```

`yarn ci` (`scripts/ci.sh`) stops at the first failing stage and prints per-stage timings. Native stages use the newest iPhone simulator on the newest iOS runtime and the first AVD, booting them if needed; set `DEVICE_MODEL`, `IOS_VERSION`, `AVD_NAME` to pick others. What each test layer is for: [05_testing.md](../internals/05_testing.md).

## Native tests

The engine is tested inside the example app with [React Native Harness](https://github.com/callstackincubator/react-native-harness): Jest-style files in `example/__tests__/*.harness.ts` run on a real simulator/emulator against the real native code.

```sh
yarn test:native:ios        # iPhone 17 Pro / iOS 26.2 by default, booted if needed
yarn test:native:android    # Medium_Phone by default, started headless if no emulator is running
SKIP_BUILD=1 yarn test:native:ios   # reuse the last build when only JS/tests changed
```

`scripts/native-test.sh` does, in order: generate fixtures, serve `fixtures/generated` on port 8099 with `scripts/fixture-server.mjs` (byte ranges on; also `GET /screenshot`, a cropped device screenshot that view tests sample with `support/screen.ts`), build the debug app, install it, prepare permissions and seed the photo library / MediaStore with `h264_rot90_6s.mp4`, run the harness. Tests download fixtures once into the app's documents directory (`example/__tests__/support/fixtures.ts`); the simulator reaches the host at `localhost`, the emulator at `10.0.2.2`.

Gotchas:

- Harness reuses an already installed app. The script always installs the fresh build first; if you run the harness by hand, reinstall after native changes.
- A native change needs a rebuild (no `SKIP_BUILD`). After `yarn nitrogen` also run `cd example/ios && bundle exec pod install`.
- Build logs land in `.superpowers/native-build-<platform>.log`; the script prints the tail on failure.

## Disk budget

Keep at least ~50 GB free. Native builds are large: `example/ios/build`, `example/android/app/build`, `~/Library/Developer/Xcode/DerivedData`, `~/.gradle/caches` can all be deleted safely and regenerate on the next build. Install extra simulator runtimes or emulator images only when a test matrix needs them.
