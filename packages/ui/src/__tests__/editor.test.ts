import { validateProject } from '@react-native-montra/core';
import {
  aspectAfterRotation,
  coverWithinTrim,
  createEditorState,
  editorReducer,
  hasEdits,
  type EditorAction,
  type EditorState,
} from '../editor';
import { imageProject, videoProject } from './fixtures';
import { straightenFit } from '../straighten';

const run = (...actions: EditorAction[]) => actions.reduce(editorReducer, createEditorState(videoProject()));
const transform = (s: EditorState) => s.present.clips[0].transform;

describe('editorReducer', () => {
  it('every action keeps the project valid', () => {
    const s = run(
      { type: 'trim', startMs: 1000, endMs: 4000 },
      { type: 'crop', rect: { x: 0.1, y: 0.1, width: 0.5, height: 0.5 } },
      { type: 'rotate', direction: 'ccw' },
      { type: 'flip', axis: 'h' },
      { type: 'mute', muted: true },
      { type: 'cover', timeMs: 2000 },
      { type: 'output', output: { maxDimension: 720 } },
    );
    expect(() => validateProject(s.present)).not.toThrow();
    expect(s.present.clips[0].trim).toEqual({ startMs: 1000, endMs: 4000 });
    expect(transform(s)).toEqual({
      crop: { x: 0.1, y: 0.1, width: 0.5, height: 0.5 },
      rotation: 270,
      flipH: true,
      flipV: false,
    });
    expect(s.present.audio.muted).toBe(true);
    expect(s.present.cover).toEqual({ timeMs: 2000 });
    expect(s.present.output.maxDimension).toBe(720);
  });

  it('rotate cw four times is the identity and keeps the crop (it is in source space)', () => {
    const crop = { x: 0, y: 0, width: 0.5, height: 1 };
    const cw = { type: 'rotate', direction: 'cw' } as const;
    const s = run({ type: 'crop', rect: crop }, cw, cw, cw, cw);
    expect(transform(s)).toEqual({ crop, rotation: 0, flipH: false, flipV: false });
    expect(transform(run(cw)).rotation).toBe(90);
  });

  it('flip toggles', () => {
    const h = { type: 'flip', axis: 'h' } as const;
    expect(transform(run(h)).flipH).toBe(true);
    expect(transform(run(h, h)).flipH).toBe(false);
    expect(transform(run({ type: 'flip', axis: 'v' })).flipV).toBe(true);
  });

  it('undo, redo, and a new action clears the future', () => {
    let s = run({ type: 'mute', muted: true }, { type: 'flip', axis: 'h' });
    s = editorReducer(s, { type: 'undo' });
    expect(transform(s).flipH).toBe(false);
    expect(s.present.audio.muted).toBe(true);
    s = editorReducer(s, { type: 'redo' });
    expect(transform(s).flipH).toBe(true);
    s = editorReducer(editorReducer(s, { type: 'undo' }), { type: 'flip', axis: 'v' });
    expect(s.future).toEqual([]);
    expect(editorReducer(s, { type: 'redo' })).toBe(s);
  });

  it('an action that changes nothing adds no history', () => {
    const s = run({ type: 'mute', muted: false }, { type: 'crop', rect: undefined });
    expect(s.past).toEqual([]);
  });

  it('a gesture commits once, so it is one undo step', () => {
    const s = run({ type: 'trim', startMs: 0, endMs: 5000 }, { type: 'trim', startMs: 500, endMs: 5000 });
    expect(editorReducer(s, { type: 'undo' }).present.clips[0].trim).toEqual({ startMs: 0, endMs: 5000 });
  });

  it('reset returns to the initial project as one undoable step', () => {
    const s = run({ type: 'flip', axis: 'h' }, { type: 'reset' });
    expect(s.present).toEqual(videoProject());
    expect(transform(editorReducer(s, { type: 'undo' })).flipH).toBe(true);
  });

  it('caps history at 100', () => {
    let s = createEditorState(videoProject());
    for (let i = 0; i < 150; i++) s = editorReducer(s, { type: 'trim', startMs: 0, endMs: 1000 + i });
    expect(s.past).toHaveLength(100);
  });

  it('never mutates the previous project', () => {
    const before = createEditorState(videoProject());
    const snapshot = JSON.stringify(before.present);
    editorReducer(before, { type: 'crop', rect: { x: 0, y: 0, width: 0.5, height: 0.5 } });
    editorReducer(before, { type: 'trim', startMs: 0, endMs: 100 });
    expect(JSON.stringify(before.present)).toBe(snapshot);
  });
});

describe('editor: aspect after rotation', () => {
  it('a quarter turn inverts the locked aspect, a half turn keeps it', () => {
    expect(aspectAfterRotation(16 / 9, 0, 90)).toBeCloseTo(9 / 16, 9);
    expect(aspectAfterRotation(4 / 5, 90, 0)).toBeCloseTo(5 / 4, 9);
    expect(aspectAfterRotation(16 / 9, 90, 270)).toBeCloseTo(16 / 9, 9);
    expect(aspectAfterRotation(undefined, 0, 90)).toBeUndefined();
  });
});

describe('editor: cover within trim', () => {
  it('clamps the cover into the trim, and into the clip without one', () => {
    const p = videoProject();
    expect(coverWithinTrim(500, p.clips[0].trim, 10_000)).toBe(500);
    expect(coverWithinTrim(500, { startMs: 1000, endMs: 2000 }, 10_000)).toBe(1000);
    expect(coverWithinTrim(5000, { startMs: 1000, endMs: 2000 }, 10_000)).toBe(2000);
    expect(coverWithinTrim(20_000, undefined, 10_000)).toBe(10_000);
  });
});

describe('transaction', () => {
  const base = () => run({ type: 'mute', muted: true });

  it('transaction: revert restores the snapshot and drops session history', () => {
    const s = [
      { type: 'begin' },
      { type: 'rotate', direction: 'cw' },
      { type: 'flip', axis: 'h' },
      { type: 'revert' },
    ].reduce((st, a) => editorReducer(st, a as EditorAction), base());
    expect(s.present).toEqual(base().present);
    expect(s.past).toHaveLength(1);
    expect(s.future).toEqual([]);
    expect(s.session).toBeUndefined();
  });

  it('transaction: commit squashes the session into one undo step', () => {
    let s = [
      { type: 'begin' },
      { type: 'rotate', direction: 'cw' },
      { type: 'flip', axis: 'h' },
      { type: 'commit' },
    ].reduce((st, a) => editorReducer(st, a as EditorAction), base());
    expect(s.past).toHaveLength(2);
    expect(transform(s)).toMatchObject({ rotation: 90, flipH: true });
    s = editorReducer(s, { type: 'undo' });
    expect(s.present).toEqual(base().present);
  });

  it('transaction: commit with no change pushes nothing', () => {
    const s = [{ type: 'begin' }, { type: 'commit' }].reduce(
      (st, a) => editorReducer(st, a as EditorAction),
      base(),
    );
    expect(s.past).toHaveLength(1);
    expect(s.session).toBeUndefined();
  });

  it('transaction: undo inside a session stops at the session start', () => {
    const s = [
      { type: 'begin' },
      { type: 'rotate', direction: 'cw' },
      { type: 'undo' },
      { type: 'undo' },
    ].reduce((st, a) => editorReducer(st, a as EditorAction), base());
    expect(s.present).toEqual(base().present);
    expect(s.present.audio.muted).toBe(true);
    expect(s.past).toHaveLength(1);
  });

  it('transaction: begin while in a session commits the previous one', () => {
    let s = [
      { type: 'begin' },
      { type: 'rotate', direction: 'cw' },
      { type: 'begin' },
      { type: 'flip', axis: 'v' },
      { type: 'revert' },
    ].reduce((st, a) => editorReducer(st, a as EditorAction), base());
    expect(transform(s)).toMatchObject({ rotation: 90, flipV: false });
    s = editorReducer(s, { type: 'undo' });
    expect(transform(s).rotation).toBe(0);
  });
});

describe('transaction history', () => {
  const reduce = (s: EditorState, ...actions: EditorAction[]) => actions.reduce(editorReducer, s);

  it('transaction: redo inside a session never replays edits from outside it', () => {
    let s = reduce(run({ type: 'mute', muted: true }), { type: 'rotate', direction: 'cw' }, { type: 'undo' });
    s = reduce(s, { type: 'begin' }, { type: 'redo' });
    expect(transform(s).rotation).toBe(0);
    s = reduce(s, { type: 'revert' }, { type: 'redo' });
    expect(transform(s).rotation).toBe(90);
  });

  it('transaction: a session with no edits keeps the redo stack', () => {
    let s = reduce(run({ type: 'rotate', direction: 'cw' }), { type: 'undo' });
    s = reduce(s, { type: 'begin' }, { type: 'commit' }, { type: 'redo' });
    expect(transform(s).rotation).toBe(90);
  });

  it('transaction: a full history still squashes the session into one step', () => {
    let s = createEditorState(videoProject());
    for (let i = 0; i < 101; i++) s = editorReducer(s, { type: 'cover', timeMs: i + 1 });
    const before = s.present;
    s = reduce(s, { type: 'begin' }, { type: 'rotate', direction: 'cw' }, { type: 'flip', axis: 'h' });
    expect(s.past.length).toBeGreaterThan(s.session!.depth);
    s = reduce(s, { type: 'commit' }, { type: 'undo' });
    expect(s.present).toEqual(before);
    s = reduce(
      s,
      { type: 'begin' },
      { type: 'rotate', direction: 'cw' },
      { type: 'revert' },
      { type: 'undo' },
    );
    expect(s.present.cover?.timeMs).toBe(100);
  });
});

it('transaction: commit drops redo entries from inside the session', () => {
  let s = [
    { type: 'begin' },
    { type: 'rotate', direction: 'cw' },
    { type: 'flip', axis: 'h' },
    { type: 'undo' },
    { type: 'commit' },
  ].reduce((st, a) => editorReducer(st, a as EditorAction), createEditorState(videoProject()));
  expect(s.future).toEqual([]);
  s = editorReducer(s, { type: 'redo' });
  expect(s.present.clips[0].transform).toMatchObject({ rotation: 90, flipH: false });
});

describe('locked aspect', () => {
  // Output aspect of the cropped, rotated frame in pixels.
  const outputAspect = (s: EditorState) => {
    const t = transform(s);
    const c = t.crop ?? { x: 0, y: 0, width: 1, height: 1 };
    const w = c.width * 1920;
    const h = c.height * 1080;
    return t.rotation % 180 === 0 ? w / h : h / w;
  };
  const locked = (...actions: EditorAction[]) =>
    actions.reduce(editorReducer, createEditorState(videoProject(), { aspect: 1 }));

  it('starts with the largest centered crop of the aspect, outside history', () => {
    const s = locked();
    expect(outputAspect(s)).toBeCloseTo(1, 5);
    expect(transform(s).crop).toEqual({ x: 0.21875, y: 0, width: 0.5625, height: 1 });
    expect(s.past).toEqual([]);
  });

  it('refits after a quarter turn', () => {
    const s = createEditorState(videoProject(), { aspect: 3 });
    const rotated = editorReducer(s, { type: 'rotate', direction: 'cw' });
    expect(outputAspect(rotated)).toBeCloseTo(3, 5);
  });

  it('clearing the crop refits it', () => {
    const s = locked({ type: 'crop', rect: undefined });
    expect(outputAspect(s)).toBeCloseTo(1, 5);
  });

  it('a wrong-aspect crop from app code is fitted inside it', () => {
    const s = locked({ type: 'crop', rect: { x: 0, y: 0, width: 1, height: 0.5 } });
    expect(outputAspect(s)).toBeCloseTo(1, 5);
    // Centered in the requested rect: 540 px wide out of 1920, inside the top half.
    expect(transform(s).crop!.y).toBeCloseTo(0, 5);
    expect(transform(s).crop!.height).toBeCloseTo(0.5, 5);
  });

  it('reset keeps the aspect', () => {
    const s = locked({ type: 'rotate', direction: 'cw' }, { type: 'reset' });
    expect(outputAspect(s)).toBeCloseTo(1, 5);
  });
});

describe('duration constraints', () => {
  // The fixture is 10 s long.
  const limited = (...actions: EditorAction[]) =>
    actions.reduce(
      editorReducer,
      createEditorState(videoProject(), { maxDurationMs: 4000, minDurationMs: 1000 }),
    );
  const trimOf = (s: EditorState) => s.present.clips[0].trim;

  it('a longer source opens trimmed to the max, outside history', () => {
    const s = limited();
    expect(trimOf(s)).toEqual({ startMs: 0, endMs: 4000 });
    expect(s.past).toEqual([]);
  });

  it('a trim longer than the max keeps its start and shortens', () => {
    expect(trimOf(limited({ type: 'trim', startMs: 2000, endMs: 9000 }))).toEqual({
      startMs: 2000,
      endMs: 6000,
    });
  });

  it('a trim shorter than the min grows its end', () => {
    expect(trimOf(limited({ type: 'trim', startMs: 2000, endMs: 2200 }))).toEqual({
      startMs: 2000,
      endMs: 3000,
    });
  });

  it('a min trim at the end of the source shifts its start', () => {
    expect(trimOf(limited({ type: 'trim', startMs: 9800, endMs: 10_000 }))).toEqual({
      startMs: 9000,
      endMs: 10_000,
    });
  });

  it('a resumed project with a longer trim is clamped', () => {
    const project = videoProject();
    project.clips[0].trim = { startMs: 1000, endMs: 9000 };
    expect(trimOf(createEditorState(project, { maxDurationMs: 4000 }))).toEqual({
      startMs: 1000,
      endMs: 5000,
    });
  });

  it('reset keeps the max', () => {
    expect(trimOf(limited({ type: 'trim', startMs: 1000, endMs: 3000 }, { type: 'reset' }))).toEqual({
      startMs: 0,
      endMs: 4000,
    });
  });
});

describe('straighten', () => {
  const runImage = (...actions: EditorAction[]) =>
    actions.reduce(editorReducer, createEditorState(imageProject()));
  const inside = (s: EditorState) => {
    const t = transform(s);
    const fitted = straightenFit(t.crop ?? { x: 0, y: 0, width: 1, height: 1 }, t.straighten ?? 0, 1.5);
    return JSON.stringify(fitted) === JSON.stringify(t.crop ?? { x: 0, y: 0, width: 1, height: 1 });
  };

  it('shrinks the crop into the rotated content', () => {
    const s = runImage({ type: 'straighten', degrees: 10 });
    expect(transform(s).straighten).toBe(10);
    expect(transform(s).crop!.width).toBeLessThan(1);
    expect(inside(s)).toBe(true);
    expect(() => validateProject(s.present)).not.toThrow();
  });

  it('grows back from the drag start crop', () => {
    const s = runImage(
      { type: 'straighten', degrees: 10, from: undefined },
      { type: 'straighten', degrees: 0, from: undefined },
    );
    expect(transform(s).straighten ?? 0).toBe(0);
    expect(transform(s).crop).toBeUndefined();
  });

  it('fits a later crop', () => {
    const s = runImage(
      { type: 'straighten', degrees: 15 },
      { type: 'crop', rect: { x: 0, y: 0, width: 1, height: 1 } },
    );
    expect(transform(s).crop!.width).toBeLessThan(1);
    expect(inside(s)).toBe(true);
  });

  it('straightens video and fits the crop', () => {
    const s = run({ type: 'straighten', degrees: 10 });
    expect(transform(s).straighten).toBe(10);
    expect(transform(s).crop!.width).toBeLessThan(1);
    expect(() => validateProject(s.present)).not.toThrow();
  });

  it('clamps to -45..45', () => {
    expect(transform(runImage({ type: 'straighten', degrees: 60 })).straighten).toBe(45);
  });
});

describe('straighten with constraints and history', () => {
  const locked = (...actions: EditorAction[]) =>
    actions.reduce(editorReducer, createEditorState(imageProject(), { aspect: 1 }));
  const pixelAspect = (s: EditorState) => {
    const c = transform(s).crop!;
    return (c.width * 1200) / (c.height * 800);
  };
  const fitsContent = (s: EditorState) => {
    const t = transform(s);
    const c = t.crop ?? { x: 0, y: 0, width: 1, height: 1 };
    return JSON.stringify(straightenFit(c, t.straighten ?? 0, 1.5)) === JSON.stringify(c);
  };

  it('a locked aspect survives straighten from the full crop', () => {
    const s = locked({ type: 'straighten', degrees: 12, from: undefined });
    expect(pixelAspect(s)).toBeCloseTo(1);
    expect(fitsContent(s)).toBe(true);
  });

  it('rotating a straightened avatar keeps the crop inside the content', () => {
    const s = locked({ type: 'straighten', degrees: 12 }, { type: 'rotate', direction: 'cw' });
    expect(fitsContent(s)).toBe(true);
    expect(pixelAspect(s)).toBeCloseTo(1);
  });

  it('a straightened project opens with its crop inside the content', () => {
    const p = imageProject();
    p.clips[0].transform.straighten = 20;
    const s = createEditorState(p, { aspect: 1 });
    expect(fitsContent({ ...s })).toBe(true);
  });

  it('one dial drag is one undo step', () => {
    const s = locked(
      { type: 'straighten', degrees: 1, gesture: 7 },
      { type: 'straighten', degrees: 2, gesture: 7 },
      { type: 'straighten', degrees: 3, gesture: 7 },
      { type: 'straighten', degrees: 4, gesture: 8 },
    );
    expect(transform(s).straighten).toBe(4);
    const back = editorReducer(s, { type: 'undo' });
    expect(transform(back).straighten).toBe(3);
    expect(transform(editorReducer(back, { type: 'undo' })).straighten ?? 0).toBe(0);
  });
});

describe('adjust', () => {
  const adjust = (s: EditorState) => s.present.clips[0].adjust;

  it('sets one value on video and image, clamped', () => {
    expect(adjust(run({ type: 'adjust', key: 'brightness', value: 0.4 }))).toEqual({ brightness: 0.4 });
    const img = [{ type: 'adjust', key: 'contrast', value: 3 } as EditorAction].reduce(
      editorReducer,
      createEditorState(imageProject()),
    );
    expect(adjust(img)).toEqual({ contrast: 1 });
  });

  it('zero removes the key and an empty adjust', () => {
    const s = run({ type: 'adjust', key: 'warmth', value: 0.2 }, { type: 'adjust', key: 'warmth', value: 0 });
    expect(s.present.clips[0]).not.toHaveProperty('adjust');
    expect(() => validateProject(s.present)).not.toThrow();
  });

  it('one drag is one undo step', () => {
    const s = run(
      { type: 'adjust', key: 'saturation', value: 0.1, gesture: 3 },
      { type: 'adjust', key: 'saturation', value: 0.2, gesture: 3 },
      { type: 'adjust', key: 'saturation', value: 0.3, gesture: 3 },
    );
    expect(adjust(s)).toEqual({ saturation: 0.3 });
    expect(editorReducer(s, { type: 'undo' }).present.clips[0]).not.toHaveProperty('adjust');
  });

  it('a drag whose first move changes nothing is still an undo step', () => {
    const s = run(
      { type: 'adjust', key: 'saturation', value: 0, gesture: 3 },
      { type: 'adjust', key: 'saturation', value: 0.2, gesture: 3 },
    );
    expect(s.past).toHaveLength(1);
    expect(editorReducer(s, { type: 'undo' }).present.clips[0]).not.toHaveProperty('adjust');
  });
});

describe('setAdjust', () => {
  const adjust = (s: EditorState) => s.present.clips[0].adjust;

  it('replaces every value in one undo step, clamped, zeros dropped', () => {
    const s = run(
      { type: 'adjust', key: 'brightness', value: 0.4 },
      { type: 'setAdjust', adjust: { saturation: -2, contrast: 0.2, warmth: 0 } },
    );
    expect(adjust(s)).toEqual({ saturation: -1, contrast: 0.2 });
    expect(adjust([{ type: 'undo' } as EditorAction].reduce(editorReducer, s))).toEqual({ brightness: 0.4 });
  });

  it('an empty adjust removes it', () => {
    const s = run({ type: 'adjust', key: 'warmth', value: 0.2 }, { type: 'setAdjust', adjust: {} });
    expect(s.present.clips[0]).not.toHaveProperty('adjust');
  });
});

describe('speed', () => {
  const limited = (...actions: EditorAction[]) =>
    actions.reduce(editorReducer, createEditorState(videoProject(), { maxDurationMs: 2000 }));
  const trimOf = (s: EditorState) => s.present.clips[0].trim;

  it('sets the speed in one undo step, 1 removes it', () => {
    const s = run({ type: 'speed', speed: 2 });
    expect(s.present.clips[0].speed).toBe(2);
    expect(run({ type: 'speed', speed: 2 }, { type: 'speed', speed: 1 }).present.clips[0]).not.toHaveProperty(
      'speed',
    );
    expect([{ type: 'undo' } as EditorAction].reduce(editorReducer, s).present.clips[0]).not.toHaveProperty(
      'speed',
    );
  });

  it('clamps to 0.25..4', () => {
    expect(run({ type: 'speed', speed: 10 }).present.clips[0].speed).toBe(4);
    expect(run({ type: 'speed', speed: 0.1 }).present.clips[0].speed).toBe(0.25);
  });

  it('maxDurationMs bounds the output: a faster clip takes more source, a slower one less', () => {
    expect(trimOf(limited({ type: 'speed', speed: 2 }, { type: 'trim', startMs: 0, endMs: 5000 }))).toEqual({
      startMs: 0,
      endMs: 4000,
    });
    expect(trimOf(limited({ type: 'speed', speed: 0.5 }))).toEqual({ startMs: 0, endMs: 1000 });
  });

  it('slowing an untrimmed clip past maxDurationMs trims it', () => {
    const s = [{ type: 'speed', speed: 0.25 } as EditorAction].reduce(
      editorReducer,
      createEditorState(videoProject(), { maxDurationMs: 20_000 }),
    );
    expect(trimOf(s)).toEqual({ startMs: 0, endMs: 5000 });
  });

  it('opening a sped-up project keeps a trim that fits the output limit', () => {
    const p = videoProject();
    p.clips[0].speed = 2;
    expect(trimOf(createEditorState(p, { maxDurationMs: 2000 }))).toEqual({ startMs: 0, endMs: 4000 });
    p.clips[0].trim = { startMs: 1000, endMs: 5000 };
    expect(trimOf(createEditorState(p, { maxDurationMs: 2000 }))).toEqual({ startMs: 1000, endMs: 5000 });
  });
});

describe('hasEdits', () => {
  it('an open tool with nothing changed is not an edit', () => {
    expect(hasEdits(run({ type: 'begin' }))).toBe(false);
    expect(hasEdits(run({ type: 'begin' }, { type: 'rotate', direction: 'cw' }, { type: 'undo' }))).toBe(
      false,
    );
  });

  it('counts changes made before and inside an open tool', () => {
    expect(hasEdits(run({ type: 'begin' }, { type: 'rotate', direction: 'cw' }))).toBe(true);
    expect(hasEdits(run({ type: 'mute', muted: true }, { type: 'begin' }))).toBe(true);
  });
});
