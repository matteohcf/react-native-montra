import { beforeAll, describe, expect, it } from 'react-native-harness';
import ReactNativeBlobUtil from 'react-native-blob-util';
import { engine, frameAt, probe, thumbnails, type Thumbnail } from '@react-native-montra/core';
import { ensureFixture } from './support/fixtures';
import { rejectsWith } from './support/assert';

const pathOf = (uri: string) => decodeURIComponent(uri.replace(/^file:\/\//, ''));

describe('thumbnails', () => {
  beforeAll(async () => {
    const dir = `${engine.cacheDirectory}/thumbs`;
    if (await ReactNativeBlobUtil.fs.exists(dir)) await ReactNativeBlobUtil.fs.unlink(dir);
  });

  it('thumbnails: concurrent requests for two sources stay apart', async () => {
    const a = await ensureFixture('h264_1080p30_10s.mp4');
    const b = await ensureFixture('quadrants_1280x720_3s.mp4');
    const [[ta], [tb]] = await Promise.all([
      thumbnails(a, { timesMs: [0], maxSize: 168 }),
      thumbnails(b, { timesMs: [0], maxSize: 168 }),
    ]);
    expect(ta!.uri).not.toBe(tb!.uri);
    expect(tb!.width / tb!.height).toBeCloseTo(16 / 9, 1);
  });

  it('thumbnails: count 10', async () => {
    const uri = await ensureFixture('h264_1080p30_10s.mp4');
    const seen: Thumbnail[] = [];
    const result = await thumbnails(uri, { count: 10, maxSize: 200 }, (t) => seen.push(t));
    expect(result).toHaveLength(10);
    expect(seen).toHaveLength(10);
    for (const t of result) {
      expect(await ReactNativeBlobUtil.fs.exists(pathOf(t.uri))).toBe(true);
      expect(Math.max(t.width, t.height)).toBeLessThanOrEqual(200);
      expect(t.cached).toBe(false);
    }
    // Evenly spaced over the probed duration, which some ffmpeg builds make 10020 ms.
    const step = (await probe(uri)).durationMs / 10;
    expect(result.map((t, i) => Math.abs(t.requestedTimeMs - i * step) <= 1)).toEqual(Array(10).fill(true));
  });

  it('thumbnails: second call cached', async () => {
    const uri = await ensureFixture('h264_1080p30_10s.mp4');
    const result = await thumbnails(uri, { count: 10, maxSize: 200 });
    expect(result.every((t) => t.cached)).toBe(true);
  });

  it('thumbnails: upright', async () => {
    const [t] = await thumbnails(await ensureFixture('h264_rot90_6s.mp4'), { timesMs: [1000], maxSize: 200 });
    expect(t!.height).toBeGreaterThan(t!.width);
  });

  it('thumbnails: 8K HEVC decodes where the device has a decoder for it', async () => {
    const uri = await ensureFixture('hevc_8k_1s.mp4');
    const result = await thumbnails(uri, { timesMs: [0, 500], maxSize: 160 }).catch((e: Error) => {
      // Emulators and older phones have no 8K decoder at all.
      if (/no decoder for/.test(e.message)) return undefined;
      throw e;
    });
    if (!result) return;
    expect(result).toHaveLength(2);
    expect(result[0]!.width).toBe(160);
  });

  it('thumbnails: times beyond duration clamp', async () => {
    const result = await thumbnails(await ensureFixture('h264_1080p30_10s.mp4'), {
      timesMs: [20000],
      maxSize: 120,
    });
    expect(result).toHaveLength(1);
    expect(result[0]!.actualTimeMs).toBeGreaterThanOrEqual(9900);
    expect(result[0]!.actualTimeMs).toBeLessThanOrEqual(10000);
  });

  it('thumbnails: spread frames stay within half the spacing', async () => {
    const result = await thumbnails(await ensureFixture('h264_1080p30_10s.mp4'), { count: 10, maxSize: 120 });
    for (const t of result) expect(Math.abs(t.actualTimeMs - t.requestedTimeMs)).toBeLessThanOrEqual(500);
  });

  it('thumbnails: tolerance follows the whole request, not its cache misses', async () => {
    const uri = await ensureFixture('h264_360p_gop10s_20s.mp4');
    const dense = Array.from({ length: 9 }, (_, i) => 9000 + i * 250);
    await thumbnails(uri, { timesMs: dense, maxSize: 120 });
    // Only 2000 and 18000 miss the cache; this request's spacing is still 250 ms.
    const result = await thumbnails(uri, { timesMs: [2000, ...dense, 18_000], maxSize: 120 });
    for (const t of result) expect(Math.abs(t.actualTimeMs - t.requestedTimeMs)).toBeLessThanOrEqual(125);
  });

  it('thumbnails: long video', async () => {
    const uri = await ensureFixture('h264_360p_10min.mp4');
    const start = Date.now();
    const result = await thumbnails(uri, { count: 10, maxSize: 160 });
    expect(result).toHaveLength(10);
    expect(Date.now() - start).toBeLessThan(3000);
  });

  it('frameAt: exact', async () => {
    const t = await frameAt(await ensureFixture('h264_1080p30_10s.mp4'), 5000, { maxSize: 512 });
    expect(Math.abs(t.actualTimeMs - 5000)).toBeLessThanOrEqual(34);
    expect(Math.max(t.width, t.height)).toBeLessThanOrEqual(512);
    expect(await ReactNativeBlobUtil.fs.exists(pathOf(t.uri))).toBe(true);
  });

  it('thumbnails: invalid arguments', async () => {
    const uri = await ensureFixture('h264_1080p30_10s.mp4');
    await rejectsWith(thumbnails(uri, { count: 0, maxSize: 200 }), 'INVALID_ARGUMENT');
    await rejectsWith(thumbnails(uri, { timesMs: [-1], maxSize: 200 }), 'INVALID_ARGUMENT');
    await rejectsWith(frameAt(uri, 0, { maxSize: 0 }), 'INVALID_ARGUMENT');
  });

  it('thumbnails: huge times clamp', async () => {
    const uri = await ensureFixture('h264_1080p30_10s.mp4');
    const [t] = await thumbnails(uri, { timesMs: [1e19], maxSize: 64 });
    expect(t!.actualTimeMs).toBeGreaterThanOrEqual(9900);
    const exact = await frameAt(uri, 1e19, { maxSize: 64 });
    expect(exact.actualTimeMs).toBeGreaterThanOrEqual(9900);
  });

  it('thumbnails: concurrent identical requests', async () => {
    const uri = await ensureFixture('h264_1080p30_10s.mp4');
    const request = () => thumbnails(uri, { timesMs: [500, 1500, 2500], maxSize: 97 });
    const [a, b] = await Promise.all([request(), request()]);
    expect(a.map((t) => t.uri)).toEqual(b.map((t) => t.uri));
    for (const t of a) expect(await ReactNativeBlobUtil.fs.exists(pathOf(t.uri))).toBe(true);
  });
});
