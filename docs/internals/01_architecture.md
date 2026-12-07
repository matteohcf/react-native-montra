# Architecture

## Layers

```
host app
  └─ @react-native-montra/ui (later)      hooks first, components built only on those hooks; Reanimated + Gesture Handler
       └─ @react-native-montra/core (TS)  edit model, validation, geometry, error mapping — the only caller of native
            └─ Nitro hybrid objects (Swift / Kotlin)
                 └─ platform media stacks: AVFoundation (iOS), Media3 Transformer + inspector (Android)
```

Two packages so apps that only want the headless engine never pull Reanimated or Gesture Handler.

## Decisions and why

- **Platform media stacks, not FFmpeg.** Hardware encoders, passthrough trims, ~0 MB added, no GPL/LGPL, maintained by Apple and Google. The cost is that only device-supported codecs work, which covers social content (H.264/HEVC in MP4/MOV). `ffmpeg-kit` (retired 2025) is why most RN editors died; we don't inherit that risk.
- **Nitro Modules, not TurboModules.** Direct JSI calls, Swift/Kotlin without ObjC++ glue, and stateful hybrid objects, which fit long-lived things like export sessions (progress, cancel) and thumbnail generators. The cost is a dependency on `react-native-nitro-modules`. `MediaPreview` is a Nitro Hybrid View too (validated on both platforms in Plan 3); the fallback if Nitro views ever misbehave is a Fabric codegen component.
- **TS owns validation and geometry.** Native receives already-validated input, and all geometry (crop/rotate/flip → output size, even-dimension rounding) is computed once in TS. Both platforms consume the same numbers, which is what makes preview/export parity and cross-platform parity testable.
- **One transform order.** `output = flip(rotate(crop(upright source)))`: crop in upright source pixels, rotate clockwise, then flip in output space (flips act on what the user sees, whatever the rotation). [`geometry.ts`](../../packages/core/src/model/geometry.ts) turns a project into a `RenderPlan` with integer crop and even output size; native renders exactly that plan. Changing the order or rounding anywhere else breaks parity.
- **Errors cross the boundary as text.** Native rejects with messages shaped `montra/<CODE>: <message>`; `fromNative` turns them into `MontraError`. Unknown shapes become `UNKNOWN` with the original message kept.
- **New Architecture only, RN ≥ 0.81.** Nitro views need Fabric. 0.78 and 0.79 do not build with Xcode 26 and current Media3. No old-bridge code paths.
- **Host Android requirements.** compileSdk 36 and a Kotlin Gradle plugin that reads Kotlin 2.2 metadata (Media3 1.11 is built with it). RN 0.81+ templates meet both.
- **Android namespace `com.margelo.nitro.montra`.** Nitro reserves `core` as a namespace segment, so Kotlin lives directly in the `montra` package.

## Files on disk

Everything the library writes lives under `<app cache>/montra/`: `thumbs/` (cache, evictable), `tmp/` (intermediates, always cleaned), `exports/` (results, owned by the caller once returned).

## Threading

Native work never runs on the main thread. JS receives results through promises and callbacks; nothing frame-sized crosses the bridge (thumbnails and exports are files, referenced by URI).
