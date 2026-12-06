import { needsCompression } from '../model/compress';
import type { MediaInfo } from '../specs/Engine.nitro';

const info = (over: Partial<MediaInfo>): MediaInfo => ({
  uri: 'file:///a.mp4',
  kind: 'video',
  durationMs: 10_000,
  width: 1920,
  height: 1080,
  uprightWidth: 1920,
  uprightHeight: 1080,
  rotation: 0,
  fps: 30,
  videoCodec: 'h264',
  hasAudio: true,
  isHDR: false,
  // 4 Mb/s over 10 s.
  fileSize: 5_000_000,
  mimeType: 'video/mp4',
  ...over,
});

const opts = { maxDimension: 1920, videoBitrate: 4_500_000, slack: 1.2 };

describe('needsCompression', () => {
  it('skips a source within size and bitrate', () => {
    expect(needsCompression(info({}), opts)).toBe(false);
  });

  it('skips a source within the slack', () => {
    // 5.2 Mb/s ≤ 4.5 × 1.2.
    expect(needsCompression(info({ fileSize: 6_500_000 }), opts)).toBe(false);
  });

  it('compresses a source above the slack', () => {
    expect(needsCompression(info({ fileSize: 7_000_000 }), opts)).toBe(true);
  });

  it('compresses a source larger than maxDimension', () => {
    expect(
      needsCompression(info({ width: 3840, height: 2160, uprightWidth: 3840, uprightHeight: 2160 }), opts),
    ).toBe(true);
  });

  it('compresses HDR and HEVC so every player can show it', () => {
    expect(needsCompression(info({ isHDR: true }), opts)).toBe(true);
    expect(needsCompression(info({ videoCodec: 'hevc' }), { ...opts, codec: 'h264' })).toBe(true);
  });

  it('compresses when the size or duration is unknown', () => {
    expect(needsCompression(info({ fileSize: 0 }), opts)).toBe(true);
    expect(needsCompression(info({ durationMs: 0 }), opts)).toBe(true);
  });

  it('compresses sources that are not plain files', () => {
    expect(needsCompression(info({ uri: 'ph://ABC' }), opts)).toBe(true);
    expect(needsCompression(info({ uri: 'content://media/1' }), opts)).toBe(true);
  });

  it('defaults to h264, so a small HEVC source is re-encoded', () => {
    expect(needsCompression(info({ videoCodec: 'hevc' }), opts)).toBe(true);
  });
});
