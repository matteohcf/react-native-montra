# Export

`exportProject(project, { onProgress })` turns an edit project into a file. Entry point: [`export.ts`](../../packages/core/src/export.ts); native side: `PassthroughExporter`, `HybridExportSession`, `ExportQueue` on each platform.

## Passthrough first

Passthrough copies compressed samples into a new file without decoding: lossless, fast, and cheap on battery. [`isPassthroughEligible`](../../packages/core/src/model/passthrough.ts) decides, in TS, from the project and the source `MediaInfo`. It is eligible only when the output would look the same as a transcode:

- no crop (a full-frame crop counts as none), rotation 0, no flips;
- `output.codec` unset or equal to the source codec;
- `output.maxDimension` unset or ≥ the source's longest encoded side;
- `output.videoBitrate` unset or ≥ the source's average bitrate (`fileSize * 8000 / durationMs`);
- not HDR, unless `output.hdr === 'keep'` (the default tonemaps, which needs a transcode).

Trim and mute are always passthrough-compatible. Trim bounds are validated in TS before native runs; when the project has no `MediaInfo`, `exportProject` probes and validates again against the real duration. Everything else transcodes.

Platforms:

- **iOS:** `AVAssetExportSession` with `AVAssetExportPresetPassthrough` and `timeRange`. Mute builds an `AVMutableComposition` with only the video track and copies its `preferredTransform`, so rotation survives.
- **Android:** Media3 `Transformer` with a `ClippingConfiguration`, `setRemoveAudio(muted)`, no effects, and `experimentalSetMp4EditListTrimEnabled(true)`: a cut between keyframes copies from the previous keyframe and hides the extra frames with an MP4 edit list instead of re-encoding the first GOP. Media3 silently re-encodes when it cannot transmux, so `ExportResult.passthrough` reports what really happened (`videoEncoderName == null`), and the tests assert it.

## Transcode

`exportProject` builds a `TranscodeRequest` from [`computeRenderPlan`](../../packages/core/src/model/geometry.ts) (integer crop, rotation, flips, even output size) and [`resolveOutputSettings`](../../packages/core/src/model/output.ts) (codec, bitrate, HDR). Native renders exactly those numbers; see [01_architecture.md](./01_architecture.md) for the transform order.

- **Size.** Without `maxDimension` a re-encoded video is scaled down to 3840 px on its longest side: H.264 stops at 4K, and a phone that records 8K (Galaxy S21) runs out of codec capacity decoding and encoding it at once while the editor's preview holds a decoder. Passthrough keeps 8K.
- **Bitrate.** Default: the source bitrate scaled by output area, floor 500 kb/s. A requested bitrate is capped at that value: re-encoding above what the source carries only adds bytes. `presets.social` (1920 px, 4.5 Mb/s, H.264) passes through a source already within those limits.
- **Audio.** Decoded and re-encoded as AAC 128 kb/s, source sample rate, at most stereo. Muted or audio-less sources produce no audio track.
- **iOS.** `AVAssetReader` with an `AVAssetReaderVideoCompositionOutput` whose composition is a Core Image handler (crop → rotate → flip → scale, in Core Image's bottom-left coordinates; the handler's source image is already upright), then `AVAssetWriter` with explicit size, bitrate, codec and BT.709 colour. Video and audio inputs are fed by `requestMediaDataWhenReady` on their own serial queues.
- **Frame timing on iOS.** The composition's `frameDuration` is the track's `minFrameDuration` (capped at 1 s), so a variable-frame-rate source keeps every frame; the average rate would drop frames during bursts.
- **Writer failure on iOS** (encoder invalidated in background, disk full) stops the pumps; `run()` checks `writer.status` before `finishWriting`, which raises an Objective-C exception on a failed writer.
- **Cancelling on iOS** only raises a flag; the pumps stop between samples and `run()` then cancels reader and writer. Calling `cancelReading()` while another thread is inside `copyNextSampleBuffer()` crashes the app, and appending to a cancelled writer raises an Objective-C exception: never cancel AVFoundation reader/writer objects from another thread.
- **Android.** The same Media3 `Transformer` path as passthrough (`TransformerExporter` owns the Looper, progress, cancel and error mapping), with effects in plan order: `Crop` in normalized device coordinates (−1…1, y up) over the upright frame, `ScaleAndRotateTransformation` by `360 − rotation` (Media3 rotates counter-clockwise), a second one with scale −1 for flips, and `Presentation` at the planned size. Media3 applies the source rotation before effects, so the plan's upright coordinates hold. The encoder gets the bitrate through `VideoEncoderSettings`; `DefaultEncoderFactory` falls back to a supported size or bitrate when needed. HDR sources are tone-mapped to SDR with OpenGL.
- **Portrait output on Android** is encoded landscape plus a 90° rotation flag (Media3 does this for encoder compatibility), so compare `uprightWidth/uprightHeight`, never `width/height`. `ExportResult` already reports upright size on both platforms.
- **Software encoders overshoot.** The emulator's `c2.android.avc.encoder` caps its quantizer, so on noisy content it lands well above a low bitrate target; hardware encoders honour it. The bitrate test asserts the absolute cap on iOS and only that the encoder responds on Android.

## Speed

`clip.speed` (0.25–4, videos only) always transcodes. The output length is `trimmed / speed`; the file size limit and the storage estimate use it.
- **iOS:** the trimmed range goes into an `AVMutableComposition` and `scaleTimeRange` stretches it to `trimmed / speed`; the reader and the writer then work on the composition. Audio uses `audioTimePitchAlgorithm = .spectral`, which keeps the pitch.
- **Android:** `SpeedChangeEffect` for video and `SpeedChangingAudioProcessor` with a constant `SpeedProvider` for audio (Media3 1.11 has no `EditedMediaItem.setSpeed`).

## HDR and capabilities

`capabilities()` (memoized) reports `videoCodecs`, `hdrEncoding` and `imageFormats` (see [07_images.md](./07_images.md)). iOS asks VideoToolbox for the HEVC encoder's supported profile levels (Main10 → `hdrEncoding`); Android asks Media3's `EncoderUtil` (`getSupportedEncoders`, `getSupportedEncodersForHdrEditing` for BT.2020 HLG), the same checks Media3 runs itself.

`keepHDR` is decided once, in TS: `hdr === 'keep'`, codec HEVC, source `isHDR`, and `capabilities().hdrEncoding`. Everything else is tone-mapped to SDR BT.709. `ExportResult.hdr` comes from probing the output, so it reports what was written, not what was asked.

- **iOS keep:** 10-bit `420YpCbCr10BiPlanar` reader output, HEVC Main10, BT.2020 / HLG colour on both the composition and the writer. **Tone-map:** render into a BT.709 composition.
- **Android** tries HDR modes in order until one works: `KEEP_HDR` (when asked), OpenGL tone-mapping, MediaCodec tone-mapping (API 31+), `KEEP_HDR` again for HEVC output on an HDR-capable encoder (the spec prefers real HDR over a failed tone-map), then `FORCE_INTERPRET_HDR_AS_SDR` (washed-out colours beat a failed export). Only decode, encode and frame-processing errors move to the next mode; IO and permission errors fail at once. If none can decode the source the export rejects with `UNSUPPORTED_FORMAT`.
- **The Android emulator** fails every mode on 10-bit HLG (no GL HDR shaders, no decoder tone-mapping, no 10-bit decode to SDR), so the HDR tests accept that clean rejection there. HDR on Android is verified on real hardware only.

## Session lifecycle

```
exportProject ─ validate ─ probe (if no info) ─ eligible? ─ createPassthroughSession ─ start()
                                                                                     │
                       queued ──(queue free)──▶ running ──▶ resolved | rejected
                         │                         │
                      cancel(): dropped,        cancel(): native export cancelled,
                      rejects CANCELLED         rejects CANCELLED
```

- `start()` may be called once. `cancel()` is safe at any time, including before the native session exists (the TS job remembers it).
- Progress is 0..1, never decreases, and reaches 1 only on success (native clamps running values to 0.99). iOS polls `AVAssetExportSession.progress`, Android `Transformer.getProgress`, every 100 ms.

## Queue

One global native queue per platform, one export at a time. Two concurrent encodes are slower than two in a row and can fail outright on older hardware. A cancelled waiting job is removed without running.

Android drives every `Transformer` from one `HandlerThread` (`montra-export`): Media3 requires a single Looper thread per instance.

## Files

- Work happens in `<cacheDirectory>/tmp/<uuid>.mp4` (on Android `<noBackupFilesDir>/montra/tmp`, because the system clears app caches by itself when storage runs low); on success the file moves to `<cacheDirectory>/exports/<uuid>.mp4`. The temp file is deleted on success, failure and cancel.
- The exported file belongs to the app: move it (gallery, upload) or delete it. Automatic cleanup of old exports comes with the cache manager (Plan 5).
- Free space below 2× the estimated output size (`fileSize × trimmed fraction`) rejects with `INSUFFICIENT_STORAGE` before anything is written.

## compressVideo

[`compressVideo`](../../packages/core/src/compress.ts) is a one-call upload step. The decision is pure: [`needsCompression`](../../packages/core/src/model/compress.ts), unit-tested.

- **Skip.** It skips only when all of these hold:
  - the source is a local file (`file://` or a path) of known size and duration, because `ph://` assets and some Android providers report size 0, and a `content://` URI isn't an uploadable file;
  - it is SDR;
  - it has the requested codec (default `h264`);
  - its longest side is ≤ `maxDimension`;
  - its bitrate is ≤ `videoBitrate × slack` (default 1.2).

  It then returns the source URI with `compressed: false` and `passthrough: false`. This is not even a passthrough copy, so the app must not delete that file.
- **Cancel.** A `cancel()` during the probe rejects with `CANCELLED`, even when no export would have run.
- **Otherwise** it exports H.264 at `maxDimension` / `videoBitrate`, through the normal queue, with progress and cancel.
- **Why the slack.** Re-encoding a file only slightly above the target costs time and a generation of quality for a few percent of bytes.

## File size limit

When that bitrate leaves fewer than 0.02 bits per pixel per frame (`MIN_BITS_PER_PIXEL`), and the size limit is what sets the bitrate, `fitBudget` first caps a faster output (speed included) at 30 fps (`output.maxFrameRate`), then shrinks the frame until it has them, down to 240 px on the long side: 30 s of 720p60 in 2 MB comes out at 30 fps near 1020×574 instead of failing or turning to blocks. A passthrough-eligible project is left alone. Unset, `maxFrameRate` is 60 for clips that play faster (`frameRateCap`): 240 fps H.264 from a 4K120 clip at 2x is beyond what most phones decode, and the bitrate shrinks with the dropped frames. `maxFrameRate` drops frames by timestamp: iOS keeps one sample per target interval, on a fixed grid, in the writer loop, Android sets Media3's `EditedMediaItem` frame rate divided by the speed (it drops frames before the speed change), a maximum (its `FrameDropEffect` default strategy keeps every frame of a 30 fps source capped at 24).

`output.maxFileSize` caps the video bitrate at `limit·8·0.9 / trimmed seconds − 128 kbps audio` (no audio share when muted), in `resolveOutputSettings`. Below 100 kbps it throws `FILE_TOO_LARGE` before any session starts. Passthrough is used only if `fileSize × trimmed fraction` fits. If the result is still too big, `exportProject` removes it and runs one more session at `(bitrate + audio)·0.9·limit/size − audio`. With a limit, the first session reports progress up to 0.9 and the retry the last tenth, so progress never goes back; a second overshoot removes that file too and rejects `FILE_TOO_LARGE`. The retry scales the whole file (video and audio) to the 10% margin and keeps the 128 kbps audio share.

Audio is always re-encoded at 128 kbps on both platforms when transcoding (Android requests non-default `AudioEncoderSettings`, otherwise Media3 copies AAC at the source bitrate and breaks the budget). Some encoders ignore low bitrates: the Android emulator's software H.264 encoder writes about 4 Mbps at 1080p whatever is asked. Hardware encoders on devices follow the bitrate. When the first file is more than 25% above the requested video bitrate, `exportProject` treats it as such a floor and retries with a smaller frame at the same bitrate, up to three times (each scaled by the square root of the overshoot), before rejecting `FILE_TOO_LARGE`.
