import { adjustMatrix, isNeutralAdjust } from '../model/adjust';

// Applies a row-major 4x5 matrix (offsets in 0..1) to an RGBA color.
function apply(m: number[], [r, g, b, a]: number[]) {
  return [0, 1, 2, 3].map(
    (i) => m[i * 5]! * r! + m[i * 5 + 1]! * g! + m[i * 5 + 2]! * b! + m[i * 5 + 3]! * a! + m[i * 5 + 4]!,
  );
}

describe('adjustMatrix', () => {
  it('is empty when neutral', () => {
    expect(adjustMatrix()).toEqual([]);
    expect(adjustMatrix({})).toEqual([]);
    expect(adjustMatrix({ brightness: 0, contrast: 0, saturation: 0, warmth: 0 })).toEqual([]);
    expect(isNeutralAdjust({ saturation: 0 })).toBe(true);
    expect(isNeutralAdjust({ saturation: 0.1 })).toBe(false);
  });

  it('saturation -1 is gray', () => {
    const [r, g, b] = apply(adjustMatrix({ saturation: -1 }), [1, 0, 0, 1]);
    expect(r).toBeCloseTo(0.2126);
    expect(g).toBeCloseTo(r!);
    expect(b).toBeCloseTo(r!);
  });

  it('brightness 1 lifts mid gray by a quarter', () => {
    expect(apply(adjustMatrix({ brightness: 1 }), [0.5, 0.5, 0.5, 1])[0]).toBeCloseTo(0.75);
  });

  it('contrast 1 stretches about mid gray', () => {
    const m = adjustMatrix({ contrast: 1 });
    expect(apply(m, [0.75, 0.75, 0.75, 1])[0]).toBeCloseTo(1);
    expect(apply(m, [0.5, 0.5, 0.5, 1])[0]).toBeCloseTo(0.5);
    expect(apply(adjustMatrix({ contrast: -1 }), [0.9, 0.9, 0.9, 1])[0]).toBeCloseTo(0.5);
  });

  it('warmth raises red and lowers blue', () => {
    const [r, g, b] = apply(adjustMatrix({ warmth: 1 }), [0.5, 0.5, 0.5, 1]);
    expect(r).toBeGreaterThan(0.5);
    expect(g).toBeCloseTo(0.5);
    expect(b).toBeLessThan(0.5);
  });

  it('never touches alpha', () => {
    const m = adjustMatrix({ brightness: 0.5, contrast: 0.3, saturation: -0.4, warmth: 0.2 });
    expect(m.slice(15)).toEqual([0, 0, 0, 1, 0]);
    expect(m).toHaveLength(20);
  });
});

describe('adjustMatrix with bad values', () => {
  it('treats non-finite values as neutral', () => {
    expect(adjustMatrix({ brightness: NaN })).toEqual([]);
    const m = adjustMatrix({ brightness: NaN, contrast: 0.2, warmth: Infinity });
    expect(m.every(Number.isFinite)).toBe(true);
    expect(m).toEqual(adjustMatrix({ contrast: 0.2 }));
  });
});
