import { MontraError } from '../errors';
import { createImageProject, createVideoProject } from '../model/create';
import { computeRenderPlan } from '../model/geometry';
import { nextImageAttempt, resolveImageOutput } from '../model/image';
import type { EditProject } from '../model/types';
import { validateProject } from '../model/validate';
import { imageInfo, videoInfo } from './fixtures';

const image = (change: (p: EditProject) => void = () => {}) => {
  const p = createImageProject({ uri: imageInfo.uri, info: imageInfo });
  change(p);
  return p;
};

const rejects = (p: EditProject) => {
  expect(() => validateProject(p)).toThrow(MontraError);
};

describe('image model', () => {
  it('creates an image project', () => {
    const p = image();
    expect(p.kind).toBe('image');
    expect(p.clips[0].transform).toEqual({ rotation: 0, flipH: false, flipV: false });
    expect(() => validateProject(p)).not.toThrow();
  });

  it('rejects video-only fields on images', () => {
    rejects(image((p) => (p.cover = { timeMs: 0 })));
    rejects(image((p) => (p.audio.muted = true)));
    rejects(image((p) => (p.clips[0].trim = { startMs: 0, endMs: 1 })));
  });

  it('straighten: accepts -45..45 on images', () => {
    for (const d of [-45, -0.5, 0, 12, 45]) {
      expect(() => validateProject(image((p) => (p.clips[0].transform.straighten = d)))).not.toThrow();
    }
  });

  it('straighten: rejects out of range and non finite', () => {
    rejects(image((p) => (p.clips[0].transform.straighten = 46)));
    rejects(image((p) => (p.clips[0].transform.straighten = -45.1)));
    rejects(image((p) => (p.clips[0].transform.straighten = Number.NaN)));
  });

  it('straighten: accepted on video, range still checked', () => {
    const p = createVideoProject({ uri: videoInfo.uri, info: videoInfo });
    p.clips[0].transform.straighten = 5;
    expect(() => validateProject(p)).not.toThrow();
    p.clips[0].transform.straighten = 50;
    rejects(p);
  });

  it('straighten: travels in the render plan, 0 when absent', () => {
    expect(computeRenderPlan(image(), imageInfo).straighten).toBe(0);
    expect(
      computeRenderPlan(
        image((p) => (p.clips[0].transform.straighten = -7.5)),
        imageInfo,
      ).straighten,
    ).toBe(-7.5);
  });

  it('rejects quality outside 0..1', () => {
    rejects(image((p) => (p.output.quality = 1.2)));
    rejects(image((p) => (p.output.quality = -0.1)));
    rejects(image((p) => (p.output.quality = Number.NaN)));
  });

  it('rejects image formats on videos', () => {
    const p = createVideoProject({ uri: videoInfo.uri, info: videoInfo });
    p.output.format = 'jpeg';
    rejects(p);
  });

  it('keeps odd sizes for images', () => {
    const plan = computeRenderPlan(
      image((p) => (p.clips[0].transform.crop = { x: 0, y: 0, width: 1 / 3, height: 1 })),
      imageInfo,
    );
    expect([plan.width, plan.height]).toEqual([400, 801]);
  });

  it('never upscales', () => {
    const plan = computeRenderPlan(
      image((p) => (p.output.maxDimension = 5000)),
      imageInfo,
    );
    expect([plan.width, plan.height]).toEqual([1201, 801]);
  });

  it('a crop square within a pixel exports square', () => {
    const plan = computeRenderPlan(
      image((p) => (p.clips[0].transform.crop = { x: 0, y: 0, width: 533.4 / 1201, height: 533.6 / 801 })),
      imageInfo,
    );
    expect([plan.crop.width, plan.crop.height]).toEqual([533, 533]);
    expect([plan.width, plan.height]).toEqual([533, 533]);
  });

  it('scales to maxDimension', () => {
    const plan = computeRenderPlan(
      image((p) => (p.output.maxDimension = 600)),
      imageInfo,
    );
    expect([plan.width, plan.height]).toEqual([600, 400]);
  });

  describe('output.size', () => {
    const sized = (width: number, height: number, change: (p: EditProject) => void = () => {}) =>
      computeRenderPlan(
        image((p) => {
          p.output.size = { width, height };
          change(p);
        }),
        imageInfo,
      );

    it('exports exactly the size, centering the crop on the target ratio', () => {
      const plan = sized(400, 400);
      expect([plan.width, plan.height]).toEqual([400, 400]);
      expect(plan.crop).toEqual({ x: 200, y: 0, width: 801, height: 801 });
    });

    it('shrinks the height when the target is wider', () => {
      const plan = sized(1200, 400);
      expect([plan.width, plan.height]).toEqual([1200, 400]);
      expect(plan.crop).toEqual({ x: 0, y: 200, width: 1201, height: 400 });
    });

    it('upscales a smaller crop and keeps a matching crop whole', () => {
      const plan = sized(2000, 2000, (p) => {
        p.clips[0].transform.crop = { x: 0, y: 0, width: 600 / 1201, height: 600 / 801 };
      });
      expect(plan.crop).toEqual({ x: 0, y: 0, width: 600, height: 600 });
      expect([plan.width, plan.height]).toEqual([2000, 2000]);
    });

    it('uses the inverse ratio on the source for quarter turns', () => {
      const plan = sized(400, 800, (p) => (p.clips[0].transform.rotation = 90));
      expect([plan.width, plan.height]).toEqual([400, 800]);
      expect(plan.crop).toEqual({ x: 0, y: 100, width: 1201, height: 601 });
    });

    it('wins over maxDimension', () => {
      expect(sized(800, 800, (p) => (p.output.maxDimension = 100))).toMatchObject({
        width: 800,
        height: 800,
      });
    });

    it('accepts whole sizes up to 16384 and rejects the rest', () => {
      expect(() =>
        validateProject(image((p) => (p.output.size = { width: 16384, height: 1 }))),
      ).not.toThrow();
      for (const size of [
        { width: 0, height: 10 },
        { width: 10.5, height: 10 },
        { width: 10, height: 16385 },
        { width: 8000, height: 8000 },
        { width: NaN, height: 10 },
      ])
        rejects(image((p) => (p.output.size = size)));
    });

    it('is rejected on videos', () => {
      const p = createVideoProject({ uri: videoInfo.uri, info: videoInfo });
      p.output.size = { width: 400, height: 400 };
      rejects(p);
    });
  });

  it('defaults to jpeg at 0.85', () => {
    expect(resolveImageOutput(image())).toEqual({ format: 'jpeg', quality: 0.85 });
    expect(resolveImageOutput(image((p) => (p.output = { format: 'png', quality: 0.5 })))).toEqual({
      format: 'png',
      quality: 0.5,
    });
  });

  it('auto keeps the source format family', () => {
    const auto = image((p) => (p.output = { format: 'auto' }));
    const all = ['jpeg', 'png', 'heic', 'webp'] as const;
    expect(resolveImageOutput(auto, 'image/png', [...all]).format).toBe('png');
    expect(resolveImageOutput(auto, 'image/gif', [...all]).format).toBe('png');
    expect(resolveImageOutput(auto, 'image/webp', [...all]).format).toBe('webp');
    expect(resolveImageOutput(auto, 'image/webp', ['jpeg', 'png']).format).toBe('png');
    expect(resolveImageOutput(auto, 'image/heic', [...all]).format).toBe('jpeg');
    expect(resolveImageOutput(auto, 'image/jpeg', [...all]).format).toBe('jpeg');
    expect(resolveImageOutput(auto).format).toBe('jpeg');
  });
});

describe('nextImageAttempt', () => {
  const lossy = { lossy: true, scalable: true };

  it('lowers the quality of lossy formats first, down to 0.5', () => {
    expect(nextImageAttempt({ quality: 0.85, scale: 1 }, 2_000_000, 1_000_000, lossy)).toEqual({
      quality: 0.7,
      scale: 1,
    });
    expect(nextImageAttempt({ quality: 0.55, scale: 1 }, 2_000_000, 1_000_000, lossy)).toEqual({
      quality: 0.5,
      scale: 1,
    });
  });

  it('then scales by the root of the size ratio, at least by 0.9', () => {
    const next = nextImageAttempt({ quality: 0.5, scale: 1 }, 4_000_000, 1_000_000, lossy)!;
    expect(next.quality).toBe(0.5);
    expect(next.scale).toBeCloseTo(0.475, 6);
    expect(nextImageAttempt({ quality: 0.5, scale: 0.5 }, 1_010_000, 1_000_000, lossy)!.scale).toBeCloseTo(
      0.45,
      6,
    );
  });

  it('only scales lossless formats', () => {
    const next = nextImageAttempt({ quality: 0.85, scale: 1 }, 4_000_000, 1_000_000, {
      lossy: false,
      scalable: true,
    });
    expect(next).toEqual({ quality: 0.85, scale: expect.closeTo(0.475, 6) });
  });

  it('gives up when nothing is left to lower', () => {
    expect(
      nextImageAttempt({ quality: 0.5, scale: 1 }, 2, 1, { lossy: true, scalable: false }),
    ).toBeUndefined();
    expect(
      nextImageAttempt({ quality: 1, scale: 1 }, 2, 1, { lossy: false, scalable: false }),
    ).toBeUndefined();
  });
});

describe('output.maxFileSize', () => {
  it('accepts whole bytes from 1024 on images', () => {
    expect(() => validateProject(image((p) => (p.output.maxFileSize = 1024)))).not.toThrow();
    for (const v of [1023, 2048.5, NaN]) rejects(image((p) => (p.output.maxFileSize = v)));
  });

  it('is accepted on videos', () => {
    const p = createVideoProject({ uri: videoInfo.uri, info: videoInfo });
    p.output.maxFileSize = 1_000_000;
    expect(() => validateProject(p)).not.toThrow();
  });
});

describe('nextImageAttempt far over the limit', () => {
  it('scales right away when the file is more than 4 times too big', () => {
    const next = nextImageAttempt({ quality: 0.85, scale: 1 }, 5_000_000, 1_000_000, {
      lossy: true,
      scalable: true,
    })!;
    expect(next.quality).toBe(0.85);
    expect(next.scale).toBeCloseTo(Math.sqrt(0.2) * 0.95, 6);
  });
});

describe('nextImageAttempt with an exact size', () => {
  it('still lowers the quality when far over the limit', () => {
    expect(
      nextImageAttempt({ quality: 0.85, scale: 1 }, 5_000_000, 1_000_000, { lossy: true, scalable: false }),
    ).toEqual({ quality: 0.7, scale: 1 });
  });
});
