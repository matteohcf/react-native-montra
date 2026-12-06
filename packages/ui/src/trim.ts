export type TrimRange = { startMs: number; endMs: number };

export function trimToPixels(
  trim: TrimRange,
  durationMs: number,
  width: number,
): { start: number; end: number } {
  'worklet';
  if (!(durationMs > 0)) return { start: 0, end: 0 };
  return { start: (trim.startMs / durationMs) * width, end: (trim.endMs / durationMs) * width };
}

// Handles never cross and keep at least minMs apart (or the whole media, if it is shorter).
export function moveTrimHandle(
  trim: TrimRange,
  handle: 'start' | 'end',
  deltaPx: number,
  opts: {
    durationMs: number;
    width: number;
    minMs: number;
    maxMs?: number;
    // The ms the width covers (a zoomed timeline); default durationMs.
    spanMs?: number;
    // The handles stay inside this range (the visible window); default the whole source.
    boundsMs?: TrimRange;
  },
): TrimRange {
  'worklet';
  const { durationMs, width } = opts;
  if (!(durationMs > 0) || !(width > 0)) return trim;
  const minMs = Math.min(opts.minMs, durationMs);
  const maxMs = opts.maxMs ?? durationMs;
  const lo = Math.max(0, opts.boundsMs?.startMs ?? 0);
  const hi = Math.min(durationMs, opts.boundsMs?.endMs ?? durationMs);
  const deltaMs = (deltaPx / width) * (opts.spanMs ?? durationMs);
  if (handle === 'start') {
    const startMs = Math.min(Math.max(trim.startMs + deltaMs, lo, trim.endMs - maxMs), trim.endMs - minMs);
    return { startMs: Math.round(Math.max(0, startMs)), endMs: trim.endMs };
  }
  const endMs = Math.max(Math.min(trim.endMs + deltaMs, hi, trim.startMs + maxMs), trim.startMs + minMs);
  return { startMs: trim.startMs, endMs: Math.round(Math.min(durationMs, endMs)) };
}

// One accessibility increment/decrement of a handle, with the same limits as dragging.
export function stepTrim(
  trim: TrimRange,
  handle: 'start' | 'end',
  action: 'increment' | 'decrement',
  opts: { durationMs: number; minMs: number; maxMs?: number; stepMs: number },
): TrimRange {
  const delta = action === 'increment' ? opts.stepMs : -opts.stepMs;
  // Pixels equal milliseconds when width = duration.
  return moveTrimHandle(trim, handle, delta, {
    durationMs: opts.durationMs,
    width: opts.durationMs,
    minMs: opts.minMs,
    maxMs: opts.maxMs,
  });
}

// The trim a source longer than maxMs opens with: its first maxMs.
export function initialTrim(durationMs: number, maxMs: number | undefined): TrimRange | undefined {
  if (maxMs === undefined || durationMs <= maxMs) return undefined;
  return { startMs: 0, endMs: maxMs };
}

// Thumbnails that tile the strip at the video's own aspect, so the count depends on width, never on duration.
export function thumbnailCount(widthPx: number, frameAspect: number, heightPx: number): number {
  const frame = heightPx * frameAspect;
  if (!(frame > 0) || !(widthPx > 0)) return 1;
  return Math.min(30, Math.max(1, Math.ceil(widthPx / frame)));
}

// The visible part of a zoomed timeline: at least windowMs (more if the selection is longer), inside the source,
// containing the selection. The start snaps to quarter windows, so small trim changes keep the window (and its
// thumbnails) where it is.
export function timelineWindow(trim: TrimRange, durationMs: number, windowMs: number): TrimRange {
  'worklet';
  const length = Math.min(durationMs, Math.max(windowMs, Math.ceil((trim.endMs - trim.startMs) * 1.25)));
  const step = length / 4;
  const ideal = (trim.startMs + trim.endMs) / 2 - length / 2;
  let startMs = Math.min(Math.round(ideal / step) * step, trim.startMs);
  startMs = Math.max(startMs, trim.endMs - length);
  startMs = Math.round(Math.min(Math.max(startMs, 0), durationMs - length));
  return { startMs, endMs: Math.min(startMs + length, durationMs) };
}

// Moves the whole selection, keeping its length.
export function shiftTrim(trim: TrimRange, deltaMs: number, durationMs: number): TrimRange {
  'worklet';
  const length = trim.endMs - trim.startMs;
  const startMs = Math.round(Math.min(Math.max(trim.startMs + deltaMs, 0), durationMs - length));
  return { startMs, endMs: Math.min(startMs + length, durationMs) };
}

// A source much longer than its maximum selection gets a zoomed timeline showing twice the maximum.
export function defaultWindowMs(durationMs: number, maxDurationMs: number | undefined): number | undefined {
  if (maxDurationMs === undefined || 2 * maxDurationMs >= durationMs) return undefined;
  return 2 * maxDurationMs;
}

export function formatTime(ms: number, tenths = false): string {
  'worklet';
  const total = Math.max(0, ms) / 1000;
  const minutes = Math.floor(total / 60);
  const seconds = total - minutes * 60;
  const s = tenths ? seconds.toFixed(1).padStart(4, '0') : String(Math.floor(seconds)).padStart(2, '0');
  return `${minutes}:${s}`;
}
