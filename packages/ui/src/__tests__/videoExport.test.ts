import { MontraError, createVideoProject } from '@react-native-montra/core';
import { videoInfo } from './fixtures';

const removed: string[] = [];
let resolveExport: (v: unknown) => void = () => {};
const persisted: unknown[] = [];
let persist: () => Promise<unknown> = async () => ({
  uri: 'file:///exports/cover.jpg',
  width: 1,
  height: 1,
  fileSize: 1,
  format: 'jpeg',
});
const frameTimes: number[] = [];
let frame: () => Promise<unknown> = async () => ({
  uri: 'file:///cover.jpg',
  width: 1,
  height: 1,
  timeMs: 0,
});

jest.mock('@react-native-montra/core', () => {
  const actual = jest.requireActual('@react-native-montra/core');
  return {
    ...actual,
    exportProject: () => ({
      promise: new Promise((res) => (resolveExport = res)),
      cancel: () => {},
    }),
    frameAt: (_uri: string, timeMs: number) => {
      frameTimes.push(timeMs);
      return frame();
    },
    processImage: (p: unknown) => {
      persisted.push(p);
      return persist();
    },
    engine: { removeFile: async (uri: string) => void removed.push(uri) },
  };
});

import { startVideoExport } from '../videoExport';

const exported = {
  uri: 'file:///video.mp4',
  durationMs: 1000,
  width: 10,
  height: 10,
  fileSize: 1,
  passthrough: false,
  hdr: false,
};
const project = () => {
  const p = createVideoProject({ uri: videoInfo.uri, info: videoInfo });
  p.cover = { timeMs: 0 };
  return p;
};
const flush = () => new Promise<void>((r) => setImmediate(() => r()));

beforeEach(() => {
  removed.length = 0;
  persisted.length = 0;
  persist = async () => ({
    uri: 'file:///exports/cover.jpg',
    width: 1,
    height: 1,
    fileSize: 1,
    format: 'jpeg',
  });
  frame = async () => ({ uri: 'file:///cover.jpg', width: 1, height: 1, timeMs: 0 });
});

describe('startVideoExport', () => {
  it('takes the cover at its output time when the clip is retimed', async () => {
    frameTimes.length = 0;
    const p = project();
    p.clips[0].trim = { startMs: 1000, endMs: 5000 };
    p.clips[0].speed = 2;
    p.cover = { timeMs: 3000 };
    const job = startVideoExport(p, videoInfo, undefined, () => {});
    resolveExport({ ...exported, durationMs: 2000 });
    await job.promise;
    expect(frameTimes).toEqual([1000]);
  });

  it('moves the cover out of the thumbnail cache into the exports', async () => {
    const job = startVideoExport(project(), videoInfo, undefined, () => {});
    resolveExport(exported);
    const result = await job.promise;
    expect(result.cover).toEqual({ uri: 'file:///exports/cover.jpg', width: 1, height: 1, timeMs: 0 });
    expect(persisted).toMatchObject([
      { kind: 'image', clips: [{ source: { uri: 'file:///cover.jpg' } }], output: { format: 'jpeg' } },
    ]);
    expect(removed).toEqual(['file:///cover.jpg']);
  });

  it('removes the video and the frame when the cover cannot be saved', async () => {
    persist = async () => {
      throw new MontraError('ENCODER_FAILED', 'no space');
    };
    const job = startVideoExport(project(), videoInfo, undefined, () => {});
    resolveExport(exported);
    await expect(job.promise).rejects.toMatchObject({ code: 'ENCODER_FAILED' });
    expect(removed.sort()).toEqual(['file:///cover.jpg', 'file:///video.mp4']);
  });

  it('removes the video when the cover fails', async () => {
    frame = async () => {
      throw new MontraError('UNSUPPORTED_FORMAT', 'no frame');
    };
    const job = startVideoExport(project(), videoInfo, undefined, () => {});
    resolveExport(exported);
    await expect(job.promise).rejects.toMatchObject({ code: 'UNSUPPORTED_FORMAT' });
    expect(removed).toEqual(['file:///video.mp4']);
  });

  it('removes the video and the cover when cancelled while taking the cover', async () => {
    let release: () => void = () => {};
    frame = () =>
      new Promise(
        (res) => (release = () => res({ uri: 'file:///cover.jpg', width: 1, height: 1, timeMs: 0 })),
      );
    const job = startVideoExport(project(), videoInfo, undefined, () => {});
    resolveExport(exported);
    await flush();
    job.cancel();
    release();
    await expect(job.promise).rejects.toMatchObject({ code: 'CANCELLED' });
    expect(removed.sort()).toEqual(['file:///cover.jpg', 'file:///video.mp4']);
  });

  it('removes a video without cover that finishes as the user cancels', async () => {
    const job = startVideoExport({ ...project(), cover: undefined }, videoInfo, undefined, () => {});
    job.cancel();
    resolveExport(exported);
    await expect(job.promise).rejects.toMatchObject({ code: 'CANCELLED' });
    expect(removed).toEqual(['file:///video.mp4']);
  });

  it('reports CANCELLED, not the cover error, after a cancel', async () => {
    let fail: () => void = () => {};
    frame = () =>
      new Promise((_, rej) => (fail = () => rej(new MontraError('UNSUPPORTED_FORMAT', 'no frame'))));
    const job = startVideoExport(project(), videoInfo, undefined, () => {});
    resolveExport(exported);
    await flush();
    job.cancel();
    fail();
    await expect(job.promise).rejects.toMatchObject({ code: 'CANCELLED' });
  });
});
