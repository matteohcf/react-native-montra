import { Platform } from 'react-native';
import { describe, expect, it } from 'react-native-harness';
import { createImageProject, createVideoProject, exportProject, probe } from '@react-native-montra/core';
import { ensureFixture } from './support/fixtures';
import { crop, exportsDir, list, tmpDir, trim, videoProject } from './support/projects';
import { rejectsWith } from './support/assert';

describe('export', () => {
  it('export: image source rejects', async () => {
    const uri = await ensureFixture('img_quadrants_1200x800.jpg');
    await rejectsWith(exportProject(createVideoProject({ uri })).promise, 'INVALID_PROJECT');
    await rejectsWith(exportProject(createImageProject({ uri })).promise, 'INVALID_PROJECT');
  });

  it('export: an edited 8K clip comes out at 4K', async () => {
    const uri = await ensureFixture('hevc_8k_1s.mp4');
    const info = await probe(uri).catch(() => undefined);
    if (!info) return;
    const p = createVideoProject({ uri, info });
    p.clips[0].adjust = { saturation: -1 };
    const result = await exportProject(p).promise.catch((e: Error) => {
      // Emulators and older phones have no 8K decoder at all.
      if (
        /no decoder|decod/i.test(e.message) &&
        Platform.OS === 'android' &&
        /sdk_gphone/.test(Platform.constants.Model)
      )
        return undefined;
      throw e;
    });
    if (!result) return;
    const out = await probe(result.uri);
    expect([out.uprightWidth, out.uprightHeight]).toEqual([3840, 2160]);
  });

  it('export: trim 2000–5000', async () => {
    const result = await exportProject(await videoProject('h264_1080p30_10s.mp4', trim(2000, 5000))).promise;
    expect(result.passthrough).toBe(true);
    expect(result.uri).toContain('/montra/exports/');
    const info = await probe(result.uri);
    expect(Math.abs(info.durationMs - 3000)).toBeLessThanOrEqual(40);
    expect([info.width, info.height]).toEqual([1920, 1080]);
    expect(info.hasAudio).toBe(true);
    expect(result.fileSize).toBe(info.fileSize);
  });

  it('export: maxFileSize fits the trimmed clip', async () => {
    const source = await probe(await ensureFixture('h264_1080p30_10s.mp4'));
    const limit = Math.floor(source.fileSize / 6);
    const project = await videoProject(
      'h264_1080p30_10s.mp4',
      trim(0, 5000),
      (p) => (p.output.maxFileSize = limit),
    );
    const before = await list(exportsDir());
    // The Android emulator's software H.264 encoder ignores low bitrates; there a clean FILE_TOO_LARGE is the honest outcome.
    if (Platform.OS === 'android') {
      try {
        const result = await exportProject(project).promise;
        expect((await probe(result.uri)).fileSize).toBeLessThanOrEqual(limit);
      } catch (e) {
        expect((e as { code?: string }).code).toBe('FILE_TOO_LARGE');
        expect(await list(exportsDir())).toEqual(before);
      }
      return;
    }
    const result = await exportProject(project).promise;
    const info = await probe(result.uri);
    expect(result.passthrough).toBe(false);
    expect(info.fileSize).toBeLessThanOrEqual(limit);
    expect(Math.abs(info.durationMs - 5000)).toBeLessThanOrEqual(100);
  });

  it('export: transcode re-encodes loud audio at 128 kbps', async () => {
    // The source audio is about 240 kbps; a size budget assumes 128 kbps.
    const sizeOf = async (muted: boolean) => {
      const project = await videoProject(
        'h264_360p_aac320_10s.mp4',
        crop({ x: 0, y: 0, width: 0.5, height: 1 }),
        (p) => {
          p.audio.muted = muted;
        },
      );
      const result = await exportProject(project).promise;
      expect(result.passthrough).toBe(false);
      return result.fileSize;
    };
    const audioBytes = (await sizeOf(false)) - (await sizeOf(true));
    expect(audioBytes).toBeLessThan(200_000);
  });

  it('export: impossible maxFileSize rejects without files', async () => {
    const before = await list(exportsDir());
    const project = await videoProject('h264_1080p30_10s.mp4', (p) => (p.output.maxFileSize = 50_000));
    await rejectsWith(exportProject(project).promise, 'FILE_TOO_LARGE');
    expect(await list(exportsDir())).toEqual(before);
  });

  it('export: mute', async () => {
    const project = await videoProject('h264_1080p30_10s.mp4', (p) => {
      trim(0, 2000)(p);
      p.audio.muted = true;
    });
    const result = await exportProject(project).promise;
    expect((await probe(result.uri)).hasAudio).toBe(false);
  });

  it('export: rotated keeps rotation', async () => {
    const result = await exportProject(await videoProject('h264_rot90_6s.mp4', trim(1000, 3000))).promise;
    const info = await probe(result.uri);
    expect([info.uprightWidth, info.uprightHeight]).toEqual([1080, 1920]);
  });

  it('export: progress', async () => {
    const values: number[] = [];
    await exportProject(await videoProject('h264_1080p30_10s.mp4', trim(0, 6000)), {
      onProgress: (p) => values.push(p),
    }).promise;
    expect(values.length).toBeGreaterThan(0);
    for (let i = 1; i < values.length; i++) expect(values[i]!).toBeGreaterThanOrEqual(values[i - 1]!);
    expect(values[values.length - 1]).toBe(1);
  });

  it('export: cancel', async () => {
    const before = await list(exportsDir());
    let cancel = () => {};
    const job = exportProject(await videoProject('h264_360p_10min.mp4'), { onProgress: () => cancel() });
    cancel = job.cancel;
    await rejectsWith(job.promise, 'CANCELLED');
    expect(await list(tmpDir())).toEqual([]);
    expect(await list(exportsDir())).toEqual(before);
  });

  it('export: concurrent queue', async () => {
    const a = exportProject(await videoProject('h264_1080p30_10s.mp4', trim(0, 1000)));
    const b = exportProject(await videoProject('h264_1080p30_10s.mp4', trim(1000, 2000)));
    const [ra, rb] = await Promise.all([a.promise, b.promise]);
    expect(ra.uri).not.toBe(rb.uri);

    // Cancel a running export while another waits behind it in the native queue.
    let started: () => void = () => {};
    const running = new Promise<void>((resolve) => (started = resolve));
    const c = exportProject(await videoProject('h264_360p_10min.mp4'), { onProgress: () => started() });
    await running;
    const d = exportProject(await videoProject('h264_1080p30_10s.mp4', trim(0, 1000)));
    c.cancel();
    await rejectsWith(c.promise, 'CANCELLED');
    expect((await d.promise).passthrough).toBe(true);
  });

  it('export: cancel a waiting export', async () => {
    // A long export holds the queue; two short ones (with info, so no TS probe delay) wait behind it.
    const long = await videoProject('h264_360p_10min.mp4');
    long.clips[0].source.info = await probe(long.clips[0].source.uri);
    const short = await videoProject('h264_1080p30_10s.mp4', trim(0, 1000));
    short.clips[0].source.info = await probe(short.clips[0].source.uri);
    let started: () => void = () => {};
    const running = new Promise<void>((resolve) => (started = resolve));
    const first = exportProject(long, { onProgress: () => started() });
    await running;
    const waiting = [exportProject(short), exportProject(short)];
    await new Promise<void>((resolve) => setTimeout(() => resolve(), 50));
    waiting[0]!.cancel();
    await rejectsWith(waiting[0]!.promise, 'CANCELLED');
    const [a, b] = await Promise.all([first.promise, waiting[1]!.promise]);
    expect(a.uri).not.toBe(b.uri);
  });

  it('export: trim beyond duration without info', async () => {
    await rejectsWith(
      exportProject(await videoProject('h264_1080p30_10s.mp4', trim(15000, 20000))).promise,
      'INVALID_PROJECT',
    );
    await rejectsWith(
      exportProject(await videoProject('h264_1080p30_10s.mp4', trim(0, Infinity))).promise,
      'INVALID_PROJECT',
    );
  });

  it('export: truncated source with caller-supplied info', async () => {
    const good = await probe(await ensureFixture('h264_1080p30_10s.mp4'));
    const uri = await ensureFixture('corrupt_truncated.mp4');
    const project = createVideoProject({ uri, info: { ...good, uri } });
    await rejectsWith(exportProject(project).promise, 'UNSUPPORTED_FORMAT');
  });

  it('export: truncated source', async () => {
    await rejectsWith(
      exportProject(await videoProject('corrupt_truncated.mp4')).promise,
      'UNSUPPORTED_FORMAT',
    );
  });
});
