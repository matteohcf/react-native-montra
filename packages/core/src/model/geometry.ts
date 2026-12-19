import type { MediaInfo } from '../specs/Engine.nitro';
import type { EditProject, Rotation } from './types';

// Integers, in upright source pixels.
export type PixelRect = { x: number; y: number; width: number; height: number };

// What native renders: output = flip(rotate(crop(upright source))), rotation clockwise, flips in output space.
// width/height is the output size: even for video (encoders need it), any size >= 1 for images. This module is the single source of truth for framing on both
// platforms (and later for the preview): native code never recomputes geometry.
export type RenderPlan = {
  crop: PixelRect;
  rotation: Rotation;
  flipH: boolean;
  flipV: boolean;
  // Degrees clockwise, applied about the upright image's center before the crop.
  straighten: number;
  width: number;
  height: number;
};

// Default video ceiling: H.264 stops at 4K, and phones that record 8K can't decode and encode it at once.
const MAX_VIDEO_DIMENSION = 3840;

// Encoders need even dimensions.
const even = (v: number) => Math.max(2, v - (v % 2));

export function computeRenderPlan(project: EditProject, info: MediaInfo): RenderPlan {
  const { transform } = project.clips[0];
  const W = info.uprightWidth;
  const H = info.uprightHeight;
  const c = transform.crop ?? { x: 0, y: 0, width: 1, height: 1 };

  const min = project.kind === 'image' ? 1 : 2;
  const size = project.kind === 'image' ? (v: number) => Math.max(1, v) : even;

  const x = Math.min(Math.round(c.x * W), W - min);
  const y = Math.min(Math.round(c.y * H), H - min);
  const crop = {
    x,
    y,
    width: Math.max(min, Math.min(Math.round(c.width * W), W - x)),
    height: Math.max(min, Math.min(Math.round(c.height * H), H - y)),
  };
  // Rounding each side alone can turn a square (avatar) crop into 533×534.
  if (Math.abs(c.width * W - c.height * H) < 1) crop.height = crop.width = Math.min(crop.width, crop.height);

  const quarter = transform.rotation === 90 || transform.rotation === 270;
  const target = project.kind === 'image' ? project.output.size : undefined;
  if (target) fitRatio(crop, quarter ? target.height / target.width : target.width / target.height);
  const rw = quarter ? crop.height : crop.width;
  const rh = quarter ? crop.width : crop.height;
  const maxDimension =
    project.output.maxDimension ?? (project.kind === 'video' ? MAX_VIDEO_DIMENSION : undefined);
  const scale = maxDimension === undefined ? 1 : Math.min(1, maxDimension / Math.max(rw, rh));

  return {
    crop,
    rotation: transform.rotation,
    flipH: transform.flipH,
    straighten: transform.straighten ?? 0,
    flipV: transform.flipV,
    width: target?.width ?? size(Math.round(rw * scale)),
    height: target?.height ?? size(Math.round(rh * scale)),
  };
}

// Centered shrink to width / height = ratio, so scaling to an exact size never distorts.
function fitRatio(crop: PixelRect, ratio: number) {
  if (crop.width / crop.height > ratio) {
    const width = Math.max(1, Math.round(crop.height * ratio));
    crop.x += Math.floor((crop.width - width) / 2);
    crop.width = width;
  } else {
    const height = Math.max(1, Math.round(crop.width / ratio));
    crop.y += Math.floor((crop.height - height) / 2);
    crop.height = height;
  }
}
