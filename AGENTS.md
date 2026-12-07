# Montra

Montra is a React Native library for editing video and photos before they are published, the way social apps do it: trim, crop, rotate, flip, cover frame, mute, compress. It is a headless engine (`@react-native-montra/core`) on the platforms' own media stacks (AVFoundation on iOS, Media3 on Android) through Nitro Modules, plus fully replaceable UI building blocks (`@react-native-montra/ui`, later).

The repo is private for now and will be released as MIT open source. Most of the code is written by agents, so this file and `docs/` are how decisions survive between sessions. Read them before changing code.

## What makes Montra special

These are the things we never trade away.

### 1. Reliability first

No native crash may reach the app. Every failure surfaces as a `MontraError` with a stable `code`. Real-world media is hostile (HDR, VFR, rotation metadata, no audio, truncated files, 8K, iCloud-only assets): if it can arrive from a phone's gallery, it must either work or fail with a typed error. Performance work that regresses a reliability test is rejected.

### 2. Performance without compromise

Hardware encoders, no re-encode when the edit allows it, no JS on hot paths (gestures run in worklets, frames never cross the JS bridge). Performance targets are baselines that later optimization loops keep raising.

### 3. Customizable to the core

Nothing is a closed native modal. The engine is headless and driven by a plain serializable `EditProject`. UI pieces are built only from public hooks, so any app can restyle or rebuild them.

### 4. Two platforms, one behavior

iOS and Android ship together and produce the same result for the same `EditProject`. The preview must frame exactly what the export produces.

### 5. Lean

No FFmpeg, no GPL/LGPL code, no heavy mandatory dependencies. Library files live only under `<app cache>/montra/` and temp files are always cleaned up.

## A note on taste

Prefer the smallest model that makes correct behavior unsurprising. Do not add machinery because it looks impressive; do not preserve complexity because it already exists. "Measure twice, cut once" and "YAGNI" both apply. The owner's preferences override anything here.

## Terminology

**you** = the agent reading this. **owner** = the maintainer. **app** / **host app** = an app that installs Montra. Domain terms (edit project, upright space, passthrough, export session…): [00_glossary.md](docs/internals/00_glossary.md).

## Ways to hurt yourself

1. **Fixing one platform.** A change that touches behavior needs Swift *and* Kotlin, plus a harness test that runs on both. A feature that works on the simulator you tried is not done.
2. **Bypassing the edit model.** Native code receives only validated input from the TS layer. Geometry (crop/rotate/flip → output size) has one source of truth in TS; never re-derive it differently per platform.
3. **Leaking files.** Anything the library writes goes under `<app cache>/montra/{thumbs,tmp,exports}`. Temp files are removed on success, failure, and cancel.
4. **Duplicate React Native / Nitro copies.** Workspace packages keep their own devDependencies. `example/metro.config.js` disables hierarchical lookup so the app bundles one copy; don't undo it, and add native deps of the example to `example/package.json`.
5. **Filling the dev Mac.** Keep at least ~50 GB free. Install only the simulator/emulator images a test actually needs; delete throwaway apps and matrix builds when done.
6. **Acting outside the repo.** No npm publish, release tag, push to `main` or merge without the owner. Never commit in other projects.

## Hit every surface

Before calling a change done, walk this list and say which entries applied:

- **Spec** `packages/core/src/specs/*.nitro.ts` changed → `yarn nitrogen` run and generated files committed.
- **iOS** Swift implementation and **Android** Kotlin implementation.
- **TS layer**: validation in `src/model`, native errors mapped with `fromNative`.
- **Tests**: pure logic in Jest; native behavior in harness tests on iOS *and* Android.
- **Example app** still builds and shows the feature.
- **Docs**: does this make anything in `docs/` or this file inaccurate? Fix it (see [Documentation](#documentation)).

## Verifying

- `yarn lint`, `yarn typecheck`, `yarn test` for TS.
- Native behavior: harness tests on simulator and emulator (see [00_development.md](docs/operations/00_development.md)).
- `yarn ci` is the local CI and must be green before handing work back.
- Proof is real output you read, not "should work".

## Documentation

Most code changes need no doc change. Agents can read the code.

- `docs/internals/` holds decisions and their reasons, constraints that cross the TS/native boundary or both platforms, and traps that are hard to see in the source. Before adding a paragraph, ask what a maintainer would get wrong without it.
- Do not list fields, methods or constants, narrate control flow, or keep file catalogs. Types, tests and code already record them, and copies drift.
- A local reason goes in a short code comment. Cross-boundary reasoning goes in an internals doc. Link to source instead of copying it.
- When a documented decision changes, rewrite the affected text. Don't append a second account.
- `docs/operations/` holds runbooks (setup, testing, releasing). `docs/user/` (later) explains the public API to app developers.
- Design records and implementation plans live in `docs/superpowers/`, which is local and untracked. When a plan lands, durable decisions from it move into `docs/internals/`.

## Git

- One branch per plan (`feat/plan-N-…`), conventional commits (`feat(core): …`), one commit per task.
- No AI attribution in commits.
- Push/merge only after the owner reviews the plan's work.

## Where code lives

- `packages/core` — `@react-native-montra/core`: Nitro specs (`src/specs`), TS API and edit model (`src/`), Swift (`ios/`), Kotlin (`android/src/main/java/com/margelo/nitro/montra/`), generated bindings (`nitrogen/generated`, never edit by hand).
- `example/` — RN app used for manual checks and as the host for harness tests.
- `scripts/` — local CI and fixture tooling. `fixtures/` — media test set (generated files are gitignored).

### Internal docs by area

Read the matching doc before changing code in that area.

| Area | Read first |
| --- | --- |
| Vocabulary | [00_glossary.md](docs/internals/00_glossary.md) |
| Architecture & key decisions | [01_architecture.md](docs/internals/01_architecture.md) |
| Native engines, source URIs, probe | [02_native-engine.md](docs/internals/02_native-engine.md) |
| Error codes, native error convention | [03_errors.md](docs/internals/03_errors.md) |
| Export, passthrough, queue, temp files | [04_export.md](docs/internals/04_export.md) |
| Test layers, fixtures, what deserves a test | [05_testing.md](docs/internals/05_testing.md) |
| Preview view, layout math, screenshot tests | [06_preview.md](docs/internals/06_preview.md) |
| Images: orientation, downsampling, formats | [07_images.md](docs/internals/07_images.md) |
| Cache: layout, budget, eviction, sweeps | [08_cache.md](docs/internals/08_cache.md) |
| UI package: hooks, components, gestures, customization | [09_ui.md](docs/internals/09_ui.md) |
| Dev setup, builds, tests | [00_development.md](docs/operations/00_development.md) |
| Performance baselines | [01_benchmarks.md](docs/operations/01_benchmarks.md) |
| Supported versions, Expo plugin, `yarn ci:matrix` | [02_compatibility.md](docs/operations/02_compatibility.md) |
| Heavy media, `yarn stress:ios\|android` | [03_stress.md](docs/operations/03_stress.md) |
