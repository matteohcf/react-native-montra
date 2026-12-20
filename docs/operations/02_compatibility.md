# Compatibility

## Requirements

| | `@react-native-montra/core` | `@react-native-montra/ui` |
|---|---|---|
| React Native | ≥ 0.81, New Architecture only | same |
| `react-native-nitro-modules` | ≥ 0.37 (generated with nitrogen 0.37.2) | — |
| `react-native-reanimated` / `react-native-worklets` | — | ≥ 4 / ≥ 0.5, a pair that supports the app's React Native |
| `react-native-gesture-handler` | — | ≥ 3 (uses the hook API: `usePanGesture`) |
| iOS | ≥ 15.1 | same |
| Android | minSdk 24, compileSdk 36 (Media3 1.11) | same |

`@react-native-montra/core` works without any UI library. Apps that use only the engine do not need Reanimated, Worklets or Gesture Handler.

## Expo

Dev builds only: Expo Go has no Montra native code. Add the config plugin:

```json
{ "expo": { "plugins": [["@react-native-montra/core", { "photosPermission": "Edit videos from your library" }]] } }
```

The plugin:
- raises `android.compileSdkVersion` to 36, `android.minSdkVersion` to 24 and `ios.deploymentTarget` to 15.1 when the app sets them lower; unset values keep the Expo template's defaults, which are already at or above these.

It never lowers a value set by the app or by `expo-build-properties`. `photosPermission` sets `NSPhotoLibraryUsageDescription`, which is needed for `ph://` sources; an existing value is kept. Without the option, the plist is untouched.

[example-expo](../../example-expo) is an SDK 58 app. `yarn smoke:expo:ios` / `yarn smoke:expo:android` build it, run every engine entry point once, and screenshot the editor. `yarn smoke:published ios|android [version]` does the same on a copy of the app outside the workspace, with the packages installed from npm.

## Media formats

What phones record, as checked by `formats.harness.tsx` on both platforms: probe, thumbnails, preview, a transcode and a trim. A file Montra cannot handle is rejected by `probe` (or, for a video decoder the device lacks, by the first thumbnail or export) with `UNSUPPORTED_FORMAT`, never a hang or another error.

| Source | iOS | Android |
| --- | :---: | :---: |
| H.264 / HEVC 8-bit, AAC (any phone) | ✅ | ✅ |
| iPhone HLG 10-bit portrait, Pixel HDR10 portrait | ✅ | ✅ where the phone decodes 10-bit HEVC |
| 240 fps slow motion | ✅ | ✅ |
| PCM, mono 8 kHz AAC, 5.1 AAC, Opus | ✅ | ✅ (Opus in MP4 on Android 10-16: up to 0.3 s of extra audio at the end) |
| ALAC, AC-3 audio | ✅ | ✅ where the phone has the decoder |
| 3GP with AMR audio (old Android) | rejected | ✅ |
| MPEG-4 Part 2 | ✅ | ✅ where the phone has the decoder |
| Odd sizes (718×1278) | ✅ | ✅ |
| WebM (VP9 + Opus) | rejected | ✅ on Android 11+ |
| H.264 High 10 / 4:2:2 / 4:4:4 (lossless encodes, some screen recorders) | rejected | ✅ where the phone has the decoder |
| AV1 | ✅ where the phone has the decoder | ✅ where the phone has the decoder |
| Motion JPEG (`.mov`) | ✅ | rejected |
| H.263 3GP (old feature phones) | rejected | ✅ |
| 23.976 / 29.97 fps, 180° and 270° rotation, 96 kHz AAC, two audio tracks | ✅ | ✅ |
| Anamorphic (non-square pixels) | ✅ | ✅ (a trim re-encodes) |
| MP3 audio in MP4 | ✅ video, no audio: iOS does not read the track | ✅ |

On Android 10 and older `probe` reads duration, audio tracks and HDR metadata with Media3's extractors: the platform ones ignore MP4 edit lists (a passthrough trim would read longer than it plays) and, on Android 7, miss HDR color info and PCM, ALAC, Opus and AC-3 tracks. Android 7 still cannot open HEIC (Android 9+) and some 10-bit HEVC files.

Android checks the audio decoder in `probe`, so a clip is turned down before it is edited rather than at save.

## OS versions

The [Native workflow](../../.github/workflows/native.yml) runs the native suites on Android API 24, 29, 33, 35 and 36 and on iOS 18 and 26, in three parallel shards each (react-native-harness is patched in `.yarn/patches` to find the app on API 24-25): weekly, or on demand (`gh workflow run native.yml -f tests=preview -f apis='[35]' -f ios=false`).

The example app is cached by its native inputs: the app loads its JavaScript from Metro, so a change to TypeScript or tests reuses the build. Each platform builds once per run; the Android APK holds both emulator ABIs (x86 for API 24, x86_64 for the rest). Fixtures, `node_modules`, Pods, AVD snapshots and ccache are cached too. A failed shard reruns its failed test files up to twice, with a warning on the run, since hosted runners sometimes lose the app or the simulator under load.

Known emulator issues, each skipping one check until it is verified on a real device: the Android 15 emulator sometimes does not show a paused video under animated overlays ([#1](https://github.com/matteohcf/react-native-montra/issues/1)), and the Android 10 emulator draws no rotated image ([#2](https://github.com/matteohcf/react-native-montra/issues/2)) and returns an empty media library to the app ([#3](https://github.com/matteohcf/react-native-montra/issues/3)).

## Matrix

`yarn ci:matrix` (`node scripts/matrix.mjs [--only <id>] [--platform ios|android]`):
1. packs both packages and checks the tarball contents;
2. for each entry, creates a throwaway app in the temp directory, installs the tarballs, builds for the booted simulator and emulator, and waits for the `MONTRA_SMOKE` line;
3. deletes the app and its `MatrixApp-*` DerivedData.

- **Disk floor.** An entry peaks at about 12 GB. The runner stops before an entry would leave less than 50 GB free.
- **Entries.** They live in `ENTRIES` in [scripts/matrix.mjs](../../scripts/matrix.mjs):
  - `rn-latest`: RN 0.88 with the newest UI dependencies;
  - `rn-latest-core-only`: RN 0.88, engine only;
  - `rn-0.81`: RN 0.81 with Reanimated 4.1 and Worklets 0.8, plus the upgrades below (Gesture Handler 3, nitro-modules 0.37);
  - `expo-58`;
  - `expo-54`.

Last run:

<!-- matrix:start -->
Not run yet: the development machine was below the disk floor when the matrix landed.
<!-- matrix:end -->

## Upgrading an RN 0.81 app

An app on RN 0.81 with Gesture Handler 2 and nitro-modules < 0.37:
- **Core.** Bump `react-native-nitro-modules` to ≥ 0.37. Nitro's generated code must match the runtime, so an older runtime is not supported.
- **UI.** Also bump `react-native-gesture-handler` to 3. `@react-native-montra/ui` uses the v3 hook API and has no Gesture Handler 2 path. With Gesture Handler 2 installed anyway, the first gesture component throws an error that names this requirement.
- **Reanimated and Worklets.** Keep the pair the app already uses, as long as Reanimated is 4.x.
