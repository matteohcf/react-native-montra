import { MontraError } from '@react-native-montra/core';
import { applyAffine, createVideoProject, previewLayout } from '@react-native-montra/core';
import {
  exportAll,
  moveItem,
  removeItem,
  restoreIndex,
  restoreItem,
  thumbTransform,
  type CarouselJob,
} from '../carousel';
import { videoInfo } from './fixtures';

describe('removeItem', () => {
  const items = ['a', 'b', 'c'];

  it('removes a later item and keeps the active one', () => {
    expect(removeItem(items, 2, 0)).toEqual({ items: ['a', 'b'], active: 0 });
  });

  it('keeps the same item active when an earlier one goes', () => {
    expect(removeItem(items, 0, 2)).toEqual({ items: ['b', 'c'], active: 1 });
  });

  it('selects the next item when the active one goes', () => {
    expect(removeItem(items, 1, 1)).toEqual({ items: ['a', 'c'], active: 1 });
  });

  it('selects the previous item when the active last one goes', () => {
    expect(removeItem(items, 2, 2)).toEqual({ items: ['a', 'b'], active: 1 });
  });

  it('never removes the only item', () => {
    expect(removeItem(['a'], 0, 0)).toEqual({ items: ['a'], active: 0 });
  });
});

describe('moveItem', () => {
  const items = ['a', 'b', 'c', 'd'];

  it('moves forward and the active item follows', () => {
    expect(moveItem(items, 0, 2, 0)).toEqual({ items: ['b', 'c', 'a', 'd'], active: 2 });
  });

  it('moves backward and the active item follows', () => {
    expect(moveItem(items, 3, 1, 3)).toEqual({ items: ['a', 'd', 'b', 'c'], active: 1 });
  });

  it('keeps the same item active when another one crosses it', () => {
    expect(moveItem(items, 0, 2, 1)).toEqual({ items: ['b', 'c', 'a', 'd'], active: 0 });
    expect(moveItem(items, 3, 0, 2)).toEqual({ items: ['d', 'a', 'b', 'c'], active: 3 });
  });

  it('clamps the target and ignores a move in place', () => {
    expect(moveItem(items, 1, 9, 0)).toEqual({ items: ['a', 'c', 'd', 'b'], active: 0 });
    expect(moveItem(items, 1, 1, 1)).toEqual({ items, active: 1 });
  });
});

type Controlled = {
  job: CarouselJob<string>;
  started: () => boolean;
  progress: (p: number) => void;
  resolve: (v: string) => void;
  reject: (e: unknown) => void;
  cancelled: () => boolean;
};

function controlled(): Controlled {
  let onProgress: (p: number) => void = () => {};
  let resolve: (v: string) => void = () => {};
  let reject: (e: unknown) => void = () => {};
  let started = false;
  let cancelled = false;
  return {
    job: (report) => {
      started = true;
      onProgress = report;
      const promise = new Promise<string>((res, rej) => {
        resolve = res;
        reject = rej;
      });
      return {
        promise,
        cancel: () => {
          cancelled = true;
          reject(new MontraError('CANCELLED', 'cancelled'));
        },
      };
    },
    started: () => started,
    progress: (p) => onProgress(p),
    resolve: (v) => resolve(v),
    reject: (e) => reject(e),
    cancelled: () => cancelled,
  };
}

const flush = () => new Promise<void>((r) => setImmediate(() => r()));

describe('exportAll', () => {
  it('runs jobs one after another and reports overall progress', async () => {
    const [a, b] = [controlled(), controlled()];
    const seen: number[] = [];
    const run = exportAll(
      [a.job, b.job],
      (p) => seen.push(p),
      async () => {},
    );
    expect(a.started()).toBe(true);
    expect(b.started()).toBe(false);
    a.progress(0.5);
    a.resolve('A');
    await flush();
    expect(b.started()).toBe(true);
    b.progress(0.5);
    b.resolve('B');
    await expect(run.promise).resolves.toEqual(['A', 'B']);
    expect(seen).toEqual([0, 0.25, 0.5, 0.75, 1]);
  });

  it('removes finished results when a later job fails', async () => {
    const [a, b] = [controlled(), controlled()];
    const removed: string[] = [];
    const run = exportAll(
      [a.job, b.job],
      () => {},
      async (r) => void removed.push(r),
    );
    a.resolve('A');
    await flush();
    b.reject(new MontraError('ENCODER_FAILED', 'boom'));
    await expect(run.promise).rejects.toMatchObject({ code: 'ENCODER_FAILED' });
    expect(removed).toEqual(['A']);
  });

  it('cancels the running job, removes finished results and rejects CANCELLED', async () => {
    const [a, b, c] = [controlled(), controlled(), controlled()];
    const removed: string[] = [];
    const run = exportAll(
      [a.job, b.job, c.job],
      () => {},
      async (r) => void removed.push(r),
    );
    a.resolve('A');
    await flush();
    run.cancel();
    await expect(run.promise).rejects.toMatchObject({ code: 'CANCELLED' });
    expect(b.cancelled()).toBe(true);
    expect(c.started()).toBe(false);
    expect(removed).toEqual(['A']);
  });

  it('removes a result that finishes after cancel', async () => {
    const a = controlled();
    const removed: string[] = [];
    const job: CarouselJob<string> = (report) => ({ ...a.job(report), cancel: () => {} });
    const run = exportAll(
      [job],
      () => {},
      async (r) => void removed.push(r),
    );
    run.cancel();
    a.resolve('A');
    await expect(run.promise).rejects.toMatchObject({ code: 'CANCELLED' });
    expect(removed).toEqual(['A']);
  });
});

describe('restoreItem', () => {
  it('puts the item back at its place and opens it', () => {
    expect(restoreItem(['a', 'c'], 'b', 1)).toEqual({ items: ['a', 'b', 'c'], active: 1 });
  });

  it('appends when the place no longer exists', () => {
    expect(restoreItem(['a'], 'z', 5)).toEqual({ items: ['a', 'z'], active: 1 });
  });
});

describe('restoreIndex', () => {
  it('goes back right after the item that preceded it', () => {
    expect(restoreIndex(['a', 'c'], { index: 1, after: 'a' })).toBe(1);
  });

  it('follows that item when it moved', () => {
    expect(restoreIndex(['c', 'a'], { index: 1, after: 'a' })).toBe(2);
  });

  it('goes first when it was first', () => {
    expect(restoreIndex(['c', 'a'], { index: 0 })).toBe(0);
  });

  it('falls back to the old place, clamped, when that item is gone', () => {
    expect(restoreIndex(['c'], { index: 2, after: 'b' })).toBe(1);
  });
});

describe('thumbTransform', () => {
  const info = { ...videoInfo, uprightWidth: 1920, uprightHeight: 1080 };
  const apply = (m: number[], [x, y]: [number, number]) => [
    m[0]! * x + m[4]! * y + m[12]!,
    m[1]! * x + m[5]! * y + m[13]!,
  ];

  it('maps the image box like the export frame, rotation and crop included', () => {
    const project = createVideoProject({ uri: info.uri, info });
    project.clips[0].transform = {
      crop: { x: 0.25, y: 0, width: 0.5, height: 1 },
      rotation: 90,
      flipH: false,
      flipV: false,
    };
    const t = thumbTransform(project, info, 56);
    const layout = previewLayout(project, info, { width: 56, height: 56 }, 'cover');
    expect(t.clip).toEqual(layout.clip);
    for (const p of [
      [0, 0],
      [1, 0],
      [0.5, 0.25],
      [1, 1],
    ] as [number, number][]) {
      const got = apply(t.matrix, [p[0] * t.box, p[1] * t.box]);
      const want = applyAffine(layout.transform, p);
      expect(got[0]).toBeCloseTo(want[0], 6);
      expect(got[1]).toBeCloseTo(want[1], 6);
    }
  });
});
