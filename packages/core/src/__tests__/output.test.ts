import { createVideoProject } from '../model/create';
import { computeRenderPlan } from '../model/geometry';
import { presets, resolveOutputSettings } from '../model/output';
import type { EditProject } from '../model/types';
import { videoInfo } from './fixtures';

function settings(change: (p: EditProject) => void = () => {}) {
  const p = createVideoProject({ uri: videoInfo.uri, info: videoInfo });
  change(p);
  return resolveOutputSettings(p, videoInfo, computeRenderPlan(p, videoInfo));
}

describe('resolveOutputSettings', () => {
  it('defaults to h264, tone-mapping and the source bitrate', () => {
    expect(settings()).toEqual({ codec: 'h264', hdr: 'tonemap', videoBitrate: 4_000_000 });
  });

  it('scales the bitrate with the output area', () => {
    expect(settings((p) => (p.output.maxDimension = 1280)).videoBitrate).toBe(1_777_778);
  });

  it('caps a requested bitrate at what the source can fill', () => {
    expect(settings((p) => (p.output.videoBitrate = 8_000_000)).videoBitrate).toBe(4_000_000);
    expect(settings((p) => (p.output.videoBitrate = 2_000_000)).videoBitrate).toBe(2_000_000);
  });

  // Dropped frames need no bits: a 120 fps clip capped at 60 fps keeps the source's bits per frame.
  it('scales the bitrate down with the frame rate cap', () => {
    const info120 = { ...videoInfo, fps: 120 };
    const at = (change: (p: EditProject) => void) => {
      const p = createVideoProject({ uri: info120.uri, info: info120 });
      change(p);
      return resolveOutputSettings(p, info120, computeRenderPlan(p, info120)).videoBitrate;
    };
    expect(at(() => {})).toBe(2_000_000);
    expect(at((p) => (p.clips[0].speed = 2))).toBe(1_000_000);
    expect(at((p) => (p.output.maxFrameRate = 120))).toBe(4_000_000);
  });

  it('never goes below the floor for tiny outputs', () => {
    expect(settings((p) => (p.output.maxDimension = 64)).videoBitrate).toBe(500_000);
  });

  it('keeps explicit codec and hdr', () => {
    expect(settings((p) => (p.output = { codec: 'hevc', hdr: 'keep' }))).toMatchObject({
      codec: 'hevc',
      hdr: 'keep',
    });
  });
});

describe('maxFileSize', () => {
  it('caps the bitrate so video and audio fit with a margin', () => {
    expect(settings((p) => (p.output.maxFileSize = 2_000_000)).videoBitrate).toBe(1_312_000);
  });

  it('gives a muted clip the audio share', () => {
    const s = settings((p) => {
      p.output.maxFileSize = 2_000_000;
      p.audio.muted = true;
    });
    expect(s.videoBitrate).toBe(1_440_000);
  });

  it('uses the trimmed duration', () => {
    const s = settings((p) => {
      p.output.maxFileSize = 2_000_000;
      p.clips[0].trim = { startMs: 0, endMs: 5000 };
    });
    expect(s.videoBitrate).toBe(2_752_000);
  });

  it('keeps a lower requested bitrate', () => {
    const s = settings((p) => {
      p.output.maxFileSize = 2_000_000;
      p.output.videoBitrate = 1_000_000;
    });
    expect(s.videoBitrate).toBe(1_000_000);
  });

  it('rejects a limit that leaves less than 100 kbps of video', () => {
    expect(() => settings((p) => (p.output.maxFileSize = 200_000))).toThrow(
      expect.objectContaining({ code: 'FILE_TOO_LARGE' }),
    );
  });
});

describe('presets', () => {
  it('matches the social preset', () => {
    expect(presets.social).toEqual({ maxDimension: 1920, videoBitrate: 4_500_000, codec: 'h264' });
  });
});
