# Preview

`<MediaPreview>` ([source](../../packages/core/src/MediaPreview.tsx)) plays the project's clip inside its trim range with crop, rotate and flip applied live. Preview/export parity is an acceptance gate (spec §10.1), so the preview does not have its own geometry.

## One layout, computed in TS

[`previewLayout`](../../packages/core/src/model/preview.ts) takes the project, the source's `MediaInfo`, the view size and `resizeMode`, and returns:

- **`clip`**: where the output frame sits in the view, in points. It has the aspect of `computeRenderPlan`'s even output size, so the preview stretches the crop exactly as the encoder does. With `cover` it can overflow the view.
- **`transform`**: an affine `[a, b, c, d, tx, ty]` (the `CGAffineTransform` layout) that maps the upright source's unit square to clip-local points: crop → clockwise rotation → flips in output space → scale to the clip. It is the same order as export ([01_architecture.md](./01_architecture.md)).

Native code receives `clipX/Y/Width/Height` and `transform` as props and only applies them. A change to framing is a change to `computeRenderPlan` or `previewLayout`, with unit tests, never to native code.

## Rendering

Both platforms first show the source **upright and stretched** to a box the size of the clip, then apply `transform · scale(1/clipWidth, 1/clipHeight)` to that box. Inside a view that clips to its bounds, this shows only the cropped region.

- **iOS:** `AVPlayerLayer` (`videoGravity .resize`, anchor point at the origin) inside a clipping `UIView`. AVPlayerLayer already applies the track's `preferredTransform`. Looping inside the trim range uses `AVQueuePlayer` + `AVPlayerLooper(timeRange:)`.
- **Android:** ExoPlayer renders into a `TextureView`. The decoder output on the `SurfaceTexture` is already upright, and `TextureView.setTransform` takes a matrix in pixels, so density is folded in. A `SurfaceView` cannot be transformed like this. The trim is a `ClippingConfiguration` with `REPEAT_MODE_ONE`, so `currentPosition` is relative to the trim start and the view adds `startMs` back.
- **Android lays out its own children.** React Native does not lay out subviews of a native view, so the root `FrameLayout` positions the clip view in `onLayout` and after every prop batch.
- **A paused video gets no new frames.** After `setTransform`, the view calls `invalidate()`. Without it, a rerender with a new transform keeps showing the old framing until playback resumes.

The `speed` prop sets `AVPlayer.rate` on iOS (applied only while playing, since a rate above 0 starts playback) and `setPlaybackSpeed` on Android. Positions stay in source time; the UI divides by the speed for its readouts.

## Events and lifecycle

- **The native view mounts once `MediaInfo` is known** (given or probed in JS), so the trim range is final before the first load: a source is never loaded, or reported missing, twice.
- **`onReady(durationMs)`** fires once per source, when the first frame can be shown. On iOS that is the looper `.ready` plus `isReadyForDisplay`; on Android it is `onRenderedFirstFrame`. `durationMs` is the source's full duration. Android reads it with `MediaMetadataRetriever`, because ExoPlayer only knows the clipped window.
- **`onTimeUpdate`** fires about 4 times a second while playing, and after a seek. Times are in source time.
- **`onError`** receives `montra/<CODE>: message`, which the wrapper turns into a `MontraError`. Source resolution uses the engine's `SourceResolver`, so a missing `file://`, `content://` or `ph://` source is `SOURCE_NOT_FOUND` on both platforms (other schemes are `UNSUPPORTED_FORMAT`).
- **`seek` resolves early on Android**: when ExoPlayer accepts the seek, not when the frame is shown (iOS resolves on completion). Wait for the next `onTimeUpdate` before reading the frame.
- **Background:** Android pauses on host pause and resumes on host resume (unless `paused`); iOS suspends playback by itself.
- **Release on drop.** `onDropView` releases the player and stops the timers. A load that finishes after a newer one, or after the drop, is ignored (a task on iOS, a generation counter on Android).
- **`paused` is a prop, not a method.** Playback state has one source of truth, React state. `seek(ms, { exact })` is the only imperative call; it clamps to the trim range.

## HDR

The preview shows HDR sources as the platform player renders them, so the colours can differ from an SDR (tone-mapped) export. Framing still matches. This is accepted by the spec.

## How it is tested

The video layer is composited outside the app's view tree, so the tests read real pixels. `scripts/fixture-server.mjs` serves `GET /screenshot`: it takes a device screenshot (`simctl io` or `adb screencap`), crops it to the view's rect and scales it to 64 px. [`support/screen.ts`](../../example/__tests__/support/screen.ts) samples the four quadrants with the same code used for exported frames.

[`preview.harness.tsx`](../../example/__tests__/preview.harness.tsx) checks the following:

- framing for crop, rotation and flips on a source with rotation metadata;
- parity against an actual export of the same project;
- a rerender with a new transform, loops inside the trim range, exact seek, a missing source, and fast mount/unmount.

[`screen.harness.tsx`](../../example/__tests__/screen.harness.tsx) checks the sampler itself against a plain view.
