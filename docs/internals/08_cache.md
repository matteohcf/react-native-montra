# Cache

Montra writes files only under `<app cache>/montra` (`engine.cacheDirectory`):

| Directory | Contents | Who deletes it |
|---|---|---|
| `thumbs/<source key>/` | Thumbnail and `frameAt` JPEGs | The budget and age limits (below), or `cache.clear('thumbs')` |
| `tmp/` | Partial exports and images | The operation itself on success, failure and cancel; a sweep when the process starts |
| `exports/` | Finished exports and images | **The app.** Also `cache.clear('exports')`, or `exportsMaxAgeMs` if the app opts in |

Each platform has one `CacheStore` (iOS [CacheStore.swift](../../packages/core/ios/CacheStore.swift), Android [CacheStore.kt](../../packages/core/android/src/main/java/com/margelo/nitro/montra/CacheStore.kt)). Its counterpart in TS is [`cache`](../../packages/core/src/cache.ts).

## API

```ts
await cache.size();        // { thumbs, exports, tmp, total } in bytes
await cache.clear();       // 'all' (thumbs + exports) by default; or 'thumbs' / 'exports'
await cache.remove(uri);   // one file Montra wrote; URIs outside the cache are refused (INVALID_ARGUMENT)
await cache.configure({ maxBytes: 50e6, maxAgeMs: 3 * 864e5, exportsMaxAgeMs: 864e5 });
```

- `configure` merges what you pass with the defaults and with earlier calls **in the same JS context**, then applies the limits right away. After a JS reload, the merge starts from the defaults again, so pass the full config at startup. The defaults are `maxBytes` 100 MB, `maxAgeMs` 7 days, and `exportsMaxAgeMs` 0 (exports are kept).
- Invalid values are rejected in TS with `INVALID_ARGUMENT`.
- The limits live in native memory, so apps call `configure` once at startup.
- `clear` never touches `tmp`, because running exports write there. It also skips the directories of running thumbnail calls; those are cleared by the next `clear` or by eviction. Clearing `exports` while an export runs is safe: the export is still in `tmp` and moves into `exports` only when it is finished.

## Thumbnail budget

- **Recency is the file's modification time.** A cache hit sets it to now. There is no index file, so nothing can drift out of sync with the disk or be corrupted by a crash.
- **Eviction runs after every thumbnail call that wrote files, and on `configure`.** Pure cache hits skip it, so they never walk the whole cache. Eviction:
  1. Delete thumbnails older than `maxAgeMs`.
  2. Delete the least recently used ones until the total fits `maxBytes`.
  3. Remove empty source directories.
- **Running calls are protected.** Every `thumbnails`/`frameAt` call marks its source directory as in use before it creates it, and eviction skips directories in use. Eviction holds the same lock for its whole walk, so a call that starts meanwhile waits until eviction ends instead of losing its directory. A call never loses the files it is about to return, even when `maxBytes` is smaller than one batch or two calls run at once. A busy directory can therefore exceed the budget until its call ends.
- **No in-memory pixel cache.** Thumbnails are returned as file URIs, and the app's image component caches the decoded pixels. A disk hit costs a directory listing and a header read, well under 50 ms.

## Sweeps

- **`tmp`** is swept once per process, when the engine is created, on a background thread. Only files older than that moment are deleted, so an export started right after launch keeps its partial file. Doing it once matters too: a JS reload creates the engine again while an export may still be writing in `tmp`.
- **`exports`** older than `exportsMaxAgeMs` are deleted whenever `configure` runs. This is a global limit rather than a per-export option, so no deadline has to be stored anywhere.

## Tests

[cache.harness.ts](../../example/__tests__/cache.harness.ts) runs on both platforms. It covers:
- sizes, and the size after a clear;
- clearing exports, including while an export runs;
- a tiny budget, where the current batch survives;
- concurrent calls under a tiny budget;
- a clear during a thumbnail call;
- a hit refreshing recency (it waits more than a second between steps, because some file systems store modification times to the second);
- the age limits.

Each test restores the default limits, so the other suites see a normal cache. The unit tests ([cache.test.ts](../../packages/core/src/__tests__/cache.test.ts)) cover validation and merging.
