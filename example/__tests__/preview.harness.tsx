import { Platform, View } from 'react-native';
import { describe, expect, it } from 'react-native-harness';
import { render } from './support/render';
import {
  exportProject,
  frameAt,
  MediaPreview,
  MontraError,
  previewLayout,
  probe,
  type EditProject,
  type MediaInfo,
  type MediaPreviewHandle,
} from '@react-native-montra/core';
import { crop, trim, videoProject } from './support/projects';
import {
  pixelsOfFile,
  QUADRANT_CENTRES,
  quadrantsOf,
  transformQuadrants,
  type Quadrants,
} from './support/quadrants';
import { eventually, screenPixels, screenQuadrants, type Measurable } from './support/screen';

const SIZE = { width: 240, height: 240 };
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function waitFor<T>(read: () => T | undefined, timeoutMs = 10_000): Promise<T> {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const tick = () => {
      const value = read();
      if (value !== undefined) return resolve(value);
      if (Date.now() - start > timeoutMs) return reject(new Error('timed out'));
      setTimeout(tick, 50);
    };
    tick();
  });
}

async function mount(project: EditProject, options: { paused?: boolean; info?: MediaInfo } = {}) {
  const times: number[] = [];
  const errors: MontraError[] = [];
  let duration: number | undefined;
  let readyCount = 0;
  let container: Measurable | null = null;
  let handle: MediaPreviewHandle | null = null;
  let current = project;
  const element = (p: EditProject) => (
    <View ref={(v) => void (container = v)} style={SIZE}>
      <MediaPreview
        ref={(h) => void (handle = h)}
        style={SIZE}
        project={p}
        info={options.info}
        paused={options.paused ?? true}
        onReady={(d) => {
          duration = d;
          readyCount++;
        }}
        onTimeUpdate={(t) => times.push(t)}
        onError={(e) => errors.push(e)}
      />
    </View>
  );
  const result = await render(element(project));
  return {
    times,
    errors,
    ready: () => waitFor(() => duration),
    readyCount: () => readyCount,
    handle: () => handle!,
    // Quadrant colours of the output frame as shown on screen; with `expected`, waits until they match it.
    quadrants: async (expected?: Quadrants): Promise<Quadrants> => {
      const info = await probe(current.clips[0].source.uri);
      const { clip } = previewLayout(current, info, SIZE, 'contain');
      const read = () => screenQuadrants(container!, clip);
      if (expected) return eventually(read, expected);
      // Let the frame settle: slow machines show a stale or half-applied frame for a moment.
      let last = '';
      for (let i = 0; i < 8; i++) {
        await wait(500);
        const now = await read();
        if (JSON.stringify(now) === last) return now;
        last = JSON.stringify(now);
      }
      return JSON.parse(last) as Quadrants;
    },
    pixels: async () => {
      await wait(500);
      const info = await probe(current.clips[0].source.uri);
      const { clip } = previewLayout(current, info, SIZE, 'contain');
      return screenPixels(container!, clip);
    },
    rerender: async (p: EditProject) => {
      current = p;
      await result.rerender(element(p));
    },
    unmount: () => result.unmount(),
  };
}

const QUADS = 'quadrants_1280x720_3s.mp4';
const ROTATED = 'quadrants_rot90_3s.mp4';

describe('preview', () => {
  it('preview: shows quadrants', async () => {
    const m = await mount(await videoProject(QUADS));
    await m.ready();
    const want: Quadrants = { tl: 'red', tr: 'green', bl: 'blue', br: 'white' };
    expect(await m.quadrants(want)).toEqual(want);
    m.unmount();
  });

  it('preview: crop', async () => {
    const m = await mount(await videoProject(QUADS, crop({ x: 0, y: 0, width: 0.5, height: 1 })));
    await m.ready();
    const want: Quadrants = { tl: 'red', tr: 'red', bl: 'blue', br: 'blue' };
    expect(await m.quadrants(want)).toEqual(want);
    m.unmount();
  });

  it('preview: rotate 90 flipH on rotated source', async () => {
    const project = await videoProject(ROTATED, (p) => {
      p.clips[0].transform = { ...p.clips[0].transform, rotation: 90, flipH: true };
    });
    const m = await mount(project);
    await m.ready();
    const upright = await quadrantsOf(project.clips[0].source.uri);
    const want = transformQuadrants(upright, { rotation: 90, flipH: true, flipV: false });
    expect(await m.quadrants(want)).toEqual(want);
    m.unmount();
  });

  it('preview: parity with export', async () => {
    const project = await videoProject(ROTATED, crop({ x: 0, y: 0, width: 1, height: 0.5 }), (p) => {
      p.clips[0].transform = { ...p.clips[0].transform, rotation: 270, flipV: true };
    });
    const m = await mount(project);
    await m.ready();
    const shown = await m.quadrants();
    m.unmount();
    const result = await exportProject(project).promise;
    expect(shown).toEqual(await quadrantsOf(result.uri));
  });

  // An HDR source is shown tone-mapped, like the default export: an untouched HLG frame read as SDR
  // looks blown out, and the first adjustment would jump to the tone-mapped look.
  it('preview: hdr looks like the tone-mapped export', async () => {
    const project = await videoProject('quadrants_hlg_3s.mov', trim(0, 1000));
    const m = await mount(project);
    try {
      await m.ready();
    } catch (e) {
      m.unmount();
      // The Android emulator has no 10-bit HEVC decoder; see hdr.harness.ts.
      if (Platform.OS === 'android' && m.errors.length) return;
      throw e;
    }
    const shown = await m.pixels();
    m.unmount();
    const result = await exportProject(project).promise;
    const frame = await frameAt(result.uri, 0, { maxSize: 640 });
    const exported = await pixelsOfFile(frame.uri, QUADRANT_CENTRES);
    const far = shown
      .flatMap((px, i) => px.map((c, j) => Math.abs(c - exported[i]![j]!)))
      .filter((d) => d > 24);
    expect({ shown, exported, far: far.length }).toEqual({ shown, exported, far: 0 });
  });

  it('preview: rerender updates transform', async () => {
    const project = await videoProject(QUADS);
    const m = await mount(project);
    await m.ready();
    const flipped: EditProject = JSON.parse(JSON.stringify(project));
    flipped.clips[0].transform.flipH = true;
    await m.rerender(flipped);
    const want: Quadrants = { tl: 'green', tr: 'red', bl: 'white', br: 'blue' };
    expect(await m.quadrants(want)).toEqual(want);
    m.unmount();
  });

  it('preview: adjust saturation -1 shows gray, and back', async () => {
    const project = await videoProject(QUADS);
    const m = await mount(project);
    await m.ready();
    const gray = (px: number[][]) =>
      px.every(([r, g, b]) => Math.abs(r! - g!) <= 16 && Math.abs(g! - b!) <= 16);
    const adjusted: EditProject = JSON.parse(JSON.stringify(project));
    adjusted.clips[0].adjust = { saturation: -1 };
    await m.rerender(adjusted);
    // Green turns into a light gray: a blank frame would be gray too, but dark.
    const shows = async (want: (px: number[][]) => boolean) => {
      let px = await m.pixels();
      // Slow CI machines take a few frames to apply the new filter.
      for (let i = 0; i < 10 && !want(px); i++) px = await m.pixels();
      return px;
    };
    const px = await shows((p) => gray(p) && p[1]![1]! > 120);
    expect([gray(px), px[1]![1]! > 120]).toEqual([true, true]);
    await m.rerender(project);
    await shows((p) => !gray(p));
    const want: Quadrants = { tl: 'red', tr: 'green', bl: 'blue', br: 'white' };
    expect(await m.quadrants(want)).toEqual(want);
    m.unmount();
  });

  it('preview: loops inside trim', async () => {
    const m = await mount(await videoProject('h264_1080p30_10s.mp4', trim(1000, 2000)), { paused: false });
    await m.ready();
    await wait(2500);
    m.unmount();
    expect(m.times.length).toBeGreaterThan(4);
    for (const t of m.times) {
      expect(t).toBeGreaterThanOrEqual(950);
      expect(t).toBeLessThanOrEqual(2050);
    }
    expect(m.times.some((t, i) => i > 0 && t < m.times[i - 1]!)).toBe(true);
  });

  it('preview: a speed change plays at the new rate', async () => {
    const project = await videoProject('h264_1080p30_10s.mp4');
    const m = await mount(project, { paused: false });
    await m.ready();
    await wait(500);
    await m.rerender({ ...project, clips: [{ ...project.clips[0], speed: 2 }] });
    await wait(300);
    const from = m.times[m.times.length - 1]!;
    await wait(1500);
    const advanced = m.times[m.times.length - 1]! - from;
    m.unmount();
    // 1x would advance about 1500 ms, 2x about 3000.
    expect(advanced).toBeGreaterThan(2200);
  });

  it('preview: seek exact', async () => {
    const m = await mount(await videoProject('h264_1080p30_10s.mp4'));
    await m.ready();
    await m.handle().seek(5000, { exact: true });
    const t = await waitFor(() => m.times.find((x) => x > 4000));
    expect(Math.abs(t - 5000)).toBeLessThanOrEqual(50);
    m.unmount();
  });

  it('preview: a seek just before a new trim range shows that frame once reloaded', async () => {
    const project = await videoProject('h264_offset_10s.mp4');
    const m = await mount(project);
    await m.ready();
    // A video track starting after 0, as in many real files. A trim handle drag: fast seeks one after the other, then an exact one that leaves before the trimmed project renders.
    for (let t = 9000; t > 6000; t -= 125) await m.handle().seek(t);
    const seek = m.handle().seek(6000, { exact: true });
    await m.rerender({ ...project, clips: [{ ...project.clips[0], trim: { startMs: 0, endMs: 6000 } }] });
    await seek.catch(() => {});
    await wait(1500);
    const shown = await m.pixels();
    await m.handle().seek(6000, { exact: true });
    const expected = await m.pixels();
    const diff = Math.max(...shown.flatMap((p, i) => p.map((v, k) => Math.abs(v - expected[i]![k]!))));
    expect(diff).toBeLessThan(40);
    m.unmount();
  });

  it('preview: a seek to the trim end stops just before it, on the last frame', async () => {
    const m = await mount(await videoProject('h264_1080p30_10s.mp4', trim(0, 6000)));
    await m.ready();
    await m.handle().seek(6000, { exact: true });
    await wait(1000);
    const last = m.times[m.times.length - 1]!;
    expect([last < 6000, last > 5900]).toEqual([true, true]);
    m.unmount();
  });

  it('preview: missing source', async () => {
    const real = await videoProject(QUADS);
    const info = { ...(await probe(real.clips[0].source.uri)), uri: 'file:///nonexistent/montra.mp4' };
    const project = await videoProject(QUADS, (p) => (p.clips[0].source = { uri: info.uri, info }));
    const m = await mount(project, { info });
    const error = await waitFor(() => m.errors[0]);
    expect(error.code).toBe('SOURCE_NOT_FOUND');
    m.unmount();
  });

  it('preview: without info loads once', async () => {
    const m = await mount(await videoProject('h264_1080p30_10s.mp4', trim(1000, 3000)), { paused: false });
    await m.ready();
    await wait(1500);
    expect(m.readyCount()).toBe(1);
    expect(m.errors).toEqual([]);
    m.unmount();
  });

  it('preview: missing source without info reports once', async () => {
    const m = await mount(
      await videoProject(QUADS, (p) => (p.clips[0].source = { uri: 'file:///nonexistent/montra.mp4' })),
    );
    await waitFor(() => m.errors[0]);
    await wait(1000);
    expect(m.errors.map((e) => e.code)).toEqual(['SOURCE_NOT_FOUND']);
    m.unmount();
  });

  it('preview: unmount releases', async () => {
    const project = await videoProject('h264_1080p30_10s.mp4');
    for (let i = 0; i < 5; i++) {
      const m = await mount(project, { paused: false });
      m.unmount();
    }
    const last = await mount(project);
    expect(await last.ready()).toBeGreaterThan(9000);
    last.unmount();
  });
});
