# Images

`processImage(project)` ([source](../../packages/core/src/image.ts)) crops, rotates, flips, resizes and encodes a still image. The pipeline has the same split as video: TS decides the geometry and the output, native code decodes, draws and encodes.

## TS side

- `createImageProject(source)` makes an `EditProject` with `kind: 'image'`. `validateProject` rejects what images do not have: `trim`, `cover`, `audio.muted`. It also rejects `quality` outside 0..1, and `format`/`quality` on a video project.
- `computeRenderPlan` is shared with video. For images the output is `round(·)` with a minimum of 1, **not** rounded to even (encoders of stills have no such constraint), and `maxDimension` never upscales. `output.size` sets the exact output instead: the crop is first shrunk, centered, to the size's ratio (inverted for 90/270), so the scale is uniform and may upscale.
- `resolveImageOutput(project)` gives the format and quality: `jpeg` at `0.85` unless set.
- `processImage` checks the format against `capabilities().imageFormats` **before** calling native. An unsupported format rejects with `UNSUPPORTED_OUTPUT_FORMAT` and writes nothing. There is never a silent fallback to another format.

## Straighten

`transform.straighten` (photos and videos, −45..45°, clockwise) levels a tilted horizon. It is applied first, about the upright image's center, and the crop is taken from the rotated image. Order: straighten → crop → rotation → flips → scale.
- The crop must stay inside the rotated content, or the corners would be empty. The editor keeps it there (`straightenFit` in `@react-native-montra/ui`: the largest rect with the crop's center and aspect whose corners are inside). `processImage` does not check it.
- **iOS:** `Framing.apply` rotates the decoded image about its center, in the source's coordinates, before cropping. Video passes 0.
- **Android:** the decoded region is the bounding box of the crop's corners rotated back about the center. One `Matrix` maps region → upright → straighten → crop → rotation → flips → scale. At 0° it is today's mapping.
- **Video:** iOS passes `straighten` to the same `Framing.apply` in the transcoder's composition. Android replaces Media3's `Crop` with one `MatrixTransformation` (rotate about the center in pixels, then crop) when the angle is not 0. The previews need nothing new: `previewLayout` folds the rotation into its affine. A straightened clip never passes through.
- Video tests: `transcode: straighten rotates clockwise and fills the corners`, `transcode: straighten then rotate and flip`.
- Tests: `image: straighten rotates clockwise and fills the corners` (pixels on both sides of a rotated border, plus three corners), `image: straighten then rotate and flip`.

## Adjust

`clip.adjust` sets `brightness`, `contrast`, `saturation` and `warmth`, each in −1..1, on photos and videos. 0 or absent is neutral, and a neutral adjust keeps video passthrough.
- **One matrix.** `adjustMatrix(adjust)` in `@react-native-montra/core` composes the four into one row-major 4×5 color matrix on sRGB-encoded values, with offsets in 0..1. It returns `[]` when neutral. Every path applies that same matrix, so previews and outputs agree on both platforms. Alpha is never touched.
  - brightness: offset `0.25·b`.
  - contrast: scale `1 + c` about 0.5.
  - saturation: Rec. 709 luma-preserving.
  - warmth: R ×`(1 + 0.15w)`, B ×`(1 − 0.15w)`.
- **iOS:** `ColorAdjust.apply` converts linear → sRGB, applies `CIColorMatrix` and a clamp, then converts back. It runs after `Framing.apply` for images, in the transcoder's composition handler, and as the preview item's `videoComposition`.
- **Android, images:** a `ColorMatrixColorFilter` on the draw `Paint`.
- **Android, video:** a clamped 33³ `SingleColorLut` built from the matrix. `RgbMatrix` does not clamp before the encoder.
- **Android, preview:** a `ColorMatrixColorFilter` as the `TextureView` layer paint.
- **HDR:** an adjusted video is tone-mapped even with `hdr: 'keep'`, because the matrix is defined on SDR values. Media3's LUT rejects HDR, and clamping would flatten HLG highlights.
- **Image previews** render the source with only the matrix through `processImage` (`useAdjustedImage`). One render is in flight at a time, the newest wins, and every render the preview stops showing is deleted with `cache.remove`.
- **Testing colors on Android:** the frame grabber (`MediaMetadataRetriever`) ignores BT.709 tags and clips saturated colors. The hue test (`transcode: adjust matches the matrix`) therefore runs on iOS. Android video colors were checked with ffmpeg, honoring the tags.

## Orientation

`probe` on an image returns `kind: 'image'`, `durationMs 0`, `fps 0`, `videoCodec ''`, the stored `width/height`, and `uprightWidth/Height` after the EXIF orientation. `rotation` is the orientation's clockwise quarter-turns, read as **rotate, then mirror**, which is Montra's transform order:

| EXIF | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 |
|---|---|---|---|---|---|---|---|---|
| `rotation` | 0 | 0 | 180 | 180 | 90 | 90 | 270 | 270 |
| mirrored | | ✓ | | ✓ | ✓ | | ✓ | |

Android's `ExifInterface.rotationDegrees` reads mirrors the other way round (mirror, then rotate) and returns 270 for 5. Montra uses its own table on both platforms.

## Format

`output.format` defaults to `jpeg`. `auto` keeps sources that can carry transparency:
- PNG and GIF become PNG;
- WebP stays WebP, or becomes PNG where WebP can't be encoded;
- everything else becomes JPEG.

[`resolveImageOutput`](../../packages/core/src/model/image.ts) decides, from the probed MIME type and `capabilities().imageFormats`. Quality defaults to 0.85.

The plan's crop is in **upright** pixels. The output is always upright: orientation is applied to the pixels and not written back.

## Rendering

- **iOS** ([ImageProcessor.swift](../../packages/core/ios/ImageProcessor.swift)):
  - `CGImageSourceCreateThumbnailAtIndex` with `kCGImageSourceCreateThumbnailWithTransform` decodes the image upright, at `maxPixelSize = ceil(max(uprightW, uprightH) × scale)`, where `scale = output / crop`. A 48 MP source for a 1080 px output is never decoded at full size.
  - The crop is scaled into the decoded image's pixels. Then [`Framing.apply`](../../packages/core/ios/Framing.swift) applies crop, rotation, flips and scale: the same Core Image code the video transcoder uses.
  - JPEG and HEIC are composited over white. They have no alpha, and transparent pixels would turn black.
  - Rendering goes to sRGB 8-bit. Encoding uses `CGImageDestination` with `kCGImageDestinationLossyCompressionQuality` and no properties, so no metadata is copied.
- **Android** ([ImageProcessor.kt](../../packages/core/android/src/main/java/com/margelo/nitro/montra/ImageProcessor.kt)):
  - Every EXIF orientation maps an axis-aligned rect to an axis-aligned rect. So the upright crop is mapped back to a **stored-pixel region** through two of its corners.
  - `BitmapRegionDecoder` decodes only that region. `inSampleSize` is the largest power of 2 that keeps the region at least as large as the output.
  - Formats the region decoder does not read (GIF, whose first frame is used) are decoded whole by `BitmapFactory` at the same sample size, then cut to the region.
  - One `Matrix` (built with `setPolyToPoly` from three mapped corners) applies orientation, rotation, flips and the final scale, with bilinear filtering. JPEG and HEIC are drawn over white.
  - Encoding uses `Bitmap.compress` for JPEG, PNG and WebP (`WEBP_LOSSY` on API 30+), and `androidx.heifwriter` for HEIC. Only pixels are written, so there is no metadata.

Files are written to `<cache>/montra/tmp` (Android: `<noBackupFilesDir>/montra/tmp`), then moved to `<cache>/montra/exports`. The temp file is removed on every path.

## Formats and capabilities

`capabilities().imageFormats`:

| Format | iOS | Android |
|---|---|---|
| `jpeg`, `png` | always | always |
| `heic` | when `CGImageDestinationCopyTypeIdentifiers` lists `public.heic` | API 29+ with an HEVC encoder |
| `webp` | never (ImageIO cannot encode it) | always |

`androidx.heifwriter` 1.2 declares minSdk 29 while Montra supports 24. The library manifest uses `tools:overrideLibrary="androidx.heifwriter"`, and HEIC is only offered from API 29, so the class is never used below its floor.

## Errors

- A missing file gives `SOURCE_NOT_FOUND`.
- Unreadable pixels give `UNSUPPORTED_FORMAT`.
- A format the device cannot encode gives `UNSUPPORTED_OUTPUT_FORMAT`.
- An encoder failure gives `ENCODER_FAILED`.
- Android maps `OutOfMemoryError` to `INSUFFICIENT_STORAGE`.
- `output.maxFileSize` is a loop in TS (`processImage`): each too-big file is removed and `nextImageAttempt` picks the next encode (quality −0.15 down to 0.5 for lossy formats, then scale × min(0.9, 0.95·√(limit/size)), since bytes grow with pixels). At most 8 encodes, then `FILE_TOO_LARGE`.

## Tests

- **Unit** ([image.test.ts](../../packages/core/src/__tests__/image.test.ts)): project shape, validation, odd sizes, no upscale, defaults.
- **Device** ([image.harness.ts](../../example/__tests__/image.harness.ts)), on both platforms:
  - Outputs are JPEGs read back with `quadrantsOfFile` against `transformQuadrants`, the same method as the video tests.
  - EXIF fixtures (`img_quadrants_exif5/6.jpg`) are the plain quadrant JPEG with a minimal EXIF APP1 segment written by `scripts/fixtures.mjs`.
  - Image fixtures are verified with `sips`, because ffprobe ignores EXIF orientation and reports HEIC grid tiles.
  - Odd sources (`image: odd sources`): a 1×1 PNG, a 12000×1500 panorama, a 16-bit PNG, a grayscale JPEG, a progressive JPEG, an animated GIF and a WebP with alpha.
