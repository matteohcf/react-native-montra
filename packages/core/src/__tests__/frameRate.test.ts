jest.mock('../engine', () => ({ engine: {} }));
jest.mock('../capabilities', () => ({ capabilities: () => ({ hdrEncoding: false }) }));

import { MontraError } from '../errors';
import { transcodeRequest } from '../export';
import { createImageProject, createVideoProject } from '../model/create';
import { computeRenderPlan } from '../model/geometry';
import { fitBudget } from '../model/output';
import { isPassthroughEligible } from '../model/passthrough';
import { validateProject } from '../model/validate';
import { imageInfo, videoInfo } from './fixtures';

const info60 = { ...videoInfo, fps: 59.94 };
const video = (change: (p: ReturnType<typeof createVideoProject>) => void = () => {}, info = videoInfo) => {
  const p = createVideoProject({ uri: info.uri, info });
  change(p);
  return p;
};
const range = { uri: videoInfo.uri, startMs: 0, endMs: 10_000, muted: false };

describe('output.maxFrameRate', () => {
  it('accepts 1..240 on videos and rejects the rest', () => {
    for (const r of [1, 24, 30, 240])
      expect(() => validateProject(video((p) => (p.output.maxFrameRate = r)))).not.toThrow();
    for (const r of [0, 241, NaN, -5])
      expect(() => validateProject(video((p) => (p.output.maxFrameRate = r)))).toThrow(MontraError);
    const image = createImageProject({ uri: imageInfo.uri, info: imageInfo });
    image.output.maxFrameRate = 30;
    expect(() => validateProject(image)).toThrow(MontraError);
  });

  // Above 60 fps most phones cannot play the file back smoothly, and the extra frames only cost bytes.
  it('caps at 60 fps when unset and the clip plays faster', () => {
    const info120 = { ...videoInfo, fps: 120 };
    expect(
      transcodeRequest(
        video(() => {}, info120),
        info120,
        range,
      ).maxFrameRate,
    ).toBe(60);
    expect(
      transcodeRequest(
        video((p) => (p.clips[0].speed = 4)),
        videoInfo,
        range,
      ).maxFrameRate,
    ).toBe(60);
    expect(
      transcodeRequest(
        video((p) => (p.clips[0].speed = 2)),
        videoInfo,
        range,
      ).maxFrameRate,
    ).toBe(0);
    expect(
      transcodeRequest(
        video((p) => (p.output.maxFrameRate = 240), info120),
        info120,
        range,
      ).maxFrameRate,
    ).toBe(240);
  });

  it('travels in the transcode request, 0 when unset', () => {
    expect(transcodeRequest(video(), videoInfo, range).maxFrameRate).toBe(0);
    expect(
      transcodeRequest(
        video((p) => (p.output.maxFrameRate = 24)),
        videoInfo,
        range,
      ).maxFrameRate,
    ).toBe(24);
  });

  it('blocks passthrough only below the source rate', () => {
    expect(
      isPassthroughEligible(
        video((p) => (p.output.maxFrameRate = 30)),
        videoInfo,
      ),
    ).toBe(true);
    expect(
      isPassthroughEligible(
        video((p) => (p.output.maxFrameRate = 30), info60),
        info60,
      ),
    ).toBe(false);
  });
});

describe('fitBudget', () => {
  const tight = (info = videoInfo) => {
    const p = video((q) => (q.output.maxFileSize = 500_000), info);
    return fitBudget(p, info, computeRenderPlan(p, info));
  };

  it('drops a 60 fps source to 30 fps before shrinking the frame', () => {
    const at60 = tight(info60);
    const at30 = tight();
    expect(at60.maxFrameRate).toBe(30);
    expect(at30.maxFrameRate).toBeUndefined();
    expect(at60.maxDimension).toBe(at30.maxDimension);
  });

  it('changes nothing when the budget is enough', () => {
    const p = video((q) => (q.output.maxFileSize = 50_000_000), info60);
    expect(fitBudget(p, info60, computeRenderPlan(p, info60))).toEqual({});
  });

  it('leaves a low-bitrate source alone when the limit is not what binds', () => {
    // 1080p60 at 2 Mbps: few bits per pixel already, and a 500 MB limit changes nothing.
    const thin = { ...info60, fileSize: (2_000_000 * info60.durationMs) / 8000 };
    const p = video((q) => (q.output.maxFileSize = 500_000_000), thin);
    expect(fitBudget(p, thin, computeRenderPlan(p, thin))).toEqual({});
  });

  it('counts the speed in the output frame rate', () => {
    const p = video((q) => {
      q.output.maxFileSize = 500_000;
      q.clips[0].speed = 2;
    });
    expect(fitBudget(p, videoInfo, computeRenderPlan(p, videoInfo)).maxFrameRate).toBe(30);
  });
});
