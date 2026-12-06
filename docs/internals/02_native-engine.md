# Native engine

How the two platform engines behind the `Engine` Hybrid Object are built, and the rules both follow. The JS contract is [`Engine.nitro.ts`](../../packages/core/src/specs/Engine.nitro.ts); the public wrappers live next to it in `packages/core/src`.

## One contract, two engines

| | iOS | Android |
| --- | --- | --- |
| Code | `packages/core/ios/*.swift` | `packages/core/android/src/main/java/com/margelo/nitro/montra/*.kt` |
| Media stack | AVFoundation | `MediaExtractor` + `MediaMetadataRetriever` (probe), Media3 (export, later) |
| Async | `Promise.async { … }` on Swift concurrency | `Promise.async(io) { … }` on `Dispatchers.IO` |
| Errors | `montraError(.code, "…")` | `throw MontraException(CODE, "…")` |

Both files of a pair (`Probe.swift` / `Probe.kt`, `SourceResolver.*`, `Paths.*`) implement the same behavior. A change to one is a change to both, verified by the same harness test on both platforms ([AGENTS.md → Hit every surface](../../AGENTS.md#hit-every-surface)).

Native code never blocks the JS thread: every method that touches media returns a Promise and does its work off-thread.

## Source URIs

| Scheme | Platform | Resolution | Typical failures |
| --- | --- | --- | --- |
| `file://` | both | Percent-decoded path (`URL.path` / `Uri.path`); must be an existing file. Encoded and raw (unencoded) spaces and non-ASCII names both work; before iOS 17 `URL(string:)` rejects raw ones, so iOS falls back to `URL(fileURLWithPath:)`. | `SOURCE_NOT_FOUND` |
| `ph://<localIdentifier>` | iOS | `PHAsset` → `PHImageManager.requestAVAsset` (current version, high quality). Needs read access to the library. | `PERMISSION_DENIED`, `SOURCE_NOT_FOUND`, `ICLOUD_DOWNLOAD_FAILED` |
| `content://` | Android | `ContentResolver.openAssetFileDescriptor` for existence/size; extractors read the URI directly. | `SOURCE_NOT_FOUND` (`FileNotFoundException`), `PERMISSION_DENIED` (`SecurityException`) |

Anything else is `UNSUPPORTED_FORMAT`. Remote `http(s)://` sources are deliberately unsupported: the host app downloads first.

`allowNetwork` only matters for iCloud assets on iOS. Without it, an asset that is only in iCloud fails fast with `ICLOUD_DOWNLOAD_FAILED` instead of starting a download the user did not ask for. Android providers fetch on their own, so the flag is ignored there.

## Probe

`probe(uri)` returns `MediaInfo`. Rules both engines follow:

- **Upright space.** `width`/`height` are the encoded frame; `rotation` is the clockwise display rotation (0/90/180/270); `uprightWidth`/`uprightHeight` are what the user sees. Everything in the edit model uses upright space. iOS derives rotation from the track's `preferredTransform` (`atan2(b, a)`), Android from `METADATA_KEY_VIDEO_ROTATION`.
- **Readable, not just parseable.** A truncated file (an interrupted download) often keeps a valid index, so tracks and duration load fine. Probe reads the compressed video samples from the keyframe before the last 0.5 s to the end of the video track, without decoding, and requires them to reach the end; otherwise `UNSUPPORTED_FORMAT`. Both readers stop silently when data runs out, which is why reaching the end is checked explicitly. iOS forces each sample's bytes to load (buffers are lazy); Android sizes its read buffer from the sample size, since 4K/8K keyframes exceed any small fixed buffer. Export probes natively too, so the check holds even when the app passes its own `MediaInfo`.
- **Errors.** Anything a platform framework throws during probe becomes `UNSUPPORTED_FORMAT`; nothing escapes as `UNKNOWN`.
- **Codec names** are normalized: `h264`, `hevc`, `prores`, `vp9`, `av1`, otherwise the raw FourCC / MIME subtype.
- **HDR** means an HLG or PQ transfer function on the video track.
- **fps** is the container's nominal rate. VFR files report their average; do not use it for frame-exact math.
- **fileSize** is 0 when the platform cannot tell (some content providers, some Photos assets).

## Thumbnails and frameAt

- **Upright, aspect-fit.** Longest side ≤ `maxSize`. iOS: `AVAssetImageGenerator` with `appliesPreferredTrackTransform` and `maximumSize`. Android: Media3 `FrameExtractor` with a `Presentation` effect, so frames are scaled on the GPU before read-back (reading full-size frames is the slow part).
- **Seek precision.** `frameAt` is exact on both platforms (covers must match what export renders). `thumbnails` allow one frame of tolerance on iOS; Android's `FrameExtractor` seeks exactly either way, which was fast enough for the 10-minute fixture.
- **Clamping.** Times past the end resolve to the last frame (`duration - 1 frame`); requests that clamp to the same frame share one decode.
- **Cache layout.** `<cacheDirectory>/thumbs/<sha1(uri|modifiedAt|fileSize)>/<requestedMs>_<maxSize>_<f|x>_<actualMs>.jpg` (`f` fast thumbnails, q0.8; `x` exact frames, q0.9). The actual time lives in the name because it is only known after decoding; a cache hit reads only the directory listing and the JPEG header. Files are written to a uniquely named `.part` then renamed, so a crash never leaves a truncated file that later reads as cached, and two concurrent calls for the same frame (a remount, StrictMode) do not collide; the second rename losing to an identical file is not an error. An edited source gets a new key; eviction of old keys arrives with the cache manager (Plan 5).

## Files on disk

Everything the library writes goes under `Engine.cacheDirectory` (`<app cache>/montra`), in `thumbs/`, `tmp/`, `exports/`. See [01_architecture.md](./01_architecture.md#files-on-disk).

## Traps

- **Simulator Photos permission.** On iOS 26 `simctl privacy grant photos` writes TCC but Photos still reports "denied". The native test script resets the permission instead, so the prompt appears and React Native Harness accepts it.
- **Stale Kotlin build after `yarn nitrogen`.** Delete `packages/core/android/build` if Gradle reports `Cannot access 'class MontraCoreOnLoad': it is internal`.
