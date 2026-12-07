import { MontraError, previewLayout, type EditProject, type MediaInfo } from '@react-native-montra/core';

export type CarouselJob<T> = (onProgress: (p: number) => void) => { promise: Promise<T>; cancel(): void };

// The only item stays: a post needs at least one.
export function removeItem<T>(items: T[], index: number, active: number): { items: T[]; active: number } {
  if (items.length <= 1) return { items, active };
  const next = items.filter((_, i) => i !== index);
  const shifted = index < active ? active - 1 : active;
  return { items: next, active: Math.min(shifted, next.length - 1) };
}

// Moves one item to another position; `active` keeps pointing at the same item.
export function moveItem<T>(
  items: T[],
  from: number,
  to: number,
  active: number,
): { items: T[]; active: number } {
  const target = Math.max(0, Math.min(items.length - 1, to));
  if (target === from) return { items, active };
  const next = [...items];
  const [moved] = next.splice(from, 1);
  next.splice(target, 0, moved!);
  const order = items.map((_, i) => i);
  const [index] = order.splice(from, 1);
  order.splice(target, 0, index!);
  return { items: next, active: order.indexOf(active) };
}

// Brings a removed item back where it was, or at the end, and opens it.
export function restoreItem<T>(items: T[], item: T, index: number): { items: T[]; active: number } {
  const at = Math.min(Math.max(0, index), items.length);
  return { items: [...items.slice(0, at), item, ...items.slice(at)], active: at };
}

// Where a removed item goes back: right after the item that preceded it, wherever that one is now.
export function restoreIndex(keys: string[], removed: { index: number; after?: string }): number {
  if (removed.after === undefined) return 0;
  const at = keys.indexOf(removed.after);
  return at >= 0 ? at + 1 : Math.min(removed.index, keys.length);
}

// A square thumbnail framed like the export: an image box of `box`×`box` points, placed with `matrix`
// (RN 4×4, transformOrigin top-left) inside `clip`, which the caller clips to `size`.
export function thumbTransform(
  project: EditProject,
  info: MediaInfo,
  size: number,
): { clip: { x: number; y: number; width: number; height: number }; box: number; matrix: number[] } {
  // Decoded at the box size before the matrix scales it: large enough that a tight crop stays sharp.
  const box = size * 3;
  const { clip, transform: t } = previewLayout(project, info, { width: size, height: size }, 'cover');
  const [a, b, c, d, tx, ty] = t;
  return { clip, box, matrix: [a / box, b / box, 0, 0, c / box, d / box, 0, 0, 0, 0, 1, 0, tx, ty, 0, 1] };
}

// Runs the jobs in order; progress is overall, 0..1. A failure or cancel deletes what was already made.
export function exportAll<T>(
  jobs: CarouselJob<T>[],
  onProgress: (p: number) => void,
  remove: (result: T) => Promise<unknown>,
): { promise: Promise<T[]>; cancel(): void } {
  let cancelled = false;
  let running: { cancel(): void } | undefined;
  const done: T[] = [];
  const cleanUp = () => Promise.all(done.map((r) => remove(r).catch(() => {})));

  const promise = (async () => {
    try {
      for (const [i, job] of jobs.entries()) {
        if (cancelled) break;
        onProgress(i / jobs.length);
        const started = job((p) => onProgress((i + p) / jobs.length));
        running = started;
        done.push(await started.promise);
        running = undefined;
      }
      if (cancelled) throw new MontraError('CANCELLED', 'Export cancelled');
      onProgress(1);
      return done;
    } catch (e) {
      await cleanUp();
      throw cancelled ? new MontraError('CANCELLED', 'Export cancelled') : e;
    }
  })();

  return {
    promise,
    cancel: () => {
      cancelled = true;
      running?.cancel();
    },
  };
}
