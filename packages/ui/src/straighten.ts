import type { NormalizedRect } from '@react-native-montra/core';

// Largest rect with the crop's center and aspect, within the crop, whose corners stay inside the upright image
// rotated by `degrees` (clockwise, about its center). `imageAspect` is the upright width / height in pixels.
export function straightenFit(crop: NormalizedRect, degrees: number, imageAspect: number): NormalizedRect {
  'worklet';
  if (degrees === 0) return crop;
  const A = imageAspect;
  const t = (degrees * Math.PI) / 180;
  const cos = Math.cos(t);
  const sin = Math.sin(t);
  // Back into the unrotated image: rotate by -degrees about its center.
  const back = (x: number, y: number) => ({ x: x * cos + y * sin, y: -x * sin + y * cos });

  let cx = (crop.x + crop.width / 2) * A;
  let cy = crop.y + crop.height / 2;
  let base = back(cx - A / 2, cy - 0.5);
  // A center outside the rotated content cannot be kept: re-center on the image.
  if (Math.abs(base.x) > A / 2 || Math.abs(base.y) > 0.5) {
    cx = A / 2;
    cy = 0.5;
    base = { x: 0, y: 0 };
  }
  const hx = (crop.width * A) / 2;
  const hy = crop.height / 2;
  let s = 1;
  for (const [sx, sy] of [
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ] as const) {
    const d = back(sx * hx, sy * hy);
    if (d.x > 0) s = Math.min(s, (A / 2 - base.x) / d.x);
    if (d.x < 0) s = Math.min(s, (A / 2 + base.x) / -d.x);
    if (d.y > 0) s = Math.min(s, (0.5 - base.y) / d.y);
    if (d.y < 0) s = Math.min(s, (0.5 + base.y) / -d.y);
  }
  if (s >= 1 && cx === (crop.x + crop.width / 2) * A) return crop;
  const width = crop.width * s;
  const height = crop.height * s;
  return { x: cx / A - width / 2, y: cy - height / 2, width, height };
}
