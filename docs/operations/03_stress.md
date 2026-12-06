# Heavy-media stress

`yarn stress:ios` / `yarn stress:android` run [stress.harness.tsx](../../example/__tests__/stress.harness.tsx) against media people actually pick:
- long video;
- 4K60 HEVC;
- HDR10;
- rotated 4K;
- variable frame rate;
- a 48 MP PNG.

The suite stays out of `yarn ci`.

## Running

- `scripts/heavy-fixtures.mjs` generates the set into `fixtures/heavy/` (git-ignored, about 0.44 GB, about 3 min). It refuses to generate under 39 GB free.
- `scripts/stress.sh` serves `fixtures/heavy/` and runs the suite. It prints one line per case with its duration. Extra arguments go to the harness, e.g. `-t hdr`.
- At exit, it deletes the device copies and exports, because the emulator's `/data` is only a few GB.
- `scripts/stress.sh <platform> --clean` also deletes `fixtures/heavy/`. Run it at the end of the session.

| Fixture | Content |
|---|---|
| `h264_720p30_30min.mp4` | 30 min, 0.8 Mb/s, GOP 2 s |
| `hevc_2160p60_30s.mp4` | 4K60 HEVC, 25 Mb/s |
| `hevc_hdr10_2160p_10s.mov` | 4K HDR10 (PQ, BT.2020, 10-bit) |
| `h264_2160p30_rot90_20s.mp4` | 4K quadrants with rotation metadata |
| `h264_1080p_vfr_2min.mp4` | 60 fps and 15 fps every 5 s |
| `img_8000x6000.png` | noise and gradients |

## Results

Measured on 2026-12-05 on the iPhone 17 Pro simulator (iOS 26.2) and the Medium_Phone emulator (API 36, arm64).

Both have no hardware decoder for 4K HEVC, so these times are upper bounds. Real devices are covered by [01_benchmarks.md](./01_benchmarks.md).

| Case | iOS sim | Android emu |
|---|---|---|
| probe, each file (≤ 2 s) | ≤ 139 ms | ≤ 196 ms |
| 30 thumbnails, 30 min 720p | 0.2 s | 1.9 s |
| 30 thumbnails, 4K60 HEVC | 0.2 s | 4.6 s |
| 30 thumbnails, HDR10 | 11.5 s ¹ | `UNSUPPORTED_FORMAT` in 0.1 s ² |
| 30 thumbnails, 4K rotated | 1.1 s | 12.3 s |
| 30 thumbnails, VFR 2 min | 1.5 s | 2.8 s |
| 10 s excerpt of 30 min (passthrough) | 0.06 s | 0.7 s |
| 30 min at `presets.social`, cancel at 2 % | 4.1 s | 16 s |
| 10 s of 4K60 HEVC at `presets.social` | 11.4 s | 58.5 s |
| HDR10 tonemap, 10 s 4K | 71 s | `UNSUPPORTED_FORMAT` ² |
| HDR10 keep (HEVC), 10 s 4K | 73 s | `UNSUPPORTED_FORMAT` ² |
| rotated 4K, crop 1:1 + rotate, 3 s | 0.8 s | 11 s |
| VFR, 10 s transcode | 4.5 s | 14.8 s |
| 8000×6000 PNG → 4096 JPEG (< 5 s) | 1.1 s | 0.9 s |
| editor to first thumbnail, 4K60 HEVC | 0.3 s | 2.6 s |
| editor to first thumbnail, 30 min | 0.1 s | 1.3 s |
| 20 editor mounts and unmounts, 4K | 1.8 s | 7.8 s |

¹ The Simulator's image generator cannot decode PQ. Those frames are decoded again through Core Image.
² The emulator has no 10-bit HEVC decoder. Montra fails fast with `UNSUPPORTED_FORMAT`.

## Found and fixed

- **iOS: HDR10 thumbnails failed on every frame** (Simulator). Frames the image generator cannot decode are retried through an `AVVideoComposition`. Test: `hdr: pq thumbnails`.
- **Android: thumbnails hung forever** when no decoder supports the stream (10-bit HEVC on the emulator). A `MediaCodecList` check runs first, matching the codec and profile but not the level. Each frame also has a 30 s timeout. Test: `hdr: pq thumbnails`.
- **Android: exports were lost when the system cleared caches** under low storage (`DeviceStorageMonitorService.freeStorage`). In-progress files now live in `noBackupFilesDir`. Test: `transcode: survives a cache purge`.
- **Android: the thumbnail writer** now re-creates its directory before writing, so a purged directory cannot fail a call.
- **Android: the filmstrip** uses a keyframe that lies within half the thumbnail spacing. VFR, 30 thumbnails: 9.3 s → 3.2 s. The accuracy guard is the test `thumbnails: spread frames stay within half the spacing`.

## Review focus coverage

- **Re-render cost:** covered by `perf: shell renders on time update` in `editors.harness.tsx`, added in Plan 8. `useToolState`'s store is memoized, checked.
- **Scrubbing 4K60 HEVC:** not measured here. The harness cannot drive a scrub gesture at frame rate, so it is out of scope; check it by hand on a device.
- **Leaks:** `stress: remount x20` mounts the editor 20 times, waits until the thumbnail cache is still for 3 s, and checks that one more mount adds nothing (one filmstrip, not twenty) and that no export or temp file is left. There is no player count to assert on.

## Known limits

- **4K thumbnails on the emulator**, rotated 4K H.264 with a 2 s GOP: about 0.4 s per frame. Requested times are 0.67 s apart, so a keyframe rarely falls in the window, and each frame decodes from the previous keyframe in software.
- **Bitrate at 60 fps on the iOS Simulator:** 4K60 → `presets.social` lands at about 14 Mb/s, and 720p60 at 1 Mb/s lands at 6.5 Mb/s. The frame count is right. The same reader → composition → writer pipeline on macOS VideoToolbox stays within 5 %. `kVTCompressionPropertyKey_DataRateLimits` is not accepted by `AVAssetWriterInput`, which throws. The stress suite checks this bitrate on Android only; real devices belong in `01_benchmarks.md`.
- **HDR on simulators** runs in software, at about 0.15× real time. Real-device numbers belong in `01_benchmarks.md`.
