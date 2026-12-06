import type { Adjust } from './types';

const KEYS = ['brightness', 'contrast', 'saturation', 'warmth'] as const;

export function isNeutralAdjust(a?: Adjust): boolean {
  return !a || KEYS.every((k) => !Number.isFinite(a[k]) || a[k] === 0);
}

type M = number[];
// 4x5 row-major color matrices, offsets in 0..1 units.
// prettier-ignore
const scaleAbout = (k: number, pivot: number): M => [
  k, 0, 0, 0, pivot * (1 - k),
  0, k, 0, 0, pivot * (1 - k),
  0, 0, k, 0, pivot * (1 - k),
  0, 0, 0, 1, 0,
];

function multiply(a: M, b: M): M {
  // a ∘ b: apply b first, then a.
  const out: M = [];
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 5; c++) {
      let v = c === 4 ? a[r * 5 + 4]! : 0;
      for (let k = 0; k < 4; k++) v += a[r * 5 + k]! * b[k * 5 + c]!;
      out.push(v);
    }
  }
  return out;
}

// One color matrix for every render path, so previews and outputs agree on all platforms.
export function adjustMatrix(a?: Adjust): number[] {
  if (isNeutralAdjust(a)) return [];
  // Unvalidated callers (previews) may pass NaN or Infinity; those count as neutral, never reach native.
  const v = (k: (typeof KEYS)[number]) => (Number.isFinite(a![k]) ? a![k]! : 0);
  const [brightness, contrast, saturation, warmth] = KEYS.map(v) as [number, number, number, number];
  const b = 0.25 * brightness;
  const bright: M = [1, 0, 0, 0, b, 0, 1, 0, 0, b, 0, 0, 1, 0, b, 0, 0, 0, 1, 0];
  const s = 1 + saturation;
  const [lr, lg, lb] = [0.2126 * (1 - s), 0.7152 * (1 - s), 0.0722 * (1 - s)];
  const sat: M = [lr + s, lg, lb, 0, 0, lr, lg + s, lb, 0, 0, lr, lg, lb + s, 0, 0, 0, 0, 0, 1, 0];
  const w = 0.15 * warmth;
  const warm: M = [1 + w, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1 - w, 0, 0, 0, 0, 0, 1, 0];
  return multiply(warm, multiply(sat, multiply(scaleAbout(1 + contrast, 0.5), bright)));
}
