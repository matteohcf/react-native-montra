jest.mock('../engine', () => ({ engine: {} }));
jest.mock('../capabilities', () => ({ capabilities: () => ({ hdrEncoding: false }) }));

import { MontraError } from '../errors';
import { transcodeRequest } from '../export';
import { createImageProject, createVideoProject } from '../model/create';
import { computeRenderPlan } from '../model/geometry';
import { outputDurationMs, resolveOutputSettings } from '../model/output';
import { isPassthroughEligible } from '../model/passthrough';
import type { EditProject } from '../model/types';
import { validateProject } from '../model/validate';
import { imageInfo, videoInfo } from './fixtures';

const video = (speed?: number) => {
  const p = createVideoProject({ uri: videoInfo.uri, info: videoInfo });
  p.clips[0].trim = { startMs: 1000, endMs: 5000 };
  if (speed !== undefined) p.clips[0].speed = speed;
  return p;
};
const range = { uri: videoInfo.uri, startMs: 1000, endMs: 5000, muted: false };

describe('clip speed', () => {
  it('accepts 0.25..4 on videos', () => {
    for (const s of [0.25, 0.5, 1, 1.5, 4]) expect(() => validateProject(video(s))).not.toThrow();
  });

  it('rejects out of range, non finite, and images', () => {
    for (const s of [0.2, 4.1, 0, -1, NaN, Infinity])
      expect(() => validateProject(video(s))).toThrow(MontraError);
    const image: EditProject = createImageProject({ uri: imageInfo.uri, info: imageInfo });
    image.clips[0].speed = 2;
    expect(() => validateProject(image)).toThrow(MontraError);
  });

  it('output duration is the trimmed span divided by the speed', () => {
    expect(outputDurationMs(video(), videoInfo)).toBe(4000);
    expect(outputDurationMs(video(2), videoInfo)).toBe(2000);
    expect(outputDurationMs(video(0.5), videoInfo)).toBe(8000);
  });

  it('never passes through when the speed changes', () => {
    expect(isPassthroughEligible(video(), videoInfo)).toBe(true);
    expect(isPassthroughEligible(video(1), videoInfo)).toBe(true);
    expect(isPassthroughEligible(video(2), videoInfo)).toBe(false);
  });

  it('maxFileSize budgets the output duration', () => {
    const bitrate = (p: EditProject) => {
      p.output.maxFileSize = 1_000_000;
      return resolveOutputSettings(p, videoInfo, computeRenderPlan(p, videoInfo)).videoBitrate;
    };
    expect(bitrate(video(2))).toBe(Math.floor((1_000_000 * 8 * 0.9) / 2 - 128_000));
  });

  it('travels in the transcode request, 1 when absent', () => {
    expect(transcodeRequest(video(), videoInfo, range).speed).toBe(1);
    expect(transcodeRequest(video(0.5), videoInfo, range).speed).toBe(0.5);
  });
});
