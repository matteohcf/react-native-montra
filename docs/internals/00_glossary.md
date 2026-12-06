# Glossary

Shared vocabulary for code, docs and conversations. Not a feature index.

- **Edit project** — the plain, JSON-serializable description of an edit (`EditProject`). Engine and UI both speak it; drafts persist it. Versioned (`version` field) and migrated, never reinterpreted silently.
- **Clip** — one source plus its trim and transform. v1 projects have exactly one; multi-clip timelines extend the array later.
- **Layer** — something drawn over the video (text, sticker, filter). Always empty in v1; the field exists so adding layers is not a breaking change.
- **Transform** — crop, rotation (90° steps) and flips applied to a clip.
- **Upright space** — the source as the user sees it, after its rotation metadata is applied. Crop rectangles and all geometry are expressed here, normalized to 0..1, so they mean the same thing on both platforms and at any resolution.
- **Probe** — reading a source's facts (`MediaInfo`): duration, encoded and upright size, rotation, codec, audio, HDR.
- **Passthrough** — exporting without re-encoding the video (trim/mute only, output limits already satisfied). Fast and lossless.
- **Transcode** — exporting with decode → effects → encode. Needed for crop, rotate, resize, bitrate or codec changes.
- **Export session** — a native object owning one export: progress, cancel, result. Sessions run through a global queue (one at a time by default).
- **Thumbnail / filmstrip** — small frames used by the trimmer UI; cached on disk. Tolerates ±1 frame.
- **Cover** — the frame chosen as the poster image; extracted exactly (`frameAt`).
- **Fixture** — a media file in the test set (`fixtures/manifest.json`), generated locally, never committed.
- **Harness test** — a test that runs inside the example app on a simulator/emulator against the real native engine (React Native Harness).
- **Host app** — any app that installs Montra.
