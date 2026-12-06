import type { TranscodeRequest } from '../specs/ExportSession.nitro';

const requests: TranscodeRequest[] = [];
const removed: string[] = [];
let sizes: number[] = [];
let failRemove = false;

const session = (fileSize: number, uri: string) => {
  let listener: ((p: number) => void) | undefined;
  return {
    setProgressListener: (l: (p: number) => void) => void (listener = l),
    cancel: () => {},
    start: async () => {
      listener?.(0.5);
      listener?.(1);
      return {
        uri,
        fileSize,
        durationMs: 10_000,
        width: 1920,
        height: 1080,
        passthrough: false,
        hdr: false,
      };
    },
  };
};

jest.mock('../engine', () => ({
  engine: {
    createTranscodeSession: (r: TranscodeRequest) => {
      requests.push(r);
      return session(sizes[requests.length - 1]!, `file:///out${requests.length}.mp4`);
    },
    removeFile: async (uri: string) => {
      removed.push(uri);
      if (failRemove) throw new Error('io');
    },
  },
}));
jest.mock('../capabilities', () => ({ capabilities: () => ({ hdrEncoding: false }) }));

import { exportProject } from '../export';
import { createVideoProject } from '../model/create';
import { videoInfo } from './fixtures';

const run = (
  fileSizes: number[],
  { failingRemove = false, onProgress }: { failingRemove?: boolean; onProgress?: (p: number) => void } = {},
) => {
  sizes = fileSizes;
  requests.length = 0;
  removed.length = 0;
  failRemove = failingRemove;
  const p = createVideoProject({ uri: videoInfo.uri, info: videoInfo });
  p.output.maxFileSize = 2_000_000;
  return exportProject(p, { onProgress }).promise;
};

describe('exportProject with maxFileSize', () => {
  it('encodes once when the file fits', async () => {
    await expect(run([1_900_000])).resolves.toMatchObject({ uri: 'file:///out1.mp4' });
    expect(requests).toHaveLength(1);
    expect(removed).toEqual([]);
  });

  it('re-encodes once at a lower bitrate after an overshoot', async () => {
    await expect(run([2_100_000, 1_800_000])).resolves.toMatchObject({ uri: 'file:///out2.mp4' });
    expect(removed).toEqual(['file:///out1.mp4']);
    expect(requests[1]!.videoBitrate).toBe(Math.floor((1_440_000 * 0.9 * 2_000_000) / 2_100_000 - 128_000));
  });

  it('rejects without a retry when not even a 240 px frame would fit', async () => {
    await expect(run([200_000_000])).rejects.toMatchObject({ code: 'FILE_TOO_LARGE' });
    expect(requests).toHaveLength(1);
    expect(removed).toEqual(['file:///out1.mp4']);
  });

  it('shrinks the frame at the same bitrate when the encoder ignored the bitrate', async () => {
    // 4 MB for a 1.44 Mbps request over 10 s: the encoder ran at about 3.1 Mbps of video.
    await expect(run([4_000_000, 1_900_000])).resolves.toMatchObject({ uri: 'file:///out2.mp4' });
    expect(requests[1]!.videoBitrate).toBe(requests[0]!.videoBitrate);
    expect(requests[1]!.width).toBeLessThan(1920 * 0.7);
    expect(requests[1]!.width).toBeGreaterThan(1920 * 0.6);
  });

  it('keeps shrinking while the encoder stays above the bitrate', async () => {
    await expect(run([4_000_000, 3_000_000, 1_900_000])).resolves.toMatchObject({ uri: 'file:///out3.mp4' });
    expect(requests[2]!.width).toBeLessThan(requests[1]!.width);
    expect(removed).toEqual(['file:///out1.mp4', 'file:///out2.mp4']);
  });

  it('corrects the bitrate once a smaller frame brings the encoder back in line', async () => {
    // 1.44 Mbps asked; the second pass runs near it but still lands 5% over.
    await expect(run([4_000_000, 2_100_000, 1_900_000])).resolves.toMatchObject({ uri: 'file:///out3.mp4' });
    expect(requests[2]!.width).toBe(requests[1]!.width);
    expect(requests[2]!.videoBitrate).toBeLessThan(requests[1]!.videoBitrate);
  });

  it('reports 1 when a smaller frame fits', async () => {
    const seen: number[] = [];
    await run([4_000_000, 1_900_000], { onProgress: (p) => seen.push(p) });
    expect(seen[seen.length - 1]).toBe(1);
  });

  it('gives up after three smaller frames', async () => {
    await expect(run([4_000_000, 3_900_000, 3_800_000, 3_700_000, 1_000_000])).rejects.toMatchObject({
      code: 'FILE_TOO_LARGE',
    });
    expect(requests.length).toBe(4);
  });

  it('still rejects FILE_TOO_LARGE when removing the file fails', async () => {
    await expect(run([2_100_000, 2_050_000], { failingRemove: true })).rejects.toMatchObject({
      code: 'FILE_TOO_LARGE',
    });
  });

  it('rejects FILE_TOO_LARGE and removes both files when the retry overshoots too', async () => {
    await expect(run([2_100_000, 2_050_000])).rejects.toMatchObject({ code: 'FILE_TOO_LARGE' });
    expect(removed).toEqual(['file:///out1.mp4', 'file:///out2.mp4']);
  });
});

describe('progress with maxFileSize', () => {
  it('keeps the last tenth for a retry, then reports 1 when the file fits', async () => {
    const seen: number[] = [];
    await run([1_900_000], { onProgress: (p) => seen.push(p) });
    expect(seen).toEqual([0.45, 0.9, 1]);
  });

  it('never goes back on a retry and ends at 1', async () => {
    const seen: number[] = [];
    await run([2_100_000, 1_800_000], { onProgress: (p) => seen.push(p) });
    expect(seen.map((v) => +v.toFixed(6))).toEqual([0.45, 0.9, 0.925, 0.95, 1]);
  });
});

describe('exportProject with a tight maxFileSize', () => {
  const exportWith = async (maxFileSize: number) => {
    sizes = [1];
    requests.length = 0;
    const p = createVideoProject({ uri: videoInfo.uri, info: videoInfo });
    p.output.maxFileSize = maxFileSize;
    await exportProject(p).promise;
    return requests[0]!;
  };

  it('scales the frame down until it gets at least 0.02 bits per pixel', async () => {
    const r = await exportWith(500_000);
    expect(r.width).toBeLessThan(1920);
    expect(r.width).toBeGreaterThan(780);
    expect(r.videoBitrate / (r.width * r.height * 30)).toBeGreaterThanOrEqual(0.0195);
    expect(r.width / r.height).toBeCloseTo(16 / 9, 1);
  });

  it('keeps the full frame when the budget is enough', async () => {
    expect((await exportWith(2_000_000)).width).toBe(1920);
  });
});
