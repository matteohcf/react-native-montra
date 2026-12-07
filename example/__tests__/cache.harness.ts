import { describe, expect, it } from 'react-native-harness';
import ReactNativeBlobUtil from 'react-native-blob-util';
import {
  cache,
  createImageProject,
  exportProject,
  processImage,
  thumbnails,
} from '@react-native-montra/core';
import { rejectsWith } from './support/assert';
import { ensureFixture } from './support/fixtures';
import { nearlyFull, videoProject } from './support/projects';

const A = 'h264_1080p30_10s.mp4';
const B = 'hevc_1080p30_5s.mp4';
const DEFAULTS = { maxBytes: 100 * 1024 * 1024, maxAgeMs: 7 * 24 * 3600 * 1000, exportsMaxAgeMs: 0 };

const thumbs = async (file: string) => thumbnails(await ensureFixture(file), { count: 3, maxSize: 160 });
const exists = (uri: string) =>
  ReactNativeBlobUtil.fs.exists(decodeURIComponent(uri.replace(/^file:\/\//, '')));
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

// Every test leaves the global limits at their defaults, so other suites see a normal cache.
const withDefaults = async (body: () => Promise<void>) => {
  try {
    await body();
  } finally {
    await cache.configure(DEFAULTS);
  }
};

describe('cache', () => {
  it('cache: remove deletes a render and refuses files outside', async () => {
    const { uri } = await processImage(
      createImageProject({ uri: await ensureFixture('img_quadrants_1200x800.jpg') }),
    );
    const path = decodeURIComponent(uri.replace(/^file:\/\//, ''));
    expect(await ReactNativeBlobUtil.fs.exists(path)).toBe(true);
    await cache.remove(uri);
    expect(await ReactNativeBlobUtil.fs.exists(path)).toBe(false);
    await cache.remove(uri);
    await rejectsWith(
      cache.remove(`file://${ReactNativeBlobUtil.fs.dirs.DocumentDir}/x.jpg`),
      'INVALID_ARGUMENT',
    );
  });

  it('cache: size counts thumbs', async () => {
    await thumbs(A);
    const size = await cache.size();
    expect(size.thumbs).toBeGreaterThan(0);
    expect(size.total).toBe(size.thumbs + size.exports + size.tmp);
  });

  it('cache: size after clear', async () => {
    await thumbs(A);
    await cache.clear('thumbs');
    expect((await cache.size()).thumbs).toBe(0);
    expect((await thumbs(A)).every((t) => !t.cached)).toBe(true);
  });

  it('cache: clear exports', async () => {
    const { uri } = await exportProject(await videoProject(A, nearlyFull)).promise;
    await cache.clear('exports');
    expect(await exists(uri)).toBe(false);
    expect((await cache.size()).exports).toBe(0);
  });

  it('cache: clear during export', async () => {
    const job = exportProject(await videoProject(A, nearlyFull));
    await sleep(100);
    await cache.clear('all');
    const { uri } = await job.promise;
    expect(await exists(uri)).toBe(true);
  });

  it('cache: tiny budget keeps current batch', () =>
    withDefaults(async () => {
      await cache.configure({ maxBytes: 1 });
      const a = await thumbs(A);
      const b = await thumbs(B);
      for (const t of b) expect(await exists(t.uri)).toBe(true);
      for (const t of a) expect(await exists(t.uri)).toBe(false);
    }));

  it('cache: hit refreshes recency', () =>
    withDefaults(async () => {
      await cache.clear('thumbs');
      await thumbs(A);
      const sizeA = (await cache.size()).thumbs;
      await sleep(1100); // mtime resolution on some file systems is one second
      await thumbs(B);
      await sleep(1100);
      expect((await thumbs(A)).every((t) => t.cached)).toBe(true);
      await cache.configure({ maxBytes: sizeA });
      expect((await thumbs(A)).every((t) => t.cached)).toBe(true);
      expect((await thumbs(B)).every((t) => !t.cached)).toBe(true);
    }));

  it('cache: concurrent calls under a tiny budget', () =>
    withDefaults(async () => {
      await cache.clear('thumbs');
      await cache.configure({ maxBytes: 1 });
      const files = [];
      for (const f of [A, B, 'h264_noaudio_5s.mp4', 'quadrants_1280x720_3s.mp4'])
        files.push(await ensureFixture(f));
      for (let round = 0; round < 3; round++) {
        const sizes = [120, 140, 160, 180];
        await Promise.all(files.flatMap((f) => sizes.map((maxSize) => thumbnails(f, { count: 4, maxSize }))));
      }
    }));

  it('cache: clear during thumbnails', async () => {
    await cache.clear('thumbs');
    const pending = thumbnails(await ensureFixture(A), { count: 12, maxSize: 200 });
    await sleep(30);
    await cache.clear('thumbs');
    const result = await pending;
    for (const t of result) expect(await exists(t.uri)).toBe(true);
  });

  it('cache: max age', () =>
    withDefaults(async () => {
      await thumbs(A);
      await sleep(50);
      await cache.configure({ maxAgeMs: 1 });
      expect((await cache.size()).thumbs).toBe(0);
    }));

  it('cache: exports max age', () =>
    withDefaults(async () => {
      const { uri } = await exportProject(await videoProject(A, nearlyFull)).promise;
      await sleep(50);
      await cache.configure({ exportsMaxAgeMs: 1 });
      expect(await exists(uri)).toBe(false);
    }));
});
