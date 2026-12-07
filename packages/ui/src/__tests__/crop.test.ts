import { computeRenderPlan, type Rotation } from '@react-native-montra/core';
import {
  dragCrop,
  scaleCrop,
  fitAspect,
  fromDisplayRect,
  stepCrop,
  cropForAspect,
  toDisplayRect,
  type CropHandle,
  type Rect,
} from '../crop';
import { videoInfo, videoProject } from './fixtures';

const close = (a: Rect, b: Rect) => {
  for (const k of ['x', 'y', 'width', 'height'] as const) expect(a[k]).toBeCloseTo(b[k], 9);
};
const inside = (r: Rect) => {
  expect(r.x).toBeGreaterThanOrEqual(-1e-9);
  expect(r.y).toBeGreaterThanOrEqual(-1e-9);
  expect(r.x + r.width).toBeLessThanOrEqual(1 + 1e-9);
  expect(r.y + r.height).toBeLessThanOrEqual(1 + 1e-9);
};
const full = { x: 0, y: 0, width: 1, height: 1 };
const opts = { displayAspect: 16 / 9, minSize: 0.1 };

describe('display space', () => {
  it('rotation 90 turns the upright left half into the top half', () => {
    close(
      toDisplayRect({ x: 0, y: 0, width: 0.5, height: 1 }, { rotation: 90, flipH: false, flipV: false }),
      {
        x: 0,
        y: 0,
        width: 1,
        height: 0.5,
      },
    );
  });

  it('round-trips for every rotation and flip', () => {
    const rect = { x: 0.1, y: 0.2, width: 0.3, height: 0.4 };
    for (const rotation of [0, 90, 180, 270] as Rotation[])
      for (const flipH of [false, true])
        for (const flipV of [false, true]) {
          const t = { rotation, flipH, flipV };
          close(fromDisplayRect(toDisplayRect(rect, t), t), rect);
        }
  });
});

describe('crop math', () => {
  it('aspect lock after rotation holds in output pixels', () => {
    const t = { rotation: 90 as const, flipH: false, flipV: false };
    const displayAspect = videoInfo.uprightHeight / videoInfo.uprightWidth;
    for (const aspect of [1, 9 / 16, 4 / 5, 16 / 9]) {
      const crop = fromDisplayRect(fitAspect(full, aspect, displayAspect), t);
      const project = videoProject();
      project.clips[0].transform = { ...t, crop };
      const plan = computeRenderPlan(project, videoInfo);
      expect(Math.abs(plan.width / plan.height - aspect)).toBeLessThan(0.01);
    }
  });

  it('fitAspect is centred, inside and as large as possible', () => {
    const r = fitAspect(full, 1, 16 / 9);
    close(r, { x: (1 - 9 / 16) / 2, y: 0, width: 9 / 16, height: 1 });
  });

  it('move keeps the size at the edges', () => {
    const r = dragCrop({ x: 0.5, y: 0.5, width: 0.4, height: 0.4 }, 'move', { dx: 0.5, dy: -0.9 }, opts);
    close(r, { x: 0.6, y: 0, width: 0.4, height: 0.4 });
  });

  it('free resize clamps to the frame', () => {
    const r = dragCrop({ x: 0.2, y: 0.2, width: 0.5, height: 0.5 }, 'br', { dx: 2, dy: 2 }, opts);
    close(r, { x: 0.2, y: 0.2, width: 0.8, height: 0.8 });
  });

  it('keeps the minimum size and never inverts', () => {
    const r = dragCrop({ x: 0.2, y: 0.2, width: 0.5, height: 0.5 }, 'tl', { dx: 2, dy: 2 }, opts);
    close(r, { x: 0.6, y: 0.6, width: 0.1, height: 0.1 });
  });

  it('every handle with an aspect lock keeps the ratio and stays inside', () => {
    const handles: CropHandle[] = ['tl', 'tr', 'bl', 'br', 't', 'b', 'l', 'r'];
    const start = fitAspect({ x: 0.3, y: 0.3, width: 0.4, height: 0.4 }, 1, 16 / 9);
    for (const handle of handles)
      for (const [dx, dy] of [
        [0.5, 0.5],
        [-0.5, -0.5],
        [0.05, -0.02],
        [-2, 3],
      ] as const) {
        const r = dragCrop(start, handle, { dx, dy }, { ...opts, aspect: 1 });
        inside(r);
        expect({ handle, ratio: ((r.width / r.height) * 16) / 9 }).toEqual({
          handle,
          ratio: expect.closeTo(1, 6),
        });
      }
  });
});

describe('crop: a11y step', () => {
  const opts = { displayAspect: 16 / 9, minSize: 0.1 };

  it('increment grows around the centre and decrement shrinks it back', () => {
    const r = { x: 0.3, y: 0.3, width: 0.4, height: 0.4 };
    const grown = stepCrop(r, 'increment', opts);
    close(grown, { x: 0.25, y: 0.25, width: 0.5, height: 0.5 });
    close(stepCrop(grown, 'decrement', opts), r);
  });

  it('keeps the locked aspect and stays inside the frame', () => {
    const k = 1 / (16 / 9);
    let r = fitAspect({ x: 0, y: 0, width: 1, height: 1 }, 1, 16 / 9);
    r = { x: r.x + r.width / 4, y: r.y + r.height / 4, width: r.width / 2, height: r.height / 2 };
    for (let i = 0; i < 30; i++) {
      r = stepCrop(r, 'increment', { ...opts, aspect: 1 });
      inside(r);
      expect(r.width / r.height).toBeCloseTo(k, 9);
    }
    expect(r.height).toBeCloseTo(1, 9);
  });

  it('never shrinks below minSize', () => {
    let r = { x: 0.3, y: 0.3, width: 0.4, height: 0.4 };
    for (let i = 0; i < 30; i++) r = stepCrop(r, 'decrement', opts);
    expect(r.width).toBeCloseTo(0.1, 9);
    expect(r.height).toBeCloseTo(0.1, 9);
  });
});

describe('crop: cropForAspect', () => {
  it.each([0, 90, 180, 270] as Rotation[])('gives the exact output aspect at rotation %i', (rotation) => {
    for (const aspect of [9 / 16, 4 / 5, 1, 16 / 9]) {
      const project = videoProject();
      const transform = { ...project.clips[0].transform, rotation };
      const crop = cropForAspect(transform, videoInfo, aspect)!;
      inside(crop);
      project.clips[0].transform = { ...transform, crop };
      const plan = computeRenderPlan(project, videoInfo);
      expect(plan.width / plan.height).toBeCloseTo(aspect, 2);
    }
  });

  it('free removes the crop', () => {
    expect(cropForAspect(videoProject().clips[0].transform, videoInfo, undefined)).toBeUndefined();
  });
});

describe('scaleCrop', () => {
  const opts = { displayAspect: 1.5, minSize: 0.1 };
  const inside = (r: { x: number; y: number; width: number; height: number }) =>
    r.x >= -1e-9 && r.y >= -1e-9 && r.x + r.width <= 1 + 1e-9 && r.y + r.height <= 1 + 1e-9;

  it('halves about the focal point', () => {
    const r = scaleCrop({ x: 0.2, y: 0.2, width: 0.6, height: 0.6 }, 0.5, { x: 0.5, y: 0.5 }, opts);
    expect(r.width).toBeCloseTo(0.3);
    expect(r.height).toBeCloseTo(0.3);
    expect(r.x + r.width / 2).toBeCloseTo(0.5);
    expect(r.y + r.height / 2).toBeCloseTo(0.5);
  });

  it('keeps the focal point at the same place in the frame', () => {
    const start = { x: 0.2, y: 0.2, width: 0.6, height: 0.6 };
    const focal = { x: 0.35, y: 0.65 };
    const r = scaleCrop(start, 0.8, focal, opts);
    expect((focal.x - r.x) / r.width).toBeCloseTo((focal.x - start.x) / start.width);
    expect((focal.y - r.y) / r.height).toBeCloseTo((focal.y - start.y) / start.height);
  });

  it('stops at the minimum size', () => {
    const r = scaleCrop({ x: 0.4, y: 0.4, width: 0.2, height: 0.2 }, 0.01, { x: 0.5, y: 0.5 }, opts);
    expect(r.width).toBeCloseTo(0.1);
    expect(r.height).toBeCloseTo(0.1);
  });

  it('stops at the full image', () => {
    const r = scaleCrop({ x: 0.3, y: 0.3, width: 0.4, height: 0.4 }, 10, { x: 0.9, y: 0.1 }, opts);
    expect(r).toEqual({ x: 0, y: 0, width: 1, height: 1 });
  });

  it('keeps a locked aspect', () => {
    const start = fitAspect({ x: 0, y: 0, width: 1, height: 1 }, 1, 1.5);
    for (const s of [0.3, 0.77, 1.4, 5]) {
      const r = scaleCrop(start, s, { x: 0.6, y: 0.4 }, { ...opts, aspect: 1 });
      expect((r.width * 1.5) / r.height).toBeCloseTo(1);
      expect(inside(r)).toBe(true);
    }
  });

  it('stays inside with a focal point at the edge', () => {
    const r = scaleCrop({ x: 0.5, y: 0.5, width: 0.5, height: 0.5 }, 1.6, { x: 1, y: 1 }, opts);
    expect(inside(r)).toBe(true);
    expect(r.width).toBeCloseTo(0.8);
  });
});
