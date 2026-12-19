import { createRef, type ReactNode } from 'react';
import { Platform, View } from 'react-native';
import { describe, expect, it } from 'react-native-harness';
import { render } from './support/render';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import {
  cache,
  capabilities,
  createImageProject,
  createVideoProject,
  exportProject,
  presets,
  probe,
  processImage,
  thumbnails,
  type EditProject,
  type MontraError,
} from '@react-native-montra/core';
import { VideoEditor, type VideoEditorHandle } from '@react-native-montra/ui';
import { propsBelow } from './support/fiber';
import { ensureFixture } from './support/fixtures';
import { quadrantsOf, SOURCE, transformQuadrants } from './support/quadrants';
import type { Measurable } from './support/screen';
import { wait, waitFor } from './support/wait';

// Heavy media from scripts/heavy-fixtures.mjs, served by scripts/stress.sh. Run: yarn stress:ios|android.
const LONG = 'h264_720p30_30min.mp4';
const HEVC4K60 = 'hevc_2160p60_30s.mp4';
const HDR10 = 'hevc_hdr10_2160p_10s.mov';
const ROT4K = 'h264_2160p30_rot90_20s.mp4';
const VFR = 'h264_1080p_vfr_2min.mp4';
const HUGE = 'img_8000x6000.png';
const VIDEOS = [LONG, HEVC4K60, HDR10, ROT4K, VFR];

// The Android emulator has no 10-bit HEVC decoder: there HDR10 must fail cleanly, as in hdr.harness.ts.
async function orNoDecoder<T>(file: string, run: () => Promise<T>): Promise<T | undefined> {
  try {
    return await run();
  } catch (e) {
    if (Platform.OS === 'android' && file === HDR10 && (e as MontraError).code === 'UNSUPPORTED_FORMAT')
      return undefined;
    throw e;
  }
}

async function project(file: string, change: (p: EditProject) => void = () => {}) {
  const p = createVideoProject({ uri: await ensureFixture(file) });
  change(p);
  return p;
}

function Screen({ children, onRef }: { children: ReactNode; onRef?: (v: Measurable | null) => void }) {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <View ref={onRef} style={{ flex: 1 }}>
        {children}
      </View>
    </GestureHandlerRootView>
  );
}

const hasThumbnail = (props: Record<string, unknown>) =>
  typeof (props.source as { uri?: string } | undefined)?.uri === 'string' &&
  (props.source as { uri: string }).uri.includes('/thumbs/');

describe('stress', () => {
  // Downloads first, so the timings below exclude them.
  it('stress: download', async () => {
    for (const file of [...VIDEOS, HUGE]) await ensureFixture(file);
  });

  const expected: Record<
    string,
    { w: number; h: number; rotation: number; durationMs: number; hdr: boolean }
  > = {
    [LONG]: { w: 1280, h: 720, rotation: 0, durationMs: 1_800_000, hdr: false },
    [HEVC4K60]: { w: 3840, h: 2160, rotation: 0, durationMs: 30_000, hdr: false },
    [HDR10]: { w: 3840, h: 2160, rotation: 0, durationMs: 10_000, hdr: true },
    [ROT4K]: { w: 3840, h: 2160, rotation: 90, durationMs: 20_000, hdr: false },
    [VFR]: { w: 1920, h: 1080, rotation: 0, durationMs: 120_000, hdr: false },
  };
  for (const file of VIDEOS) {
    it(`stress: probe ${file}`, async () => {
      const uri = await ensureFixture(file);
      const started = Date.now();
      const info = await probe(uri);
      const ms = Date.now() - started;
      const e = expected[file]!;
      expect([info.width, info.height, info.rotation, info.isHDR]).toEqual([e.w, e.h, e.rotation, e.hdr]);
      expect(Math.abs(info.durationMs - e.durationMs)).toBeLessThan(200);
      expect(ms).toBeLessThan(2000);
    });
  }

  for (const file of VIDEOS) {
    it(`stress: 30 thumbnails ${file}`, async () => {
      const uri = await ensureFixture(file);
      await cache.clear('thumbs');
      const thumbs = await orNoDecoder(file, () => thumbnails(uri, { count: 30, maxSize: 200 }));
      if (!thumbs) return;
      expect(thumbs.length).toBe(30);
      for (const t of thumbs) expect(Math.max(t.width, t.height)).toBeLessThanOrEqual(200);
    });
  }

  it('stress: 30 min excerpt', async () => {
    const p = await project(LONG, (x) => {
      x.clips[0].trim = { startMs: 600_000, endMs: 610_000 };
    });
    const result = await exportProject(p).promise;
    expect(result.passthrough).toBe(true);
    expect(Math.abs((await probe(result.uri)).durationMs - 10_000)).toBeLessThan(150);
  });

  // Emulators encode far below real time: cancel early, the point is the cleanup.
  it('stress: 30 min full social, cancel at 2 %', async () => {
    const p = await project(LONG, (x) => Object.assign(x.output, presets.social, { maxDimension: 640 }));
    const before = (await cache.size()).tmp;
    let progress = 0;
    const job = exportProject(p, { onProgress: (v) => (progress = v) });
    let error: MontraError | undefined;
    job.promise.catch((e: MontraError) => (error = e));
    await waitFor(() => (progress >= 0.02 ? true : undefined), 90_000);
    job.cancel();
    await waitFor(() => error, 10_000);
    expect(error!.code).toBe('CANCELLED');
    await wait(500);
    expect((await cache.size()).tmp).toBeLessThanOrEqual(before);
  });

  it('stress: 4k60 hevc social', async () => {
    // 10 s: the emulator decodes 4K60 HEVC in software, far below real time.
    const p = await project(HEVC4K60, (x) => {
      x.clips[0].trim = { startMs: 5000, endMs: 15_000 };
      Object.assign(x.output, presets.social);
    });
    const result = await exportProject(p).promise;
    const info = await probe(result.uri);
    expect(Math.max(info.uprightWidth, info.uprightHeight)).toBe(1920);
    expect(Math.abs(info.durationMs - 10_000)).toBeLessThan(150);
    // Container bitrate: 4.5 Mb/s video plus audio and muxing. The iOS Simulator's encoder overshoots at 60 fps
    // (see docs/operations/03_stress.md); macOS VideoToolbox, through the same pipeline, does not. Android 12+
    // phones raise low VBR bitrates to their own floor (docs/guides/recipes.md), so only the emulator is held to it.
    if (Platform.OS === 'android' && /sdk_gphone/.test(Platform.constants.Model))
      expect((info.fileSize * 8) / (info.durationMs / 1000)).toBeLessThan(4_500_000 * 1.25);
  });

  it('stress: hdr tonemap', async () => {
    const p = await project(HDR10, (x) => Object.assign(x.output, { maxDimension: 1920, hdr: 'tonemap' }));
    const result = await orNoDecoder(HDR10, () => exportProject(p).promise);
    if (!result) return;
    expect(result.hdr).toBe(false);
    expect((await probe(result.uri)).isHDR).toBe(false);
  });

  it('stress: hdr keep', async () => {
    const p = await project(HDR10, (x) =>
      Object.assign(x.output, { maxDimension: 1920, hdr: 'keep', codec: 'hevc' }),
    );
    const outcome = await exportProject(p).promise.then(
      async (r) => ({ hdr: r.hdr, probed: (await probe(r.uri)).isHDR }),
      (e: MontraError) => ({ code: e.code }),
    );
    // The result reports what the file is; HDR is kept wherever the device can encode it.
    if ('code' in outcome) expect(outcome.code).toMatch(/^UNSUPPORTED_/);
    else expect(outcome).toEqual({ hdr: capabilities().hdrEncoding, probed: capabilities().hdrEncoding });
  });

  it('stress: rotated 4k crop', async () => {
    // Upright the source is 2160x3840; a centered square, then a quarter turn.
    const p = await project(ROT4K, (x) => {
      x.clips[0].trim = { startMs: 0, endMs: 3000 };
      x.clips[0].transform = {
        crop: { x: 0, y: 0.21875, width: 1, height: 0.5625 },
        rotation: 90,
        flipH: false,
        flipV: false,
      };
      x.output.maxDimension = 1080;
    });
    const result = await exportProject(p).promise;
    expect(result.width).toBe(result.height);
    expect(await quadrantsOf(result.uri)).toEqual(
      transformQuadrants(SOURCE, { rotation: 180, flipH: false, flipV: false }),
    );
  });

  it('stress: vfr excerpt', async () => {
    const p = await project(VFR, (x) => {
      x.clips[0].trim = { startMs: 3000, endMs: 13_000 };
      x.clips[0].transform.crop = { x: 0, y: 0, width: 0.99, height: 0.99 };
    });
    const result = await exportProject(p).promise;
    expect(Math.abs((await probe(result.uri)).durationMs - 10_000)).toBeLessThan(150);
  });

  it('stress: huge image', async () => {
    const p = createImageProject({ uri: await ensureFixture(HUGE) });
    Object.assign(p.output, { maxDimension: 4096, format: 'jpeg' });
    const started = Date.now();
    const result = await processImage(p);
    const ms = Date.now() - started;
    expect([result.width, result.height]).toEqual([4096, 3072]);
    expect(ms).toBeLessThan(5000);
  });

  for (const file of [HEVC4K60, LONG]) {
    it(`stress: editor first thumbnail ${file}`, async () => {
      const uri = await ensureFixture(file);
      await cache.clear('thumbs');
      let container: Measurable | null = null;
      await render(
        <Screen onRef={(v) => void (container = v)}>
          <VideoEditor key={file} source={uri} maxDurationMs={60_000} onDone={() => {}} />
        </Screen>,
      );
      await waitFor(() => {
        try {
          return container && propsBelow(container, hasThumbnail) ? true : undefined;
        } catch {
          return undefined;
        }
      }, 30_000);
    });
  }

  it('stress: remount x20', async () => {
    const uri = await ensureFixture(HEVC4K60);
    const before = await cache.size();
    const mount = async (i: number) => {
      const ref = createRef<VideoEditorHandle>();
      await render(
        <Screen>
          <VideoEditor key={i} ref={ref} source={uri} onDone={() => {}} />
        </Screen>,
      );
      await waitFor(() => ref.current ?? undefined, 20_000);
    };
    // Unchanged for 3 s: every filmstrip request has finished.
    const settle = async () => {
      let last = (await cache.size()).thumbs;
      for (let still = 0; still < 3;) {
        await wait(1000);
        const now = (await cache.size()).thumbs;
        still = now === last ? still + 1 : 0;
        last = now;
      }
      return last;
    };
    for (let i = 0; i < 20; i++) await mount(i);
    await render(<View />);
    const settled = await settle();
    // One more mount hits the cache: the 20 mounts left one filmstrip, not twenty.
    await mount(20);
    await render(<View />);
    expect(await settle()).toBe(settled);
    const after = await cache.size();
    expect(after.exports).toBe(before.exports);
    expect(after.tmp).toBeLessThanOrEqual(before.tmp);
  });
});
