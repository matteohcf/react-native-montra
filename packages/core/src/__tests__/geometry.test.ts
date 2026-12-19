import { createVideoProject } from '../model/create';
import { computeRenderPlan } from '../model/geometry';
import type { EditProject } from '../model/types';
import type { MediaInfo } from '../specs/Engine.nitro';
import { videoInfo } from './fixtures';

function plan(change: (p: EditProject) => void = () => {}, info: MediaInfo = videoInfo) {
  const p = createVideoProject({ uri: info.uri, info });
  change(p);
  return computeRenderPlan(p, info);
}
const crop = (x: number, y: number, width: number, height: number) => (p: EditProject) => {
  p.clips[0].transform.crop = { x, y, width, height };
};

describe('computeRenderPlan', () => {
  it('keeps the full frame for an identity project', () => {
    expect(plan()).toEqual({
      crop: { x: 0, y: 0, width: 1920, height: 1080 },
      rotation: 0,
      flipH: false,
      flipV: false,
      straighten: 0,
      width: 1920,
      height: 1080,
    });
  });

  it('maps a normalized crop to upright pixels', () => {
    const r = plan(crop(0.25, 0, 0.5, 1));
    expect(r.crop).toEqual({ x: 480, y: 0, width: 960, height: 1080 });
    expect([r.width, r.height]).toEqual([960, 1080]);
  });

  it('swaps the output size for 90 and 270', () => {
    const r90 = plan((p) => (p.clips[0].transform.rotation = 90));
    expect([r90.width, r90.height]).toEqual([1080, 1920]);
    const r270 = plan((p) => {
      crop(0.25, 0, 0.5, 1)(p);
      p.clips[0].transform.rotation = 270;
    });
    expect([r270.width, r270.height]).toEqual([1080, 960]);
  });

  it('caps an 8K video at 4K unless maxDimension asks for more', () => {
    const info8k = { ...videoInfo, width: 7680, height: 4320, uprightWidth: 7680, uprightHeight: 4320 };
    expect(((r) => [r.width, r.height])(plan(() => {}, info8k))).toEqual([3840, 2160]);
    expect(((r) => [r.width, r.height])(plan((p) => (p.output.maxDimension = 7680), info8k))).toEqual([
      7680, 4320,
    ]);
  });

  it('scales to maxDimension after rotation', () => {
    const r = plan((p) => (p.output.maxDimension = 1280));
    expect([r.width, r.height]).toEqual([1280, 720]);
    const rotated = plan((p) => {
      p.output.maxDimension = 1280;
      p.clips[0].transform.rotation = 90;
    });
    expect([rotated.width, rotated.height]).toEqual([720, 1280]);
  });

  it('rounds crops and makes the output even', () => {
    expect(plan(crop(0, 0, 1 / 3, 1)).crop.width).toBe(640);
    expect(plan(crop(0, 0, 0.3333, 1)).crop.width).toBe(640);
    const odd = plan(crop(0, 0, 427 / 1920, 1));
    expect(odd.crop.width).toBe(427);
    expect(odd.width).toBe(426);
  });

  it('rounds a scaled side down to even', () => {
    const r = plan((p) => (p.output.maxDimension = 1000));
    expect([r.width, r.height]).toEqual([1000, 562]);
  });

  it('never produces a side smaller than 2', () => {
    const r = plan(crop(0, 0, 0.0001, 1));
    expect(r.crop.width).toBeGreaterThanOrEqual(2);
    expect(r.width).toBeGreaterThanOrEqual(2);
  });

  it('keeps the crop inside the frame', () => {
    const r = plan(crop(0.9, 0, 0.1 + 1e-10, 1));
    expect(r.crop.x + r.crop.width).toBeLessThanOrEqual(1920);
  });

  it('uses upright dimensions of a rotated source', () => {
    const portrait: MediaInfo = { ...videoInfo, rotation: 90, uprightWidth: 1080, uprightHeight: 1920 };
    const r = plan(crop(0, 0, 0.5, 0.5), portrait);
    expect(r.crop).toEqual({ x: 0, y: 0, width: 540, height: 960 });
  });
});
