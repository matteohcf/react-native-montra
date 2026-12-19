# Recipes

These are the real media flows of a social app, each a few props away. All of them run in the example app ([Demo.tsx](../../example/src/Demo.tsx)).

| Gallery | Profile photo | Club logo | Banner | Document | Post video |
|---|---|---|---|---|---|
| ![](../assets/recipes/ios-home.png) | ![](../assets/recipes/ios-avatar.png) | ![](../assets/recipes/ios-logo.png) | ![](../assets/recipes/ios-banner.png) | ![](../assets/recipes/ios-document.png) | ![](../assets/recipes/ios-post.png) |

| Android: profile photo | Android: club logo | Android: post video | Saved logo (alpha kept) |
|---|---|---|---|
| ![](../assets/recipes/android-avatar.png) | ![](../assets/recipes/android-logo.png) | ![](../assets/recipes/android-post.png) | ![](../assets/recipes/ios-logo-result.png) |

## Profile photo

A circle mask over a 1:1 crop. The saved file is the square; show it round in your app.

```tsx
<ImageCropper
  source={uri}
  shape="circle"
  output={{ maxDimension: 1024, format: 'jpeg', quality: 0.85 }}
  onDone={({ uri }) => uploadAvatar(uri)}
  onCancel={close}
/>
```

## Club logo with transparency

With `format: 'auto'`:
- PNG and GIF sources are saved as PNG;
- WebP sources are saved as WebP, or as PNG when the device can't encode WebP;
- everything else is saved as JPEG.

Transparent pixels stay transparent. The cropper shows a checkerboard under images that can be transparent.

```tsx
<ImageCropper
  source={uri}
  output={{ size: { width: 400, height: 400 }, format: 'auto' }}
  onDone={({ uri, format }) => uploadLogo(uri, `image/${format}`)}
/>
```

## Exact size

`output.size` saves exactly that many pixels, scaling up a small photo when needed. `maxDimension` only scales down.

- `ImageCropper` and `ImageEditor` lock the crop to the size's ratio, unless you pass `aspect` (or `crop.aspect`) yourself.
- Whatever crop arrives is centered on that ratio, never stretched.
- `CarouselEditor` does the same for photos with `image.output.size`.
- Images only; `size` on a video is `INVALID_ARGUMENT`. Width and height are whole pixels, 1 to 16384, at most 50 megapixels in all.
- The lock is read when the editor opens. A circle needs a square size.

```tsx
<ImageCropper source={uri} output={{ size: { width: 1500, height: 500 } }} onDone={save} />
```

## Upload limit

`output.maxFileSize` (bytes) keeps the file under your server's limit. `processImage` lowers the JPEG, WebP or HEIC quality down to 0.5, then the size, and encodes again. PNG can only shrink.

- With `output.size` the size never changes, so only the quality can drop. The editor's format tool then hides PNG, and `format: 'auto'` on a PNG or GIF source can't fit: pick `'jpeg'` or `'webp'`.
- If nothing fits after 8 tries, it rejects with `FILE_TOO_LARGE`. No file is left behind.
- At least 1024 bytes.
- Videos too (`exportOptions` in `VideoEditor`, `video.exportOptions` in `CarouselEditor`): the bitrate is capped so the trimmed clip fits with a 10% margin. If the encoder still overshoots, it encodes once more at a lower bitrate. A limit that leaves under 100 kbps of video rejects with `FILE_TOO_LARGE` before encoding.

```tsx
<ImageCropper source={uri} shape="circle" output={{ maxDimension: 1024, maxFileSize: 500_000 }} onDone={save} />
```

## Banner or cover

A locked aspect has no picker. Rotating refits the frame, so the output keeps the aspect.

```tsx
<ImageCropper source={uri} aspect={3} output={{ maxDimension: 1500 }} onDone={save} />
```

## Document photo

Free crop. EXIF orientation is applied, and the metadata is stripped.

```tsx
<ImageCropper source={uri} output={{ maxDimension: 2000 }} onDone={save} />
```

## Post video

- `maxDurationMs`: a longer source opens trimmed to its first 30 s. No handle, nudge or `setTrim` gets past it. The length bubble turns red at the limit.
  The saved file can run a few tens of milliseconds past it (the last frame and the last audio packet are whole), so a server check needs a small tolerance: a 30 s clip at 2× measured 30.03 s.
- `crop.aspectRatios`: the chips offered.
- `exportOptions`: the upload size.
- `cover`: the frame chosen in the Cover tool, taken from the exported file.

```tsx
<VideoEditor
  source={uri}
  maxDurationMs={30_000}
  crop={{ aspectRatios: [{ value: undefined }, { label: '4:5', value: 4 / 5 }, { label: '1:1', value: 1 }] }}
  exportOptions={{ maxDimension: 1920, videoBitrate: 4_500_000 }}
  onDone={({ uri, cover }) => createPost(uri, cover?.uri)}
/>
```

`videoBitrate` is a target, not a limit. On Android 12+ phones the system raises a low VBR bitrate to its own quality floor for outputs between 320×240 and 1080p (a Galaxy S21 turns 4.5 Mbit/s at 1080p into about 7.5). When the size matters, set `maxFileSize`: the export then shrinks the frame until the file fits.

## Story or reel

A vertical clip for a story upload: the crop is locked to 9:16, a longer source opens trimmed to 60 s, and the file stays under the limit.

<img src="../assets/recipes/story.png" width="240" alt="Story clip, 9:16 crop" />

```tsx
<VideoEditor
  source={uri}
  maxDurationMs={60_000}
  crop={{ aspect: 9 / 16 }}
  exportOptions={{ maxDimension: 1920, maxFileSize: 15_000_000 }}
  onDone={({ uri, cover }) => uploadStory(uri, cover?.uri)}
/>
```

A tight `maxFileSize` never just turns the video to blocks: a 60 fps source drops to 30 fps first, then the frame shrinks (down to 240 px) until each frame gets enough bits. Set `maxFrameRate` yourself to cap it anyway, for example `{ maxFrameRate: 30 }`.

## Post with several photos and videos

`CarouselEditor` edits a whole post, one item at a time, and saves every item in order.
- **Moving around.** Tap a thumbnail in the strip, or use ‹ › around the "2 of 5" counter. Edits stay with each item when you switch, undo history too; an open tool is applied first. Thumbnails show each item as it will be saved: crop, straighten, rotation, flips.
- **Reordering.** Touch and hold a thumbnail, then drag it; the others make room. Screen readers get "Move earlier" / "Move later" actions. The open item stays open.
- **Removing.** The × on the selected thumbnail removes it; "Item removed · Undo" brings it back for 5 s. The last item cannot be removed.
- **Edited items** get a dot on their thumbnail.
- **Back.** With edits or removals, ✕ (and Android back) asks "Discard your edits?" before calling `onCancel`; with none it leaves straight away.
- **Save.** Exports every item one after another, with one progress sheet and one cancel. A failure or cancel deletes the files already made, and `onDone` is not called.
- `crop`, `slots` apply to every item; `video` and `image` take the options of `VideoEditor` and `ImageEditor`.

```tsx
<CarouselEditor
  sources={picked.map((p) => p.uri)}
  crop={{ aspect: 4 / 5 }}
  video={{ maxDurationMs: 30_000, exportOptions: { maxDimension: 1080 } }}
  image={{ output: { maxDimension: 1080 } }}
  onDone={(items) => createPost(items.map((i) => ({ uri: i.uri, kind: i.kind })))}
  onCancel={close}
/>
```

<img src="../assets/carousel/step1.png" width="240" alt="Carousel, first item"> <img src="../assets/carousel/step2.png" width="240" alt="Carousel, edited photo"> <img src="../assets/carousel/step3.png" width="240" alt="Discard confirmation"> <img src="../assets/carousel/reorder.png" width="240" alt="After dragging the first item to third"> <img src="../assets/carousel/framed.png" width="240" alt="Thumbnails framed like the export"> <img src="../assets/carousel/undo-remove.png" width="240" alt="Item removed, undo">

## Upload-ready video without UI

`compressVideo` probes the source:
- **Already small enough:** it comes back untouched, with `compressed: false`. Small enough means a local `file://` source of known size, longest side ≤ `maxDimension`, bitrate ≤ `videoBitrate × slack`, SDR, and H.264 (or the `codec` you pass). Don't delete that file: it's the user's.
- **Otherwise:** it exports H.264 at those limits.

```ts
import { compressVideo } from '@react-native-montra/core';

const job = compressVideo(uri, { maxDimension: 1920, videoBitrate: 4_500_000, onProgress: setProgress });
const { uri: upload, compressed } = await job.promise; // job.cancel() stops it
```

## Speed

The Speed tool plays a video at 0.25×, 0.5×, 1×, 1.5×, 2× or 4×. Sound keeps its pitch. The trim bubble, the time readout and `maxDurationMs` all count the output length, so a 60 s limit at 2× allows 120 s of source. Set it from code with `editor.setSpeed(2)`, or `clip.speed` on a core project (0.25–4).

<img src="../assets/speed/speed.png" width="240" alt="Speed">

## Photo tools

The photo editor and `ImageCropper` behave like the system photo apps:
- **Pinch** the crop frame to resize it about your fingers. A locked aspect, such as a circle avatar, stays locked.
- **Straighten** with the ruler in the Rotate tool, up to 45° each way. Works on photos and videos. The crop shrinks to stay inside the frame, and grows back as you return to 0. Tap the angle to reset.
- **Any photo:** JPEG (including progressive and grayscale), PNG (including 16-bit and with transparency), HEIC, WebP (with transparency), GIF (first frame), panoramas and huge images.

- **Adjust** brightness, contrast, saturation and warmth on photos and videos. The preview updates live and matches the saved file.
- **Filters**: Original, Vivid, Mono, Warm, Cool, Fade and Drama, each shown on a small tile of your photo or video. A filter is a set of Adjust values, so you can fine-tune it in Adjust; the tool's edits are one undo step, ✕ drops them. `filterPresets` lists them for your own UI; `editor.setAdjust(values)` applies any set.

<img src="../assets/photos/straighten.png" width="240" alt="Straighten"> <img src="../assets/photos/pinch.png" width="240" alt="Pinch"> <img src="../assets/filters/mono.png" width="240" alt="Filters"> <img src="../assets/adjust/photo.png" width="240" alt="Adjust a photo"> <img src="../assets/adjust/video.png" width="240" alt="Adjust a video"> <img src="../assets/straighten/video.png" width="240" alt="Straighten a video">

## Fewer options

Pass `tools` to choose the tools and their order. Each tool with choices has a factory to trim them; the plain `adjustTool`, `filtersTool`, `speedTool` and `formatTool` offer everything.

```tsx
import {
  VideoEditor,
  trimTool,
  createCropTool,
  createSpeedTool,
  createFiltersTool,
  createAdjustTool,
} from '@react-native-montra/ui';

// Created once, outside render: a new tool each render remounts its panel.
const tools = [
  trimTool,
  createSpeedTool({ speeds: [0.5, 2] }), // 1x is always added
  createCropTool({ aspectRatios: [{ label: '1:1', value: 1 }, { label: '9:16', value: 9 / 16 }] }),
  createFiltersTool({ filters: ['mono', 'vivid'] }), // Original is always first
  createAdjustTool({ controls: ['brightness'] }),
];

<VideoEditor source={uri} tools={tools} onDone={save} />;
```

- **Format** (photos): `createFormatTool({ formats: ['jpeg', 'png'], quality: false })`. Formats the device can't write are dropped. The saved format is `output.format` until the user picks one, JPEG by default, so set it when you leave JPEG out.
- **No tool at all:** leave it out of `tools`. `videoTools` and `imageTools` are the full sets.

## In a modal

Closing a `Modal` by clearing the source would remove the editor at once, so the modal slides away empty: white unless `backdropColor` says otherwise. Keep the last source while it closes. On iOS the modal keeps its content until the slide ends; on Android it drops it first, so match the backdrop to the editor.

```tsx
function EditorModal({ source, onDone, onCancel }: Props) {
  const [shown, setShown] = useState(source);
  if (source && source !== shown) setShown(source);
  return (
    <Modal visible={!!source} animationType="slide" backdropColor="#000000" onRequestClose={onCancel}>
      <GestureHandlerRootView style={{ flex: 1 }}>
        {shown && <VideoEditor source={shown} handleBack={false} onDone={onDone} onCancel={onCancel} />}
      </GestureHandlerRootView>
    </Modal>
  );
}
```

## Your language

Montra ships 29 languages and picks the device language by itself: en, it, es, fr, de, pt, nl, pl, tr, ja, ko, zh-Hans, zh-Hant, ar, he, hi, ru, uk, sv, da, nb, fi, cs, el, ro, hu, id, th, vi. A regional tag picks the closest one (`pt-BR` → `pt`, `zh-TW` → `zh-Hant`); an unknown one picks English.

To follow the app's language instead of the device's, pass `locale`. To change some words, pass `strings`: they apply on top of the chosen language.

```tsx
<VideoEditor
  source={uri}
  onDone={save}
  theme={{
    locale: appLanguage, // 'it', 'pt-BR', or 'auto' for the device
    strings: { save: 'Pubblica', tools: { trim: 'Durata' } },
  }}
/>
```

Set it once for every editor with `<MontraThemeProvider theme={{ locale }}>`.

The keys are `defaultStrings` in [strings.ts](../../packages/ui/src/strings.ts). The packs live in [locales/](../../packages/ui/src/locales); to add or fix a language, see [translations.md](./translations.md).

**Right-to-left.** Montra follows your layout direction: in an RTL app (`I18nManager.forceRTL`, or a `direction: 'rtl'` parent) the toolbar and the header mirror. Time stays left to right: the timeline, the filmstrip and the time readout, as in iOS Photos and Google Photos.

<img src="../assets/i18n/ios-it.png" width="240" alt="Italian"> <img src="../assets/i18n/ios-ar.png" width="240" alt="Arabic, right to left"> <img src="../assets/i18n/ios-ja.png" width="240" alt="Japanese">

## Your brand

```tsx
<ImageCropper
  source={uri}
  aspect={1}
  theme={{
    colors: { accent: '#0A84FF', handle: '#0A84FF', onAccent: '#FFFFFF' },
    haptics: (kind) => HapticFeedback.trigger(kind === 'selection' ? 'selection' : 'impactLight'),
  }}
  onDone={save}
/>
```

## Building blocks

When a preset doesn't fit, go one layer down:
- **`useEditor`, with `EditorConstraints`:** aspect, min and max duration, enforced for every edit.
- **Components:** `<Cropper shape>`, `<Trimmer maxDurationMs>`, `<AspectRatioPicker ratios>`.
- **Your own tools:** inside `<EditorShell>`.

See [09_ui.md](../internals/09_ui.md).
