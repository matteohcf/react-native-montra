# Errors

Every failure a host app can see is a `MontraError` with a stable `code` ([`errors.ts`](../../packages/core/src/errors.ts)). Apps switch on `code`; `message` is for humans and logs and may change.

## Crossing the native boundary

Nitro only carries a message string across the bridge. Native code therefore encodes the code into the message:

```
montra/<CODE>: <human message>
```

- iOS: `throw montraError(.unsupportedFormat, "no video track")` (`MontraError.swift`).
- Android: `throw MontraException(UNSUPPORTED_FORMAT, "no video track")` (`MontraException.kt`).
- TS: every public wrapper catches and rethrows through `fromNative`, which parses the prefix. A message without the prefix (a crash in a dependency, an unexpected exception) becomes `UNKNOWN` with the original text in `nativeMessage`.

Rules:

- Native code only throws codes that exist in `MONTRA_ERROR_CODES`. Adding a code means adding it in TS, Swift and Kotlin together.
- Native entry points wrap anything a platform framework throws in the code that fits the operation (`UNSUPPORTED_FORMAT` for probe, `ENCODER_FAILED` for export), keeping errors that already carry a montra code. `UNKNOWN` should only ever mean a bug.
- Numbers that cross into native are finite and bounded (TS validates trims, clamps times to `Number.MAX_SAFE_INTEGER`): Swift traps on converting an out-of-range `Double` to an integer, which would crash the app.
- Validation errors (`INVALID_PROJECT` for an edit project, `INVALID_ARGUMENT` for other call arguments) are thrown in TS before native is called. Native trusts validated input and does not re-validate.
- Some codes are only thrown from TS and have no native twin: `BACKGROUND_INTERRUPTED`, and `FILE_TOO_LARGE` when `output.maxFileSize` cannot be met (image or video) (ask for a smaller photo, or raise the limit).
- Pick the code by what the app can do about it: `SOURCE_NOT_FOUND` (pick again), `PERMISSION_DENIED` (ask for access), `ICLOUD_DOWNLOAD_FAILED` (retry with `allowNetwork`), `UNSUPPORTED_FORMAT` (tell the user the file cannot be used).
