import { createVideoProject } from '../model/create';
import { validateProject } from '../model/validate';
import { MontraError } from '../errors';
import type { EditProject } from '../model/types';
import { videoInfo } from './fixtures';

const base = () => createVideoProject({ uri: videoInfo.uri, info: videoInfo });

function expectInvalid(mutate: (p: EditProject) => void) {
  const p = base();
  mutate(p);
  try {
    validateProject(p);
  } catch (e) {
    expect(e).toBeInstanceOf(MontraError);
    expect((e as MontraError).code).toBe('INVALID_PROJECT');
    return;
  }
  throw new Error('expected validateProject to throw');
}

const clip = (p: EditProject) => p.clips[0];

describe('validateProject', () => {
  it('accepts a fresh video project', () => {
    expect(() => validateProject(base())).not.toThrow();
  });

  it('accepts a trim inside the duration', () => {
    const p = base();
    clip(p).trim = { startMs: 0, endMs: 10000 };
    expect(() => validateProject(p)).not.toThrow();
  });

  it('rejects a negative trim start', () =>
    expectInvalid((p) => (clip(p).trim = { startMs: -1, endMs: 5000 })));
  it('rejects start >= end', () => expectInvalid((p) => (clip(p).trim = { startMs: 5000, endMs: 5000 })));
  it('rejects a non-finite trim end even without media info', () => {
    const p = createVideoProject({ uri: 'file:///a.mp4' });
    clip(p).trim = { startMs: 0, endMs: Infinity };
    expect(() => validateProject(p)).toThrow(MontraError);
  });
  it('rejects end beyond duration', () =>
    expectInvalid((p) => (clip(p).trim = { startMs: 0, endMs: 10001 })));

  it('skips the duration check when info is missing', () => {
    const p = createVideoProject({ uri: 'file:///a.mp4' });
    clip(p).trim = { startMs: 0, endMs: 999_999 };
    expect(() => validateProject(p)).not.toThrow();
  });

  it.each([
    [{ x: -0.1, y: 0, width: 0.5, height: 0.5 }],
    [{ x: 0, y: 1.1, width: 0.5, height: 0.5 }],
    [{ x: 0.6, y: 0, width: 0.5, height: 0.5 }],
    [{ x: 0, y: 0.6, width: 0.5, height: 0.5 }],
    [{ x: 0, y: 0, width: 0, height: 0.5 }],
    [{ x: 0, y: 0, width: 0.5, height: -1 }],
  ])('rejects crop %j', (crop) => expectInvalid((p) => (clip(p).transform.crop = crop)));

  it('accepts a full-frame crop', () => {
    const p = base();
    clip(p).transform.crop = { x: 0, y: 0, width: 1, height: 1 };
    expect(() => validateProject(p)).not.toThrow();
  });

  it('rejects rotation 45', () => expectInvalid((p) => (clip(p).transform.rotation = 45 as 0)));

  it('rejects a cover outside the trim range', () =>
    expectInvalid((p) => {
      clip(p).trim = { startMs: 2000, endMs: 5000 };
      p.cover = { timeMs: 6000 };
    }));
  it('rejects a cover beyond duration without trim', () =>
    expectInvalid((p) => (p.cover = { timeMs: 10001 })));
  it('accepts a cover inside the trim range', () => {
    const p = base();
    clip(p).trim = { startMs: 2000, endMs: 5000 };
    p.cover = { timeMs: 3000 };
    expect(() => validateProject(p)).not.toThrow();
  });

  it('rejects maxDimension <= 0', () => expectInvalid((p) => (p.output.maxDimension = 0)));
  it('rejects videoBitrate <= 0', () => expectInvalid((p) => (p.output.videoBitrate = -5)));
  it('rejects zero clips', () => expectInvalid((p) => (p.clips = [] as unknown as EditProject['clips'])));
  it('rejects two clips', () =>
    expectInvalid((p) => (p.clips = [clip(p), clip(p)] as unknown as EditProject['clips'])));
  it('rejects non-empty layers', () => expectInvalid((p) => (p.layers = [{}] as unknown as [])));
  it('rejects trim on an image project', () =>
    expectInvalid((p) => {
      p.kind = 'image';
      clip(p).trim = { startMs: 0, endMs: 1000 };
    }));
});

describe('validateProject adjust', () => {
  it.each([1.5, -1.01, NaN, Infinity])('rejects %p', (v) => {
    expectInvalid((p) => (clip(p).adjust = { contrast: v }));
  });
  it('accepts the range ends', () => {
    const p = base();
    clip(p).adjust = { brightness: -1, contrast: 1, saturation: 0.5, warmth: -0.5 };
    expect(() => validateProject(p)).not.toThrow();
  });
});
