import { engine } from './engine';
import { fromNative, MontraError } from './errors';
import { probe } from './probe';
import type { Thumbnail } from './specs/Engine.nitro';

export type ThumbnailOptions = {
  // Longest side of each thumbnail, in pixels.
  maxSize: number;
} & ({ count: number; timesMs?: never } | { timesMs: number[]; count?: never });

export async function thumbnails(
  uri: string,
  options: ThumbnailOptions,
  onThumbnail?: (thumbnail: Thumbnail) => void,
): Promise<Thumbnail[]> {
  assertMaxSize(options.maxSize);
  let times = options.timesMs;
  if (!times) {
    const count = options.count ?? 0;
    if (!Number.isInteger(count) || count < 1)
      throw new MontraError('INVALID_ARGUMENT', `count must be a positive integer, got ${count}`);
    const { durationMs } = await probe(uri);
    times = Array.from({ length: count }, (_, i) => Math.round((i * durationMs) / count));
  }
  if (times.some((t) => !Number.isFinite(t) || t < 0))
    throw new MontraError('INVALID_ARGUMENT', 'timesMs must be finite and >= 0');
  try {
    return await engine.thumbnails(
      uri,
      times.map(toNativeTime),
      Math.round(options.maxSize),
      onThumbnail ?? (() => {}),
    );
  } catch (e) {
    throw fromNative(e);
  }
}

export async function frameAt(uri: string, timeMs: number, options: { maxSize: number }): Promise<Thumbnail> {
  assertMaxSize(options.maxSize);
  if (!Number.isFinite(timeMs) || timeMs < 0)
    throw new MontraError('INVALID_ARGUMENT', 'timeMs must be >= 0');
  try {
    return await engine.frameAt(uri, toNativeTime(timeMs), Math.round(options.maxSize));
  } catch (e) {
    throw fromNative(e);
  }
}

// Native clamps past-the-end times to the last frame, but converts to 64-bit integers first: keep values
// in a range every platform converts without overflow.
const toNativeTime = (t: number) => Math.min(t, Number.MAX_SAFE_INTEGER);

function assertMaxSize(maxSize: number) {
  if (!Number.isFinite(maxSize) || maxSize < 16 || maxSize > 8192)
    throw new MontraError('INVALID_ARGUMENT', `maxSize must be between 16 and 8192, got ${maxSize}`);
}
