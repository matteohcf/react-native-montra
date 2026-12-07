<div align="center">

# Montra

**The video and photo editor your React Native app is missing.**
Trim, crop, rotate, straighten, speed, filters, compress and export, with a complete editor UI on top. Runs on the phone's own encoders (AVFoundation on iOS, Media3 on Android), with no FFmpeg.

[![CI](https://github.com/matteohcf/react-native-montra/actions/workflows/ci.yml/badge.svg)](https://github.com/matteohcf/react-native-montra/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/@react-native-montra/core.svg?label=%40react-native-montra%2Fcore)](https://www.npmjs.com/package/@react-native-montra/core)
[![npm](https://img.shields.io/npm/v/@react-native-montra/ui.svg?label=%40react-native-montra%2Fui)](https://www.npmjs.com/package/@react-native-montra/ui)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Platforms](https://img.shields.io/badge/platforms-iOS%20%7C%20Android-lightgrey.svg)
![New Architecture](https://img.shields.io/badge/New%20Architecture-only-purple.svg)

<img src="docs/assets/demo/video-editor.gif" width="240" alt="Video editor: trim, speed, filters, save"> <img src="docs/assets/demo/photo-editor.gif" width="240" alt="Photo editor: crop, straighten, filters"> <img src="docs/assets/demo/carousel.gif" width="240" alt="Carousel: several photos and videos in one post">

</div>

## Why Montra

- **A whole editor in one component.** `<VideoEditor>`, `<ImageEditor>`, `<ImageCropper>` and `<CarouselEditor>` ship the screens social apps build by hand: timeline, crop frame, tool bar, undo / redo, export progress.
- **Native encoders, no FFmpeg.** No bundled codec binaries, no LGPL/GPL questions. Hardware encoding on devices, HDR kept or tone-mapped, and no re-encode at all when only the length changes.
- **Upload-ready output.** Give it a file size limit and it fits: bitrate first, then 30 fps, then a smaller frame. `compressVideo` leaves files that are already small alone.
- **Yours to restyle.** Theme tokens, a light preset, your font, your own top bar and tool buttons, your own tools as plugins, 29 languages with right-to-left support.
- **Headless when you want it.** `@react-native-montra/core` runs without any UI library: a serializable edit project in, a file out.
- **Free.** MIT, no watermark, no per-user pricing.

## Features

| | Video | Photo |
|---|:---:|:---:|
| Trim with filmstrip and frame-accurate preview | ✅ | |
| Crop with aspect presets, pinch, circle mask | ✅ | ✅ |
| Rotate, flip, straighten ±45° | ✅ | ✅ |
| Adjust (brightness, contrast, saturation, warmth) and 7 filters, live preview | ✅ | ✅ |
| Speed 0.25× to 4×, pitch kept | ✅ | |
| Mute, cover frame | ✅ | |
| Max dimension, max file size | ✅ | ✅ |
| Exact output size | | ✅ |
| H.264 / HEVC, HDR kept or tone-mapped | ✅ | |
| JPEG, PNG (alpha kept), HEIC, WebP | | ✅ |
| Thumbnails, frame grab, probe, compress | ✅ | |
| Multi-item carousel with reorder and undo | ✅ | ✅ |

## Install

```sh
yarn add @react-native-montra/core @react-native-montra/ui react-native-nitro-modules \
  react-native-reanimated react-native-worklets react-native-gesture-handler \
  react-native-safe-area-context react-native-svg
cd ios && pod install
```

React Native ≥ 0.81 with the New Architecture, iOS ≥ 15.1, Android minSdk 24. Engine only? `@react-native-montra/core` and `react-native-nitro-modules` are enough.

**Expo:** dev builds (not Expo Go). Add `"plugins": ["@react-native-montra/core"]` to `app.json`. Details: [compatibility](docs/operations/02_compatibility.md).

## Quick start

A post video: 30 s at most, three crop shapes, ready for upload.

```tsx
import { VideoEditor } from '@react-native-montra/ui';

<VideoEditor
  source={uri}
  maxDurationMs={30_000}
  crop={{ aspectRatios: [{ value: undefined }, { label: '4:5', value: 4 / 5 }, { label: '1:1', value: 1 }] }}
  exportOptions={{ maxDimension: 1920, maxFileSize: 15_000_000 }}
  onDone={({ uri, cover }) => createPost(uri, cover?.uri)}
  onCancel={close}
/>
```

A round profile photo:

```tsx
import { ImageCropper } from '@react-native-montra/ui';

<ImageCropper source={uri} shape="circle" output={{ maxDimension: 1024 }} onDone={({ uri }) => uploadAvatar(uri)} />
```

No UI at all:

```ts
import { compressVideo, createVideoProject, exportProject, probe } from '@react-native-montra/core';

const { uri: upload } = await compressVideo(uri, { maxDimension: 1920 }).promise;

const project = createVideoProject({ uri, info: await probe(uri) });
project.clips[0].trim = { startMs: 2_000, endMs: 12_000 };
project.clips[0].speed = 2;
project.output.maxFileSize = 8_000_000;
const result = await exportProject(project, { onProgress: setProgress }).promise;
```

More flows (club logo with transparency, banner, document photo, story, carousel, your language, your brand) are in the [recipes](docs/guides/recipes.md).

## Make it yours

<img src="docs/assets/custom/ios-custom.png" width="200" alt="Light theme with a custom header"> <img src="docs/assets/i18n/ios-ar.png" width="200" alt="Arabic, right to left"> <img src="docs/assets/i18n/ios-ja.png" width="200" alt="Japanese"> <img src="docs/assets/ui/android-video.png" width="200" alt="Android">

```tsx
import { VideoEditor, lightTheme, videoTools } from '@react-native-montra/ui';

<VideoEditor
  source={uri}
  onDone={save}
  theme={{ ...lightTheme, colors: { ...lightTheme.colors, accent: brand }, fontFamily: 'Avenir Next', strings: { save: 'Post' } }}
  slots={{ renderTopBar: (bar) => <MyHeader {...bar} /> }}
  tools={[...videoTools, myStickerTool]}
/>
```

Every tool is a plugin, and the building blocks (`useEditor`, `Trimmer`, `Cropper`, `Timeline`, `EditorShell`…) are exported for fully custom screens. See [UI internals](docs/internals/09_ui.md).

## How it compares

| | Montra | react-native-video-trim | react-native-compressor | react-native-image-crop-picker | IMG.LY / Banuba |
| --- | :---: | :---: | :---: | :---: | :---: |
| Video editing UI | ✅ customizable | ✅ native modal | — | — | ✅ |
| Photo editing UI | ✅ customizable | — | — | crop only | ✅ |
| Headless JS API | ✅ | partial | compress only | — | ✅ |
| Fits a file size limit | ✅ | — | — | — | — |
| Filters and adjustments | ✅ | — | — | — | ✅ |
| Engine | platform encoders | FFmpeg | platform encoders | platform | proprietary |
| License | MIT | MIT | MIT | MIT | commercial |
| Price | free | free | free | free | quote / per user |

Where others go further today: react-native-video-trim merges clips and makes GIFs, and the commercial SDKs add stickers, text and music. Montra supports the New Architecture only.

## Performance

Engine timings on a MacBook (Apple M3), from `yarn bench:ios` / `yarn bench:android`. Simulators use the Mac's hardware encoders; the Android emulator uses software codecs, so phones with hardware encoders land much closer to the iOS column.

| Case | iOS simulator | Android emulator |
| --- | --- | --- |
| Trim 10 s 1080p, no re-encode | 152 ms | 1.4 s |
| Transcode 10 s 1080p H.264 | 2.6 s | 10.8 s |
| Transcode 10 s 1080p, social preset | 2.0 s | 10.0 s |
| 10 thumbnails from a 10 min video, cold | 31 ms | 2.5 s |

Method and history: [benchmarks](docs/operations/01_benchmarks.md).

## Tested like a camera roll

270+ native tests run on iOS simulators and Android emulators. The whole suite runs in the local `yarn ci` before each release; GitHub Actions runs lint, types and unit tests on every push ([CI](.github/workflows/ci.yml)) and the native suite weekly on Android 7 to 16 and iOS 18 and 26 ([Native](.github/workflows/native.yml)). They cover:
- generated edge cases: odd sizes, rotation metadata, HDR, variable frame rate, offset tracks, 10 min files;
- real camera media: 59.94 fps footage with B-frames, HE-AAC audio, 20 MP photos;
- UI tests that drive the editors with taps.

See [testing](docs/internals/05_testing.md).

## Documentation

- [Recipes](docs/guides/recipes.md): copy-paste flows for social apps
- [Architecture](docs/internals/01_architecture.md), [export](docs/internals/04_export.md), [preview](docs/internals/06_preview.md), [images](docs/internals/07_images.md), [UI](docs/internals/09_ui.md), [errors](docs/internals/03_errors.md)
- [Compatibility and Expo](docs/operations/02_compatibility.md), [translations](docs/guides/translations.md)

## Contributing

Issues and pull requests are welcome. Setup: [development](docs/operations/00_development.md). Agents start at [AGENTS.md](AGENTS.md).

```sh
yarn install
cd example && yarn pods && cd ..
yarn ci          # lint, typecheck, unit tests, fixtures, native tests on iOS and Android
```

## Credits

Demo and test media: [NASA Image and Video Library](https://images.nasa.gov), public domain. NASA does not endorse this project.

## License

[MIT](LICENSE)
