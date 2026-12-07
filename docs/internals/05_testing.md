# Testing

Three layers, each answering a different question. Runbook (commands, devices, gotchas): [00_development.md](../operations/00_development.md#native-tests).

| Layer | Where | Answers | Runs |
| --- | --- | --- | --- |
| Unit (Jest) | `packages/core/src/__tests__/*.test.ts` | Is the pure TS logic right? (validation, migration, error parsing, passthrough eligibility, geometry, preview layout) | `yarn test`, milliseconds |
| Native (React Native Harness) | `example/__tests__/*.harness.ts(x)` | Does the real native engine do it, on both platforms? | `yarn test:native:ios` / `:android`, ~20 s after a build |
| Matrix (Plan 7) | throwaway apps per RN version + Expo | Does it install and build in other host apps? | `yarn ci:matrix`, on demand |

`yarn ci` runs unit and native layers end to end.

## Why native tests run inside the app

Media behavior depends on the OS frameworks (AVFoundation, MediaCodec, Media3), so a mock proves nothing. React Native Harness runs Jest-style files inside the example app on a simulator/emulator and reports back to the terminal. Tests call the public `@react-native-montra/core` API exactly as a host app would.

## Fixtures

- `fixtures/manifest.json` lists every fixture with the values `probe` must return. `scripts/fixtures.mjs` generates them with ffmpeg (dev only) and verifies each with ffprobe against the same manifest, so a wrong fixture fails before any app test runs.
- Generated files live in `fixtures/generated/` (git-ignored, idempotent). `native-test.sh` serves them over HTTP with byte ranges; tests download each once per install into the app's documents directory.
- The set covers the cases that break media code: rotation metadata, HEVC, no audio, VFR, HDR (HLG 10-bit), a 10-minute file, a path with spaces and non-ASCII, a truncated file.
- `phone_*` fixtures mimic what phones record (HDR portrait, slow motion, PCM / ALAC / AMR / Opus / AC-3 audio, WebM). `unsupported: { ios | android: 'always' | 'device' }` marks the ones a platform turns down: `always` must reject, `device` may.
- Photo library / MediaStore sources are seeded by the script (`simctl addmedia`, `adb push` + media scan), not by the app.

A new fixture is a manifest entry plus a recipe in `fixtures.mjs`. Keep files small: the test set is downloaded to every simulator.

## What deserves a test

- **Every public API behavior, on both platforms**: a harness test, since the two native engines are separate code.
- **Every pure TS rule**: a unit test, including the boundary values (epsilon crops, trim at duration, bitrate equal to source).
- **Every bug**: a test that fails before the fix.
- **Every error code a function can return**: at least one case that triggers it.
- **Performance targets** that matter to users get a bound in a test (cached thumbnails < 50 ms, 10 thumbnails of a 10-minute video < 3 s). Bounds are loose enough for the simulator; real-device benchmarks come in Plan 9.

Tests assert what a host app sees (`MediaInfo`, files on disk, error codes), not native internals.
