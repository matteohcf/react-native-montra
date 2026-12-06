import { createVideoProject } from '../model/create';
import { applyAffine, previewLayout } from '../model/preview';
import type { EditProject, Rotation } from '../model/types';
import { videoInfo } from './fixtures';

const view = { width: 400, height: 400 };

function layout(
  change: (p: EditProject) => void = () => {},
  size = view,
  mode: 'contain' | 'cover' = 'contain',
) {
  const p = createVideoProject({ uri: videoInfo.uri, info: videoInfo });
  change(p);
  return previewLayout(p, videoInfo, size, mode);
}

const near = (actual: [number, number], expected: [number, number]) => {
  expect(actual[0]).toBeCloseTo(expected[0], 6);
  expect(actual[1]).toBeCloseTo(expected[1], 6);
};

describe('previewLayout', () => {
  it('letterboxes the full frame with contain', () => {
    const l = layout();
    expect(l.clip).toEqual({ x: 0, y: 87.5, width: 400, height: 225 });
    near(applyAffine(l.transform, [0, 0]), [0, 0]);
    near(applyAffine(l.transform, [1, 1]), [400, 225]);
  });

  it('fills and overflows symmetrically with cover', () => {
    const l = layout(undefined, view, 'cover');
    expect(l.clip.height).toBe(400);
    expect(l.clip.width).toBeCloseTo(711.111, 2);
    expect(l.clip.x).toBeCloseTo(-155.556, 2);
  });

  it('maps the crop edges to the clip edges', () => {
    const l = layout((p) => (p.clips[0].transform.crop = { x: 0, y: 0, width: 0.5, height: 1 }));
    near(applyAffine(l.transform, [0.5, 1]), [l.clip.width, l.clip.height]);
    near(applyAffine(l.transform, [0, 0]), [0, 0]);
  });

  it('rotates clockwise: upright top-left lands top-right at 90', () => {
    const l = layout((p) => (p.clips[0].transform.rotation = 90));
    near(applyAffine(l.transform, [0, 0]), [l.clip.width, 0]);
    expect(l.clip.height).toBeGreaterThan(l.clip.width);
  });

  it('mirrors x with flipH', () => {
    const l = layout((p) => (p.clips[0].transform.flipH = true));
    near(applyAffine(l.transform, [0, 0]), [l.clip.width, 0]);
  });

  // Reference: rotate the crop's corners clockwise as points, then flip in output space.
  const corners: [number, number][] = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ];
  const rotateCW = ([x, y]: [number, number], r: Rotation): [number, number] => {
    let p: [number, number] = [x, y];
    for (let i = 0; i < r / 90; i++) p = [1 - p[1], p[0]];
    return p;
  };
  for (const rotation of [0, 90, 180, 270] as Rotation[]) {
    for (const flipH of [false, true]) {
      for (const flipV of [false, true]) {
        it(`matches the export order for rotate ${rotation} flipH ${flipH} flipV ${flipV}`, () => {
          const crop = { x: 0.1, y: 0.2, width: 0.5, height: 0.6 };
          const l = layout((p) => (p.clips[0].transform = { crop, rotation, flipH, flipV }));
          for (const [cu, cv] of corners) {
            let [x, y] = rotateCW([cu, cv], rotation);
            if (flipH) x = 1 - x;
            if (flipV) y = 1 - y;
            near(applyAffine(l.transform, [crop.x + cu * crop.width, crop.y + cv * crop.height]), [
              x * l.clip.width,
              y * l.clip.height,
            ]);
          }
        });
      }
    }
  }

  it('straightens clockwise about the upright center, in pixels', () => {
    const l = layout((p) => (p.clips[0].transform.straighten = 30));
    const { uprightWidth: W, uprightHeight: H } = videoInfo;
    const r = (30 * Math.PI) / 180;
    // The top-middle point, H/2 above the center, swings right and down.
    near(applyAffine(l.transform, [0.5, 0]), [
      (0.5 + (Math.sin(r) * H) / 2 / W) * l.clip.width,
      (0.5 - Math.cos(r) / 2) * l.clip.height,
    ]);
    near(applyAffine(l.transform, [0.5, 0.5]), [l.clip.width / 2, l.clip.height / 2]);
  });

  it('straightens before the crop', () => {
    const crop = { x: 0.25, y: 0.25, width: 0.5, height: 0.5 };
    const l = layout(
      (p) => (p.clips[0].transform = { crop, rotation: 0, flipH: false, flipV: false, straighten: 90 }),
    );
    // A quarter turn moves the point H/4 left of the center to H/4 above it: the crop's top-middle.
    const { uprightWidth: W, uprightHeight: H } = videoInfo;
    near(applyAffine(l.transform, [0.5 - H / 4 / W, 0.5]), [l.clip.width / 2, 0]);
  });

  it('returns an empty clip for a zero-size view', () => {
    const l = layout(undefined, { width: 0, height: 0 });
    expect(l.clip).toEqual({ x: 0, y: 0, width: 0, height: 0 });
    expect(l.transform.every(Number.isFinite)).toBe(true);
  });
});
