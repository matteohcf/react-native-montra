import { describe, expect, it } from 'react-native-harness';
import { compressVideo, probe } from '@react-native-montra/core';
import { ensureFixture } from './support/fixtures';
import { rejectsWith } from './support/assert';

describe('compress', () => {
  it('compress: small source passes through', async () => {
    const uri = await ensureFixture('h264_360p_10min.mp4');
    let last = 0;
    const result = await compressVideo(uri, { onProgress: (p) => (last = p) }).promise;
    expect(result.compressed).toBe(false);
    expect(result.uri).toBe(uri);
    // The source is the user's file: nothing may mark it as a Montra export to delete.
    expect(result.passthrough).toBe(false);
    expect(last).toBe(1);
  });

  it('compress: 1080p source scaled to 1280', async () => {
    const uri = await ensureFixture('h264_1080p30_10s.mp4');
    const result = await compressVideo(uri, { maxDimension: 1280, videoBitrate: 2_000_000 }).promise;
    expect(result.compressed).toBe(true);
    const info = await probe(result.uri);
    expect(Math.max(info.width, info.height)).toBe(1280);
    expect(info.videoCodec).toBe('h264');
  });

  it('compress: cancel during probe rejects', async () => {
    const uri = await ensureFixture('h264_360p_10min.mp4');
    const job = compressVideo(uri);
    job.cancel();
    await rejectsWith(job.promise, 'CANCELLED');
  });
});
