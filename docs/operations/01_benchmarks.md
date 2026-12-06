# Benchmarks

`yarn bench:ios` / `yarn bench:android` run [`benchmark.harness.ts`](../../example/__tests__/benchmark.harness.ts) and print one line per case. The cases are not part of `yarn test:native:*` or `yarn ci`; the suite skips them unless `MONTRA_BENCH=1` (set by `scripts/bench.sh`). Run the regular native suite once first so the fixtures are already on the device, then the timings exclude downloads. Raw Jest JSON lands in `.superpowers/bench-<platform>.json`.

| Case | What it measures |
| --- | --- |
| passthrough trim 10 s 1080p | `h264_1080p30_10s.mp4`, trim 0.5–10 s, no re-encode |
| transcode 10 s 1080p h264 | full clip, crop 0.99 → 1900×1068 H.264 at the source-derived bitrate |
| transcode 10 s 1080p social | crop 0.9 centred + `presets.social` (≤1920 px, 4.5 Mb/s H.264) |
| 10 thumbnails of 10 min, cold | `h264_360p_10min.mp4`, 10 evenly spaced, 200 px, thumbnail cache cleared |

## Baselines

Simulator and emulator numbers only: they show regressions between commits on the same machine, not what a phone does. Simulators use the Mac's hardware encoders; the Android emulator uses software codecs (`c2.android.avc.encoder`), so its transcodes run near real time. Real-device numbers are welcome as contributions.

Recorded 2026-12-05 at commit `3655e28`, best of two runs, host Apple M3.

| Case | iOS 26.2 simulator, iPhone 17 Pro | Android emulator API 37 arm64 (Medium_Phone) |
| --- | --- | --- |
| passthrough trim 10 s 1080p | 152 ms | 1353 ms |
| transcode 10 s 1080p h264 | 2571 ms | 10831 ms |
| transcode 10 s 1080p social | 2011 ms | 9983 ms |
| 10 thumbnails of 10 min, cold | 31 ms | 2468 ms |

When a change moves a number by more than about 20 %, rerun twice to rule out noise, then record the new baseline here with date, commit and machine.
