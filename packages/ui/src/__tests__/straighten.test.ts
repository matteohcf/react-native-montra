import { straightenFit } from '../straighten';

type R = { x: number; y: number; width: number; height: number };
const FULL: R = { x: 0, y: 0, width: 1, height: 1 };

// Corners of `crop` (normalized, image aspect A) rotated back by -degrees about the image center must lie in the image.
function inside(crop: R, degrees: number, A: number) {
  const t = (degrees * Math.PI) / 180;
  const corners = [
    [crop.x, crop.y],
    [crop.x + crop.width, crop.y],
    [crop.x, crop.y + crop.height],
    [crop.x + crop.width, crop.y + crop.height],
  ];
  return corners.every(([nx, ny]) => {
    const x = nx! * A - A / 2;
    const y = ny! - 0.5;
    const sx = x * Math.cos(t) + y * Math.sin(t) + A / 2;
    const sy = -x * Math.sin(t) + y * Math.cos(t) + 0.5;
    return sx >= -1e-9 && sx <= A + 1e-9 && sy >= -1e-9 && sy <= 1 + 1e-9;
  });
}

describe('straightenFit', () => {
  it('is the identity at 0', () => {
    const c = { x: 0.1, y: 0.2, width: 0.5, height: 0.3 };
    expect(straightenFit(c, 0, 1.5)).toEqual(c);
    expect(straightenFit(FULL, 0, 1.5)).toEqual(FULL);
  });

  it('shrinks the full frame until every corner is inside', () => {
    const r = straightenFit(FULL, 10, 1.5);
    expect(r.width).toBeLessThan(1);
    expect(r.width / r.height).toBeCloseTo(1);
    expect(r.x + r.width / 2).toBeCloseTo(0.5);
    expect(r.y + r.height / 2).toBeCloseTo(0.5);
    expect(inside(r, 10, 1.5)).toBe(true);
    // As large as possible: 1% bigger leaves the content.
    const bigger = {
      x: 0.5 - r.width * 0.505,
      y: 0.5 - r.height * 0.505,
      width: r.width * 1.01,
      height: r.height * 1.01,
    };
    expect(inside(bigger, 10, 1.5)).toBe(false);
  });

  it('keeps a small centered crop', () => {
    const c = { x: 0.4, y: 0.4, width: 0.2, height: 0.2 };
    expect(straightenFit(c, 20, 1.5)).toEqual(c);
  });

  it('is symmetric for plus and minus', () => {
    const a = straightenFit(FULL, 15, 0.75);
    const b = straightenFit(FULL, -15, 0.75);
    expect(a.width).toBeCloseTo(b.width);
    expect(a.height).toBeCloseTo(b.height);
  });

  it('fits a crop near an edge', () => {
    const c = { x: 0, y: 0.6, width: 0.4, height: 0.4 };
    const r = straightenFit(c, 30, 1);
    expect(inside(r, 30, 1)).toBe(true);
    expect(r.width / r.height).toBeCloseTo(1);
    expect(r.width).toBeGreaterThan(0);
  });

  it('at 45 degrees on a square fits the inscribed square', () => {
    const r = straightenFit(FULL, 45, 1);
    expect(r.width).toBeCloseTo(1 / Math.SQRT2, 4);
  });
});
