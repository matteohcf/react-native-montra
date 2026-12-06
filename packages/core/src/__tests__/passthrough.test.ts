import { createVideoProject } from '../model/create';
import { isPassthroughEligible } from '../model/passthrough';
import type { EditProject } from '../model/types';
import type { MediaInfo } from '../specs/Engine.nitro';
import { videoInfo } from './fixtures';

function project(change: (p: EditProject) => void = () => {}): EditProject {
  const p = createVideoProject({ uri: videoInfo.uri, info: videoInfo });
  change(p);
  return p;
}

describe('isPassthroughEligible', () => {
  it('accepts the identity project', () => {
    expect(isPassthroughEligible(project(), videoInfo)).toBe(true);
  });

  it('accepts a file limit only when the trimmed share of the source fits', () => {
    expect(
      isPassthroughEligible(
        project((p) => (p.output.maxFileSize = 6_000_000)),
        videoInfo,
      ),
    ).toBe(true);
    expect(
      isPassthroughEligible(
        project((p) => (p.output.maxFileSize = 4_000_000)),
        videoInfo,
      ),
    ).toBe(false);
    const half = project((p) => {
      p.output.maxFileSize = 3_000_000;
      p.clips[0].trim = { startMs: 0, endMs: 5000 };
    });
    expect(isPassthroughEligible(half, videoInfo)).toBe(true);
  });

  it('accepts a trim and mute', () => {
    const p = project((p) => {
      p.clips[0].trim = { startMs: 1000, endMs: 4000 };
      p.audio.muted = true;
    });
    expect(isPassthroughEligible(p, videoInfo)).toBe(true);
  });

  it.each<[string, (p: EditProject) => void]>([
    ['crop', (p) => (p.clips[0].transform.crop = { x: 0, y: 0, width: 0.5, height: 0.5 })],
    ['rotation', (p) => (p.clips[0].transform.rotation = 90)],
    ['flipH', (p) => (p.clips[0].transform.flipH = true)],
    ['flipV', (p) => (p.clips[0].transform.flipV = true)],
    ['codec mismatch', (p) => (p.output.codec = 'hevc')],
    ['smaller maxDimension', (p) => (p.output.maxDimension = 1280)],
    ['bitrate below source', (p) => (p.output.videoBitrate = 1_000_000)],
  ])('rejects %s', (_, change) => {
    expect(isPassthroughEligible(project(change), videoInfo)).toBe(false);
  });

  it('accepts a full-frame crop', () => {
    const p = project((p) => (p.clips[0].transform.crop = { x: 0, y: 0, width: 1, height: 1 }));
    expect(isPassthroughEligible(p, videoInfo)).toBe(true);
  });

  it('accepts matching codec, large enough maxDimension and bitrate', () => {
    const p = project((p) => (p.output = { codec: 'h264', maxDimension: 1920, videoBitrate: 4_000_000 }));
    expect(isPassthroughEligible(p, videoInfo)).toBe(true);
  });

  it('rejects HDR unless hdr is keep', () => {
    const hdr: MediaInfo = { ...videoInfo, isHDR: true };
    expect(isPassthroughEligible(project(), hdr)).toBe(false);
    expect(
      isPassthroughEligible(
        project((p) => (p.output.hdr = 'keep')),
        hdr,
      ),
    ).toBe(true);
  });
});

describe('isPassthroughEligible with adjust', () => {
  it('rejects a non-neutral adjust and keeps a neutral one', () => {
    expect(
      isPassthroughEligible(
        project((p) => (p.clips[0].adjust = { saturation: 0.2 })),
        videoInfo,
      ),
    ).toBe(false);
    expect(
      isPassthroughEligible(
        project((p) => (p.clips[0].adjust = { saturation: 0 })),
        videoInfo,
      ),
    ).toBe(true);
  });
});

describe('isPassthroughEligible with straighten', () => {
  it('rejects a straightened clip', () => {
    expect(
      isPassthroughEligible(
        project((p) => (p.clips[0].transform.straighten = 5)),
        videoInfo,
      ),
    ).toBe(false);
    expect(
      isPassthroughEligible(
        project((p) => (p.clips[0].transform.straighten = 0)),
        videoInfo,
      ),
    ).toBe(true);
  });
});
