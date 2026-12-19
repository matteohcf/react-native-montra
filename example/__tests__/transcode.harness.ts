import { describe, expect, it } from 'react-native-harness';
import {
  adjustMatrix,
  capabilities,
  computeRenderPlan,
  engine,
  exportProject,
  frameAt,
  presets,
  probe,
  type EditProject,
  type Rotation,
} from '@react-native-montra/core';
import { Platform } from 'react-native';
import ReactNativeBlobUtil from 'react-native-blob-util';
import { rejectsWith } from './support/assert';
import {
  QUADRANT_CENTRES,
  coloursOfFile,
  expectedPixels,
  near,
  pixelsOfFile,
  quadrantsOf,
  transformQuadrants,
} from './support/quadrants';
import { crop, exportsDir, list, nearlyFull, tmpDir, trim, videoProject } from './support/projects';
import { waitFor } from './support/wait';
import { straightenFit } from '@react-native-montra/ui';

const run = async (project: EditProject) => {
  const result = await exportProject(project).promise;
  return { result, info: await probe(result.uri) };
};

const plannedSize = async (project: EditProject) => {
  const plan = computeRenderPlan(project, await probe(project.clips[0].source.uri));
  return [plan.width, plan.height];
};

const bitrateOf = (info: { fileSize: number; durationMs: number }) =>
  (info.fileSize * 8000) / info.durationMs;

describe('transcode', () => {
  it('transcode: whole clip whose length the probe rounds up', async () => {
    const { result, info } = await run(await videoProject('h264_62frames.mp4', nearlyFull));
    expect(result.passthrough).toBe(false);
    expect(Math.abs(info.durationMs - 2067)).toBeLessThanOrEqual(40);
  });

  it('transcode: crop', async () => {
    const { result, info } = await run(
      await videoProject('quadrants_1280x720_3s.mp4', crop({ x: 0, y: 0, width: 0.5, height: 1 })),
    );
    expect(result.passthrough).toBe(false);
    expect([info.uprightWidth, info.uprightHeight]).toEqual([640, 720]);
    expect(await quadrantsOf(result.uri)).toEqual({ tl: 'red', tr: 'red', bl: 'blue', br: 'blue' });
  });

  for (const rotation of [0, 90, 180, 270] as Rotation[]) {
    for (const flipH of [false, true]) {
      it(`transcode: rotate ${rotation} flipH ${flipH}`, async () => {
        const source = await videoProject('quadrants_rot90_3s.mp4');
        const project = await videoProject('quadrants_rot90_3s.mp4', nearlyFull, (p) => {
          p.clips[0].transform = { ...p.clips[0].transform, rotation, flipH };
        });
        const { result, info } = await run(project);
        expect([info.uprightWidth, info.uprightHeight]).toEqual(await plannedSize(project));
        const expected = transformQuadrants(await quadrantsOf(source.clips[0].source.uri), {
          rotation,
          flipH,
          flipV: false,
        });
        expect(await quadrantsOf(result.uri)).toEqual(expected);
      });
    }
  }

  // Crop coordinates are upright: on a source with rotation metadata they must not hit the encoded frame.
  for (const rotation of [0, 90] as Rotation[]) {
    it(`transcode: crop rotated source, rotate ${rotation}`, async () => {
      const source = await videoProject('quadrants_rot90_3s.mp4');
      const project = await videoProject(
        'quadrants_rot90_3s.mp4',
        crop({ x: 0, y: 0, width: 0.5, height: 1 }),
        (p) => {
          p.clips[0].transform.rotation = rotation;
        },
      );
      const { result } = await run(project);
      const { tl, bl } = await quadrantsOf(source.clips[0].source.uri);
      const left = { tl, tr: tl, bl, br: bl };
      expect(await quadrantsOf(result.uri)).toEqual(
        transformQuadrants(left, { rotation, flipH: false, flipV: false }),
      );
    });
  }

  const straightened = async (degrees: number, ...edits: ((p: EditProject) => void)[]) => {
    const fitted = straightenFit({ x: 0, y: 0, width: 1, height: 1 }, degrees, 1280 / 720);
    const project = await videoProject(
      'quadrants_1280x720_3s.mp4',
      crop(fitted),
      (p) => {
        p.clips[0].transform.straighten = degrees;
      },
      ...edits,
    );
    const { result } = await run(project);
    return (await frameAt(result.uri, 1000, { maxSize: 256 })).uri;
  };

  it('transcode: straighten rotates clockwise and fills the corners', async () => {
    // Clockwise turns the red/green border right at the top: just right of the middle is still red.
    expect(
      await coloursOfFile(await straightened(20), [
        [0.55, 0.15],
        [0.45, 0.85],
        [0.03, 0.03],
        [0.97, 0.03],
        [0.03, 0.97],
        [0.97, 0.97],
      ]),
    ).toEqual(['red', 'white', 'red', 'green', 'blue', 'white']);
  });

  it('transcode: straighten then rotate and flip', async () => {
    const plain = await straightened(20);
    const turned = await straightened(20, (p) => {
      p.clips[0].transform = { ...p.clips[0].transform, rotation: 90, flipH: true };
    });
    const points: [number, number][] = [
      [0.15, 0.55],
      [0.85, 0.45],
      [0.3, 0.2],
      [0.7, 0.8],
    ];
    // Output (u, v) after rotate 90 then flipH shows the straightened crop at (v, u).
    expect(await coloursOfFile(turned, points)).toEqual(
      await coloursOfFile(
        plain,
        points.map(([u, v]) => [v, u]),
      ),
    );
  });

  it('transcode: adjust saturation -1 is gray', async () => {
    const { result } = await run(
      await videoProject('quadrants_bt709_3s.mp4', (p) => {
        p.clips[0].adjust = { saturation: -1 };
      }),
    );
    const frame = await frameAt(result.uri, 1000, { maxSize: 64 });
    for (const [r, g, b] of await pixelsOfFile(frame.uri, QUADRANT_CENTRES)) {
      expect([Math.abs(r! - g!) <= 12, Math.abs(g! - b!) <= 12]).toEqual([true, true]);
    }
  });

  it('transcode: adjust matches the matrix', async () => {
    // Android's frame grabber ignores BT.709 tags and clips saturated colours, so hues cannot be read back there.
    if (Platform.OS === 'android') return;
    const adjust = { brightness: 0.3, contrast: -0.2, warmth: 0.5 };
    const read = async (project: EditProject) => {
      const { result } = await run(project);
      const px = await pixelsOfFile((await frameAt(result.uri, 1000, { maxSize: 64 })).uri, QUADRANT_CENTRES);
      return px;
    };
    // Expected from the unadjusted transcode, so codec colour drift cancels out.
    const base = await read(await videoProject('quadrants_bt709_3s.mp4'));
    const got = await read(
      await videoProject('quadrants_bt709_3s.mp4', (p) => {
        p.clips[0].adjust = adjust;
      }),
    );
    const want = expectedPixels(adjustMatrix(adjust), base);
    got.forEach((px, i) =>
      expect(`${i}: ${px} vs ${want[i]}`).toBe(
        near(px, want[i]!, 16) ? `${i}: ${px} vs ${want[i]}` : 'mismatch',
      ),
    );
  });

  it('transcode: flipV', async () => {
    const project = await videoProject('quadrants_1280x720_3s.mp4', nearlyFull, (p) => {
      p.clips[0].transform.flipV = true;
    });
    const { result } = await run(project);
    expect(await quadrantsOf(result.uri)).toEqual({ tl: 'blue', tr: 'white', bl: 'red', br: 'green' });
  });

  it('transcode: resize', async () => {
    const { result, info } = await run(
      await videoProject('h264_1080p30_10s.mp4', trim(0, 3000), (p) => (p.output.maxDimension = 1280)),
    );
    expect(result.passthrough).toBe(false);
    expect([info.width, info.height]).toEqual([1280, 720]);
    expect(Math.abs(info.durationMs - 3000)).toBeLessThanOrEqual(40);
  });

  it('transcode: bitrate', async () => {
    const at = async (videoBitrate: number) =>
      bitrateOf(
        (
          await run(
            await videoProject(
              'h264_1080p30_10s.mp4',
              trim(0, 4000),
              crop({ x: 0, y: 0, width: 0.9, height: 0.9 }),
              (p) => {
                p.output.videoBitrate = videoBitrate;
              },
            ),
          )
        ).info,
      );
    const low = await at(1_000_000);
    if (Platform.OS === 'ios') {
      expect(low).toBeLessThanOrEqual(1_350_000);
    } else {
      // The emulator's software AVC encoder caps its quantizer, so on noisy content it overshoots low
      // targets; it still has to respond to the setting.
      expect(low).toBeLessThan(await at(4_000_000));
    }
  });

  it('transcode: hevc', async () => {
    if (!capabilities().videoCodecs.includes('hevc')) return;
    const { info } = await run(
      await videoProject('h264_1080p30_10s.mp4', trim(0, 2000), nearlyFull, (p) => (p.output.codec = 'hevc')),
    );
    expect(info.videoCodec).toBe('hevc');
  });

  it('transcode: odd crop', async () => {
    const project = await videoProject(
      'h264_1080p30_10s.mp4',
      trim(0, 1000),
      crop({ x: 0, y: 0, width: 1 / 3, height: 1 }),
    );
    const { info } = await run(project);
    expect(info.uprightWidth % 2).toBe(0);
    expect([info.uprightWidth, info.uprightHeight]).toEqual(await plannedSize(project));
  });

  it('transcode: mute', async () => {
    const { info } = await run(
      await videoProject('h264_1080p30_10s.mp4', trim(0, 2000), nearlyFull, (p) => (p.audio.muted = true)),
    );
    expect(info.hasAudio).toBe(false);
  });

  for (const speed of [2, 0.5]) {
    it(`transcode: speed ${speed} keeps audio and scales the duration`, async () => {
      const { result, info } = await run(
        await videoProject('h264_1080p30_10s.mp4', trim(1000, 3000), (p) => (p.clips[0].speed = speed)),
      );
      expect(result.passthrough).toBe(false);
      expect(info.hasAudio).toBe(true);
      expect(Math.abs(info.durationMs - 2000 / speed)).toBeLessThan(150);
    });
  }

  it('transcode: speed keeps the framing', async () => {
    const { info, result } = await run(
      await videoProject(
        'quadrants_1280x720_3s.mp4',
        trim(0, 2000),
        crop({ x: 0, y: 0, width: 0.5, height: 1 }),
        (p) => (p.clips[0].speed = 4),
      ),
    );
    expect(Math.abs(info.durationMs - 500)).toBeLessThan(150);
    expect([info.uprightWidth, info.uprightHeight]).toEqual([640, 720]);
    // The 4× clip lasts about 500 ms.
    expect(await quadrantsOf(result.uri, 200)).toEqual({ tl: 'red', tr: 'red', bl: 'blue', br: 'blue' });
  });

  it('transcode: speed on a rotated source frames like speed 1', async () => {
    const at = async (speed: number) =>
      (await run(await videoProject('quadrants_rot90_3s.mp4', nearlyFull, (p) => (p.clips[0].speed = speed))))
        .result.uri;
    expect(await quadrantsOf(await at(2))).toEqual(await quadrantsOf(await at(1)));
  });

  it('transcode: no audio', async () => {
    const { info } = await run(await videoProject('h264_noaudio_5s.mp4', nearlyFull));
    expect(info.hasAudio).toBe(false);
    expect(Math.abs(info.durationMs - 5000)).toBeLessThanOrEqual(80);
  });

  it('transcode: keeps audio', async () => {
    const { info } = await run(await videoProject('h264_1080p30_10s.mp4', trim(0, 2000), nearlyFull));
    expect(info.hasAudio).toBe(true);
  });

  it('transcode: vfr duration', async () => {
    const { info } = await run(await videoProject('h264_vfr_6s.mp4', nearlyFull));
    expect(Math.abs(info.durationMs - 6000)).toBeLessThanOrEqual(80);
  });

  it('transcode: progress', async () => {
    const values: number[] = [];
    await exportProject(await videoProject('h264_1080p30_10s.mp4', trim(0, 3000), nearlyFull), {
      onProgress: (p) => values.push(p),
    }).promise;
    expect(values.length).toBeGreaterThan(1);
    for (let i = 1; i < values.length; i++) expect(values[i]!).toBeGreaterThanOrEqual(values[i - 1]!);
    expect(values[values.length - 1]).toBe(1);
  });

  it('transcode: cancel', async () => {
    const before = await list(exportsDir());
    let cancel = () => {};
    const job = exportProject(await videoProject('h264_360p_10min.mp4', nearlyFull), {
      onProgress: () => cancel(),
    });
    cancel = job.cancel;
    await rejectsWith(job.promise, 'CANCELLED');
    expect(await list(tmpDir())).toEqual([]);
    expect(await list(exportsDir())).toEqual(before);
  });

  it('transcode: social preset passes through a source within limits', async () => {
    // 640x360 at ~0.44 Mbit/s: already within 1920 px and 4.5 Mbit/s.
    const { result } = await run(
      await videoProject('h264_360p_10min.mp4', trim(0, 2000), (p) => (p.output = { ...presets.social })),
    );
    expect(result.passthrough).toBe(true);
  });

  it('transcode: social preset re-encodes a source above its bitrate', async () => {
    // ~5.7 Mbit/s source.
    const { result, info } = await run(
      await videoProject('h264_1080p30_10s.mp4', trim(0, 4000), (p) => (p.output = { ...presets.social })),
    );
    expect(result.passthrough).toBe(false);
    expect([info.width, info.height]).toEqual([1920, 1080]);
    expect(bitrateOf(info)).toBeLessThanOrEqual(4_500_000 * 1.25);
  });

  // Android clears app caches by itself when storage runs low; an export in progress must survive that.
  (Platform.OS === 'android' ? it : it.skip)('transcode: survives a cache purge', async () => {
    let progress = 0;
    const job = exportProject(await videoProject('h264_1080p30_10s.mp4', nearlyFull), {
      onProgress: (p) => (progress = p),
    });
    await waitFor(() => (progress > 0.05 ? true : undefined), 60_000);
    await ReactNativeBlobUtil.fs.unlink(engine.cacheDirectory);
    const result = await job.promise;
    expect(Math.abs((await probe(result.uri)).durationMs - 10_000)).toBeLessThan(150);
  });
  it('maxFrameRate drops a 60 fps source to 30 and keeps its length', async () => {
    const result = await exportProject(
      await videoProject('h264_60fps_gop240_4s.mp4', (p) => (p.output.maxFrameRate = 30)),
    ).promise;
    const info = await probe(result.uri);
    expect(Math.abs(info.fps - 30)).toBeLessThan(1.5);
    expect(Math.abs(info.durationMs - 4000)).toBeLessThan(150);
  });
  it('maxFrameRate caps a 30 fps source at 24', async () => {
    const result = await exportProject(
      await videoProject('h264_1080p30_10s.mp4', trim(0, 3000), (p) => (p.output.maxFrameRate = 24)),
    ).promise;
    expect(Math.abs((await probe(result.uri)).fps - 24)).toBeLessThan(1.5);
  });
  // The cap is on the output: a 60 fps source at 2x has 120 frames per second to drop from.
  it('maxFrameRate caps the sped-up output, 60 fps by default', async () => {
    const at = async (change: (p: EditProject) => void) => {
      const project = await videoProject('h264_60fps_gop240_4s.mp4', (p) => (p.clips[0].speed = 2), change);
      const info = await probe((await exportProject(project).promise).uri);
      return { fps: Math.round(info.fps), seconds: Math.round(info.durationMs / 100) / 10 };
    };
    expect(await at(() => {})).toEqual({ fps: 60, seconds: 2 });
    expect(await at((p) => (p.output.maxFrameRate = 30))).toEqual({ fps: 30, seconds: 2 });
  });
});
