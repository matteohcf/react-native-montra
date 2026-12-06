import { MontraError } from '../errors';
import type { EditProject } from './types';

const ROTATIONS = [0, 90, 180, 270];

function invalid(reason: string): never {
  throw new MontraError('INVALID_PROJECT', reason);
}

const inUnit = (v: number) => Number.isFinite(v) && v >= 0 && v <= 1;

export function validateProject(p: EditProject): void {
  if (!Array.isArray(p.clips) || p.clips.length !== 1) invalid('a project needs exactly one clip');
  if (!Array.isArray(p.layers) || p.layers.length !== 0) invalid('layers are not supported yet');
  const clip = p.clips[0];
  const duration = clip.source.info?.durationMs;

  if (clip.trim) {
    if (p.kind === 'image') invalid('images cannot be trimmed');
    const { startMs, endMs } = clip.trim;
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) invalid('trim times must be finite');
    if (!(startMs >= 0)) invalid('trim start must be >= 0');
    if (!(endMs > startMs)) invalid('trim end must be after trim start');
    if (duration !== undefined && endMs > duration) invalid('trim end is beyond the media duration');
  }

  if (clip.speed !== undefined) {
    if (p.kind === 'image') invalid('images have no speed');
    if (!Number.isFinite(clip.speed) || clip.speed < 0.25 || clip.speed > 4)
      invalid('speed must be in 0.25..4');
  }

  const { crop, rotation, straighten = 0 } = clip.transform;
  if (!ROTATIONS.includes(rotation)) invalid('rotation must be 0, 90, 180 or 270');
  if (!Number.isFinite(straighten) || Math.abs(straighten) > 45)
    invalid('straighten must be in -45..45 degrees');
  if (clip.adjust) {
    for (const v of Object.values(clip.adjust)) {
      if (v !== undefined && !(Number.isFinite(v) && Math.abs(v) <= 1))
        invalid('adjust values must be in -1..1');
    }
  }
  if (crop) {
    const { x, y, width, height } = crop;
    if (![x, y, width, height].every(inUnit) || width <= 0 || height <= 0) {
      invalid('crop values must be in 0..1 with a positive size');
    }
    // Small epsilon: UIs produce rects like 0.3 + 0.7 that overshoot 1 in floating point.
    if (x + width > 1 + 1e-9 || y + height > 1 + 1e-9) invalid('crop exceeds the frame');
  }

  if (p.cover) {
    const t = p.cover.timeMs;
    const min = clip.trim?.startMs ?? 0;
    const max = clip.trim?.endMs ?? duration ?? Infinity;
    if (!Number.isFinite(t) || !(t >= min && t <= max)) invalid('cover time is outside the clip');
  }

  if (p.kind === 'image') {
    if (p.cover) invalid('images have no cover');
    if (p.audio.muted) invalid('images have no audio');
    if (p.output.maxFrameRate !== undefined) invalid('maxFrameRate applies to videos only');
  } else if (p.output.format !== undefined || p.output.quality !== undefined || p.output.size !== undefined) {
    invalid('format, quality and size apply to images only');
  }

  const { maxDimension, videoBitrate, quality, size, maxFileSize } = p.output;
  if (maxFileSize !== undefined && !(Number.isInteger(maxFileSize) && maxFileSize >= 1024))
    invalid('maxFileSize must be whole bytes, at least 1024');
  const pixels = (v: number) => Number.isInteger(v) && v >= 1 && v <= 16384;
  if (size !== undefined && !(pixels(size.width) && pixels(size.height)))
    invalid('size must be whole pixels in 1..16384');
  // The output bitmap is allocated whole; beyond this it can exhaust memory on phones.
  if (size !== undefined && size.width * size.height > 50_000_000)
    invalid('size must be at most 50 megapixels');
  if (quality !== undefined && !inUnit(quality)) invalid('quality must be in 0..1');
  if (maxDimension !== undefined && !(maxDimension > 0)) invalid('maxDimension must be > 0');
  if (videoBitrate !== undefined && !(videoBitrate > 0)) invalid('videoBitrate must be > 0');
  const { maxFrameRate } = p.output;
  if (maxFrameRate !== undefined && !(maxFrameRate >= 1 && maxFrameRate <= 240))
    invalid('maxFrameRate must be in 1..240');
}
