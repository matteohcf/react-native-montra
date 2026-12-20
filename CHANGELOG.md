# Changelog

## Unreleased

- Android probe: anamorphic video (non-square pixels, e.g. 1440×1080 shown at 16:9) reported its stored width, so the editor and exports squeezed it to 4:3. The width is now the display width, as on iOS.
- Android trim of an anamorphic video failed with "Transcoding is required … but MP4 edit list trimming is enabled". Media3 has to re-encode such a track; the trim now retries as a re-encode.

## 0.1.4

- Probe: H.264 in the High 10, High 4:2:2 and High 4:4:4 profiles (some cameras, screen recorders, lossless encodes) fails with "no decoder for h264 High 10 on this device" and the like. On iOS such a file used to pass the probe and then show black frames; on Android it failed at the first frame.
- Android probe: audio is checked by codec, not by sample rate, so a video with 96 kHz AAC is no longer turned down. An unrecognized video codec is named as such instead of "video/unknown".
- Codec names: H.263 reads `h263` on Android (was `3gpp`) and Motion JPEG reads `mjpeg` on iOS (was `jpeg`).
- Android in landscape: the navigation bar sat over the Save button, the end of the timeline and the export sheet, because only the top and bottom safe-area insets were applied. Editors, the cropper and the export sheet now keep clear of side insets too.
- While an export or save sheet was up, a screen reader could still reach the editor behind it, including Cancel and Undo. The editor is now hidden from screen readers until the sheet closes.
- Italian and French: the close button and Undo had the same label ("Annulla", "Annuler"), so a screen reader could not tell them apart. Undo now reads "Annulla modifica" and "Annuler la modification".
- At the largest system text sizes the Save label overflowed its button and the tool labels ran into each other. Text now grows up to 1.3× by default; the new `maxFontScale` theme token changes the cap (0 removes it).
- Closing an editor while a tool was open asked "Discard your edits?" even when nothing had changed. It now asks only when there is something to lose.
- iOS export: an edited video kept to its full length failed with "cannot read media … -11841" when its duration was not a whole millisecond and rounded up (a 254-frame iPhone clip, 8466.67 ms). The export now ends at the file's own duration.
- Android carousel: the accessibility tree listed the thumbnails last to first, so a screen reader stepped through them backwards. Each one now sits at its own layout position, which keeps that order the one shown, before and after a reorder.
- Carousel in a right-to-left layout: the strip ran left to right while the Previous and Next arrows were mirrored, so Next moved the selection the wrong way and the strip sat at the far edge. The strip and its arrows now run left to right in every direction, like the timeline.
- Trim in a right-to-left layout: Start sat on the right and End on the left, opposite their handles on the timeline. The row now runs left to right like the timeline.
- Format in a right-to-left layout: the quality arrows sat mirrored and pointed at the value instead of away from it. They keep less on the left and more on the right.
- Android: a camera DNG (an iPhone ProRAW photo) showed sideways in the photo editor, the crop tool and the carousel strip; the saved file was upright. Images Android's viewer cannot orient are now shown through the export path.

## 0.1.3

- Android export: audio below 32 kHz (8 kHz AMR, AAC mono 8k) is resampled to 44.1 kHz, so the encoder no longer adds up to 0.3 s at the end of the clip.
- Probe: a video the phone has no decoder for (an iPhone ProRes clip on Android) fails with "no decoder for video/… on this device" instead of a null pointer message. On iOS every ProRes flavor reports `prores`, not its FourCC, and a track iOS cannot decode (ProRes on the simulator) fails at probe instead of at the first frame.
- Adjust and Straighten: a drag whose first move left the value unchanged no longer slips past the history, so Undo lights up and closing the editor asks before dropping the edit.
- Crop: with few aspect ratios the chips share the row evenly instead of sitting at its far ends.
- Carousel: reordering is smooth. The thumbnails making room no longer crawl behind the finger, the lifted one stays on top on Android, and a drop no longer flashes the strip one slot off for a frame. Screen readers read the items in the order shown.
- Carousel: the strip's thumbnails show filters and Adjust, not only the framing.
- `createAdjustTool`, `createFiltersTool`, `createSpeedTool` and `createFormatTool` choose which sliders, filters, speeds and formats a tool offers.
- Videos that play faster than 60 fps (a 120 fps source, or 30 fps at 4x) export at 60 fps unless `maxFrameRate` says otherwise, with the bitrate scaled to the frames kept. A 4K120 clip at 2x came out as 240 fps H.264, beyond what most phones can play.
- Android: `maxFrameRate` holds on sped-up clips; the output had the cap times the speed.
- Saving an edited 8K video failed on Android: a re-encoded video now stops at 3840 px unless `maxDimension` asks for more.
- Android: 8K video showed no timeline thumbnails on phones whose software HEVC decoder stops below 8K.
- iOS: a full size photo from a recent iPhone, held upright (a rotated grid HEIC), saved with its tiles scrambled.
- iOS: HDR video is shown tone-mapped in the preview, like the default export. It looked blown out, and the first adjustment changed its brightness.
- Docs: on Android 12+ the system can raise a low `videoBitrate` to its quality floor; `maxFileSize` still holds.
- Example: Gallery screen to edit the latest library photos and videos; harness runs on a USB Android phone (`scripts/native-test.sh android-device`).

## 0.1.2

- iOS: the preview stops playing when its view leaves the screen. A hidden player kept running while a tool (crop) replaced the stage, so the playhead jumped, and its audio went on after save until the app closed.

## 0.1.1

- **Android works when installed from npm.** 0.1.0 shipped without `android/src` (the native engine and preview), so Android apps failed at start with "HybridObject Engine has not yet been registered". CI now checks that every source file is in the package.
- Expo plugin: no longer writes its floors into apps that leave them unset. It lowered Expo SDK 58's defaults (compileSdk 37, iOS 16.4), and the Expo modules then failed to build or link.
- Released from CI through npm trusted publishing, with provenance.
- `yarn smoke:published ios|android` runs the Expo smoke on the packages installed from npm.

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
