import type { MediaInfo } from '../specs/Engine.nitro';
import { computeRenderPlan } from './geometry';
import type { EditProject } from './types';

export type ResizeMode = 'contain' | 'cover';

// [a, b, c, d, tx, ty]: x' = a*x + c*y + tx, y' = b*x + d*y + ty (the CGAffineTransform layout).
export type Affine = [number, number, number, number, number, number];

export type PreviewLayout = {
  // Where the output frame sits in the view, in points; may overflow the view with 'cover'.
  clip: { x: number; y: number; width: number; height: number };
  // Maps the upright source's unit square to clip-local points.
  transform: Affine;
};

export function applyAffine(m: Affine, [x, y]: [number, number]): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

// then(second, first): apply first, then second.
function then(second: Affine, first: Affine): Affine {
  const [a, b, c, d, tx, ty] = second;
  return [
    a * first[0] + c * first[1],
    b * first[0] + d * first[1],
    a * first[2] + c * first[3],
    b * first[2] + d * first[3],
    a * first[4] + c * first[5] + tx,
    b * first[4] + d * first[5] + ty,
  ];
}

// Clockwise quarter turns of the unit square onto itself.
const ROTATIONS: Record<number, Affine> = {
  0: [1, 0, 0, 1, 0, 0],
  90: [0, 1, -1, 0, 1, 0],
  180: [-1, 0, 0, -1, 1, 1],
  270: [0, -1, 1, 0, 0, 1],
};

// Built from computeRenderPlan so the preview frames exactly what export renders, including the even
// output size the encoder gets.
export function previewLayout(
  project: EditProject,
  info: MediaInfo,
  view: { width: number; height: number },
  resizeMode: ResizeMode,
): PreviewLayout {
  const plan = computeRenderPlan(project, info);
  const fit = resizeMode === 'contain' ? Math.min : Math.max;
  const scale =
    view.width > 0 && view.height > 0 ? fit(view.width / plan.width, view.height / plan.height) : 0;
  const width = plan.width * scale;
  const height = plan.height * scale;
  const clip = { x: (view.width - width) / 2, y: (view.height - height) / 2, width, height };

  const { crop } = plan;
  const W = info.uprightWidth;
  const H = info.uprightHeight;
  const toCrop: Affine = [W / crop.width, 0, 0, H / crop.height, -crop.x / crop.width, -crop.y / crop.height];
  const flip: Affine = [
    plan.flipH ? -1 : 1,
    0,
    0,
    plan.flipV ? -1 : 1,
    plan.flipH ? 1 : 0,
    plan.flipV ? 1 : 0,
  ];
  const toClip: Affine = [width, 0, 0, height, 0, 0];
  const frame = then(toClip, then(flip, then(ROTATIONS[plan.rotation]!, toCrop)));
  return { clip, transform: plan.straighten ? then(frame, straighten(plan.straighten, W, H)) : frame };
}

// Clockwise about the upright center, in pixels so a non-square frame keeps its shape; unit square in and out.
function straighten(degrees: number, W: number, H: number): Affine {
  const r = (degrees * Math.PI) / 180;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  const toPx: Affine = [W, 0, 0, H, -W / 2, -H / 2];
  const rotate: Affine = [cos, sin, -sin, cos, 0, 0];
  const toUnit: Affine = [1 / W, 0, 0, 1 / H, 0.5, 0.5];
  return then(toUnit, then(rotate, toPx));
}
