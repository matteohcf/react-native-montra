import type { MediaInfo, NormalizedRect, Transform } from '@react-native-montra/core';

export type Rect = NormalizedRect;
export type CropHandle = 'move' | 'tl' | 'tr' | 'bl' | 'br' | 't' | 'b' | 'l' | 'r';
type Orientation = Pick<Transform, 'rotation' | 'flipH' | 'flipV'>;

// The crop is stored in upright source space; the user drags it on the preview, which shows the frame rotated
// and flipped. "Display space" is that preview frame, normalized to 0..1. Same order as export: rotate, then flip.
export function toDisplayRect(rect: Rect, t: Orientation): Rect {
  'worklet';
  let r = rect;
  for (let i = 0; i < t.rotation / 90; i++)
    r = { x: 1 - r.y - r.height, y: r.x, width: r.height, height: r.width };
  if (t.flipH) r = { ...r, x: 1 - r.x - r.width };
  if (t.flipV) r = { ...r, y: 1 - r.y - r.height };
  return r;
}

export function fromDisplayRect(rect: Rect, t: Orientation): Rect {
  'worklet';
  let r = rect;
  if (t.flipV) r = { ...r, y: 1 - r.y - r.height };
  if (t.flipH) r = { ...r, x: 1 - r.x - r.width };
  for (let i = 0; i < t.rotation / 90; i++)
    r = { x: r.y, y: 1 - r.x - r.width, width: r.height, height: r.width };
  return r;
}

const clamp = (v: number, min: number, max: number) => {
  'worklet';
  return Math.min(Math.max(v, min), max);
};

// Largest rect with output aspect `aspect` (width / height in pixels), centred in `rect`.
// displayAspect is the preview frame's pixel aspect, so normalized width / height = aspect / displayAspect.
export function fitAspect(rect: Rect, aspect: number, displayAspect: number): Rect {
  'worklet';
  const k = aspect / displayAspect;
  const width = rect.width / rect.height > k ? rect.height * k : rect.width;
  const height = width / k;
  return { x: rect.x + (rect.width - width) / 2, y: rect.y + (rect.height - height) / 2, width, height };
}

// Moves or resizes the crop in display space. With `aspect`, the output aspect stays locked; the frame never
// leaves 0..1 and never gets smaller than minSize on either side.
export function dragCrop(
  rect: Rect,
  handle: CropHandle,
  delta: { dx: number; dy: number },
  opts: { aspect?: number; displayAspect: number; minSize: number },
): Rect {
  'worklet';
  const { dx, dy } = delta;
  const { minSize } = opts;
  if (handle === 'move') {
    return { ...rect, x: clamp(rect.x + dx, 0, 1 - rect.width), y: clamp(rect.y + dy, 0, 1 - rect.height) };
  }
  const right = rect.x + rect.width;
  const bottom = rect.y + rect.height;

  if (opts.aspect === undefined) {
    let { x, y } = rect;
    let r = right;
    let b = bottom;
    if (handle === 'l' || handle === 'tl' || handle === 'bl') x = clamp(x + dx, 0, r - minSize);
    if (handle === 'r' || handle === 'tr' || handle === 'br') r = clamp(r + dx, x + minSize, 1);
    if (handle === 't' || handle === 'tl' || handle === 'tr') y = clamp(y + dy, 0, b - minSize);
    if (handle === 'b' || handle === 'bl' || handle === 'br') b = clamp(b + dy, y + minSize, 1);
    return { x, y, width: r - x, height: b - y };
  }

  const k = opts.aspect / opts.displayAspect;
  const minW = Math.max(minSize, minSize * k);
  const fit = (w: number, maxW: number) => {
    'worklet';
    return clamp(w, Math.min(minW, maxW), maxW);
  };

  if (handle === 'l' || handle === 'r') {
    const cy = rect.y + rect.height / 2;
    const maxW = Math.min(handle === 'r' ? 1 - rect.x : right, 2 * Math.min(cy, 1 - cy) * k);
    const width = fit(rect.width + (handle === 'r' ? dx : -dx), maxW);
    const height = width / k;
    return { x: handle === 'r' ? rect.x : right - width, y: cy - height / 2, width, height };
  }
  if (handle === 't' || handle === 'b') {
    const cx = rect.x + rect.width / 2;
    const maxW = Math.min((handle === 'b' ? 1 - rect.y : bottom) * k, 2 * Math.min(cx, 1 - cx));
    const width = fit((rect.height + (handle === 'b' ? dy : -dy)) * k, maxW);
    const height = width / k;
    return { x: cx - width / 2, y: handle === 'b' ? rect.y : bottom - height, width, height };
  }

  // Corners: the opposite corner stays put; the larger of the two drags decides the size.
  const sx = handle === 'tr' || handle === 'br' ? 1 : -1;
  const sy = handle === 'bl' || handle === 'br' ? 1 : -1;
  const ax = sx > 0 ? rect.x : right;
  const ay = sy > 0 ? rect.y : bottom;
  const fromX = rect.width + sx * dx;
  const fromY = (rect.height + sy * dy) * k;
  const wanted = Math.abs(fromX - rect.width) >= Math.abs(fromY - rect.width) ? fromX : fromY;
  const maxW = Math.min(sx > 0 ? 1 - ax : ax, (sy > 0 ? 1 - ay : ay) * k);
  const width = fit(wanted, maxW);
  const height = width / k;
  return { x: sx > 0 ? ax : ax - width, y: sy > 0 ? ay : ay - height, width, height };
}

// Two-finger pinch: scales the frame by `scale` about `focal` (display space), keeping its shape, or `aspect` when
// locked. The focal point keeps its place in the frame; the frame stays within 0..1 and above minSize.
export function scaleCrop(
  rect: Rect,
  scale: number,
  focal: { x: number; y: number },
  opts: { aspect?: number; displayAspect: number; minSize: number },
): Rect {
  'worklet';
  const k = opts.aspect !== undefined ? opts.aspect / opts.displayAspect : rect.width / rect.height;
  const maxW = Math.min(1, k);
  const minW = Math.min(Math.max(opts.minSize, opts.minSize * k), maxW);
  const width = clamp(rect.width * scale, minW, maxW);
  const height = width / k;
  const x = focal.x - ((focal.x - rect.x) / rect.width) * width;
  const y = focal.y - ((focal.y - rect.y) / rect.height) * height;
  return { x: clamp(x, 0, 1 - width), y: clamp(y, 0, 1 - height), width, height };
}

// Accessibility increment/decrement: grows or shrinks every side by `step` (normalized width), within the same
// limits as a drag.
export function stepCrop(
  rect: Rect,
  action: 'increment' | 'decrement',
  opts: { aspect?: number; displayAspect: number; minSize: number; step?: number },
): Rect {
  'worklet';
  const s = (opts.step ?? 0.05) * (action === 'increment' ? 1 : -1);
  const k = opts.aspect === undefined ? 1 : opts.aspect / opts.displayAspect;
  const grown = dragCrop(rect, 'br', { dx: s, dy: s / k }, opts);
  return dragCrop(grown, 'tl', { dx: -s, dy: -s / k }, opts);
}

// The crop an aspect-ratio choice applies: the largest centred rect with that output aspect, or no crop for free.
export function cropForAspect(
  transform: Transform,
  info: Pick<MediaInfo, 'uprightWidth' | 'uprightHeight'>,
  aspect: number | undefined,
): Rect | undefined {
  if (aspect === undefined) return undefined;
  return fitCropToAspect({ x: 0, y: 0, width: 1, height: 1 }, transform, info, aspect);
}

// The largest rect of `aspect` (output pixels) centered inside `rect`; both in upright source space.
export function fitCropToAspect(
  rect: Rect,
  transform: Transform,
  info: Pick<MediaInfo, 'uprightWidth' | 'uprightHeight'>,
  aspect: number,
): Rect {
  const quarter = transform.rotation % 180 !== 0;
  const displayAspect = quarter
    ? info.uprightHeight / info.uprightWidth
    : info.uprightWidth / info.uprightHeight;
  return fromDisplayRect(fitAspect(toDisplayRect(rect, transform), aspect, displayAspect), transform);
}
