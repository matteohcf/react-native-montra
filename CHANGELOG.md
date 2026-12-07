# Changelog

## 0.1.0

First public release.

### @react-native-montra/core
- Probe, thumbnails, frame grab, cache, capabilities.
- Video export from a serializable edit project:
  - trim, crop, rotate, flip, straighten, speed 0.25× to 4×;
  - adjust and filters, mute;
  - H.264 / HEVC, HDR kept or tone-mapped;
  - passthrough when nothing needs re-encoding.
- `output.maxFileSize` for videos and photos. Videos lower the bitrate, then cap a fast source at 30 fps (`maxFrameRate`), then shrink the frame.
- `compressVideo` for upload-ready files.
- `processImage`: JPEG, PNG with alpha, HEIC, WebP, exact sizes, EXIF orientation.
- `MediaPreview`: native preview with live edits.
- Expo config plugin.
- Tested against what phones record: HDR portrait, slow motion, PCM / ALAC / AMR / Opus / AC-3 audio, MPEG-4 Part 2, WebM on Android. Files a platform cannot decode are rejected with `UNSUPPORTED_FORMAT`.

### @react-native-montra/ui
- `VideoEditor`, `ImageEditor`, `ImageCropper` (rectangle or circle) and `CarouselEditor` (reorder, remove with undo).
- Tools:
  - Trim, Crop, Rotate and Straighten;
  - Adjust and Filters;
  - Speed, Sound and Cover.
- Customization:
  - every tool is a plugin;
  - theme tokens, `lightTheme`, font;
  - top bar and tool button slots, haptics;
  - 29 languages, right to left.
