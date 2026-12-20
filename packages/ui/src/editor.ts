import { straightenFit } from './straighten';
import type {
  Adjust,
  EditProject,
  NormalizedRect,
  OutputOptions,
  Rotation,
  Transform,
} from '@react-native-montra/core';
import { cropForAspect, fitCropToAspect } from './crop';
import { initialTrim } from './trim';

export type EditorAction =
  | { type: 'trim'; startMs: number; endMs: number }
  | { type: 'crop'; rect: NormalizedRect | undefined }
  | { type: 'rotate'; direction: 'cw' | 'ccw' }
  | { type: 'flip'; axis: 'h' | 'v' }
  // Images only. `from` is the crop to fit from (a dial's drag-start crop), so the crop grows back toward 0°.
  // `gesture`: actions sharing an id (one dial drag) make one undo step.
  | { type: 'straighten'; degrees: number; from?: NormalizedRect; gesture?: number }
  // `gesture` as for straighten: one slider drag is one undo step.
  | { type: 'adjust'; key: keyof Adjust; value: number; gesture?: number }
  // Every value at once (a filter preset); keys left out become 0.
  | { type: 'setAdjust'; adjust: Adjust }
  // Video playback rate, clamped to 0.25..4; the trim is re-clamped so the output stays within the limits.
  | { type: 'speed'; speed: number }
  | { type: 'mute'; muted: boolean }
  | { type: 'cover'; timeMs: number | undefined }
  | { type: 'output'; output: Partial<OutputOptions> }
  | { type: 'reset' }
  | { type: 'undo' }
  | { type: 'redo' }
  // A tool session: everything between begin and commit is one undo step; revert drops it.
  | { type: 'begin' }
  | { type: 'commit' }
  | { type: 'revert' };

export type EditorState = {
  initial: EditProject;
  past: EditProject[];
  present: EditProject;
  future: EditProject[];
  // depth is past.length at begin: undo inside the session never goes below it.
  session?: { snapshot: EditProject; depth: number; future: EditProject[] };
  constraints?: EditorConstraints;
  // The gesture id of the last straighten action, so the next one of the same drag replaces it in history.
  lastGesture?: number;
};

// Limits every edit obeys, whichever tool makes it.
export type EditorConstraints = {
  // Crop output width / height the user cannot change (avatars, banners).
  aspect?: number;
  // Trim length bounds; a longer source opens trimmed to maxDurationMs.
  minDurationMs?: number;
  maxDurationMs?: number;
};

const HISTORY_LIMIT = 100;

export function createEditorState(project: EditProject, constraints?: EditorConstraints): EditorState {
  let initial = project;
  if (constraints?.aspect !== undefined) initial = fitAspect(initial, constraints.aspect);
  initial = fitStraighten(initial);
  const durationMs = project.clips[0].source.info?.durationMs;
  const existing = project.clips[0].trim;
  const speed = project.clips[0].speed ?? 1;
  const max = constraints?.maxDurationMs;
  const trim =
    existing && constraints
      ? clampTrim({ type: 'trim', ...existing }, constraints, durationMs, speed)
      : durationMs === undefined
        ? undefined
        : initialTrim(durationMs, max === undefined ? undefined : max * speed);
  if (trim)
    initial = {
      ...initial,
      clips: [{ ...initial.clips[0], trim: { startMs: trim.startMs, endMs: trim.endMs } }],
    };
  return { initial, past: [], present: initial, future: [], constraints };
}

// The largest centered crop of the aspect; needs the source size from the project.
function fitAspect(project: EditProject, aspect: number): EditProject {
  const clip = project.clips[0];
  const info = clip.source.info;
  if (!info) return project;
  const crop = cropForAspect(clip.transform, info, aspect);
  return { ...project, clips: [{ ...clip, transform: { ...clip.transform, crop } }] };
}

// A crop from any writer (app code, a custom tool) is fitted inside itself to the locked aspect.
function fitRect(project: EditProject, aspect: number): EditProject {
  const clip = project.clips[0];
  const { crop } = clip.transform;
  if (!crop || !clip.source.info) return project;
  const fitted = fitCropToAspect(crop, clip.transform, clip.source.info, aspect);
  return { ...project, clips: [{ ...clip, transform: { ...clip.transform, crop: fitted } }] };
}

type TrimAction = Extract<EditorAction, { type: 'trim' }>;

// The limits bound the output, so the source span scales with the speed.
function clampTrim(action: TrimAction, c: EditorConstraints, durationMs = Infinity, speed = 1): TrimAction {
  let { startMs, endMs } = action;
  const max = c.maxDurationMs === undefined ? undefined : c.maxDurationMs * speed;
  const min = c.minDurationMs === undefined ? undefined : c.minDurationMs * speed;
  if (max !== undefined) endMs = Math.min(endMs, startMs + max);
  if (min !== undefined && endMs - startMs < min) {
    endMs = Math.min(durationMs, startMs + min);
    startMs = Math.max(0, endMs - min);
  }
  return { ...action, startMs, endMs };
}

// One dispatched action is one undo step; components dispatch once per gesture end, never per frame.
export function editorReducer(state: EditorState, action: EditorAction): EditorState {
  if (action.type === 'begin') {
    const committed = editorReducer(state, { type: 'commit' });
    // Redo inside a session must not replay edits from outside it; the stack comes back if nothing changes.
    return {
      ...committed,
      future: [],
      session: { snapshot: committed.present, depth: committed.past.length, future: committed.future },
    };
  }
  if (action.type === 'commit' || action.type === 'revert') {
    const { session, ...rest } = state;
    if (!session) return state;
    const past = rest.past.slice(0, session.depth);
    if (action.type === 'revert') return { ...rest, past, present: session.snapshot, future: session.future };
    if (rest.past.length === session.depth) return { ...rest, future: session.future };
    return { ...rest, past: [...past, session.snapshot].slice(-HISTORY_LIMIT), future: [] };
  }
  if (action.type === 'undo') {
    if (state.session && state.past.length <= state.session.depth) return state;
    const previous = state.past[state.past.length - 1];
    if (!previous) return state;
    return {
      ...state,
      past: state.past.slice(0, -1),
      present: previous,
      future: [state.present, ...state.future],
    };
  }
  if (action.type === 'redo') {
    const [next, ...future] = state.future;
    if (!next) return state;
    return { ...state, past: [...state.past, state.present], present: next, future };
  }
  const c = state.constraints;
  let next = apply(
    state.present,
    state.initial,
    c && action.type === 'trim'
      ? clampTrim(action, c, state.present.clips[0].source.info?.durationMs, state.present.clips[0].speed)
      : action,
  );
  const durationMs = next.clips[0].source.info?.durationMs;
  const trimNow =
    next.clips[0].trim ?? (durationMs === undefined ? undefined : { startMs: 0, endMs: durationMs });
  if (c && action.type === 'speed' && trimNow) {
    const t = clampTrim({ type: 'trim', ...trimNow }, c, durationMs, next.clips[0].speed);
    if (next.clips[0].trim || t.startMs !== trimNow.startMs || t.endMs !== trimNow.endMs)
      next = { ...next, clips: [{ ...next.clips[0], trim: { startMs: t.startMs, endMs: t.endMs } }] };
  }
  const resized = action.type === 'crop' || action.type === 'straighten';
  const cropNow = next.clips[0].transform.crop;
  if (c?.aspect !== undefined && (action.type === 'rotate' || (resized && !cropNow)))
    next = fitAspect(next, c.aspect);
  else if (c?.aspect !== undefined && resized && cropNow) next = fitRect(next, c.aspect);
  next = fitStraighten(next);
  const gesture = action.type === 'straighten' || action.type === 'adjust' ? action.gesture : undefined;
  // A no-op must not claim the gesture: its first real change has to open a history step.
  if (JSON.stringify(next) === JSON.stringify(state.present)) return state;
  if (gesture !== undefined && gesture === state.lastGesture)
    return { ...state, present: next, future: [], lastGesture: gesture };
  const past = [...state.past, state.present];
  // Inside a session the cap waits for commit, so `depth` keeps pointing at the session start.
  return {
    ...state,
    past: state.session ? past : past.slice(-HISTORY_LIMIT),
    present: next,
    future: [],
    lastGesture: gesture,
  };
}

function apply(project: EditProject, initial: EditProject, action: EditorAction): EditProject {
  const clip = project.clips[0];
  const withClip = (change: Partial<typeof clip>): EditProject => ({
    ...project,
    clips: [{ ...clip, ...change }],
  });
  const withTransform = (change: Partial<typeof clip.transform>) =>
    withClip({ transform: { ...clip.transform, ...change } });

  switch (action.type) {
    case 'trim':
      return withClip({ trim: { startMs: action.startMs, endMs: action.endMs } });
    case 'crop': {
      const transform = { ...clip.transform, crop: action.rect };
      if (!action.rect) delete transform.crop;
      return withClip({ transform });
    }
    case 'rotate': {
      // The crop is in upright source space, so it keeps selecting the same pixels.
      const step = action.direction === 'cw' ? 90 : 270;
      return withTransform({ rotation: ((clip.transform.rotation + step) % 360) as Rotation });
    }
    case 'straighten': {
      const degrees = Math.max(-45, Math.min(45, action.degrees));
      const transform: Transform = {
        ...clip.transform,
        straighten: degrees,
        crop: 'from' in action ? action.from : clip.transform.crop,
      };
      if (!transform.crop) delete transform.crop;
      if (degrees === 0) delete transform.straighten;
      return withClip({ transform });
    }
    case 'adjust': {
      const adjust: Adjust = { ...clip.adjust, [action.key]: Math.max(-1, Math.min(1, action.value)) };
      if (!adjust[action.key]) delete adjust[action.key];
      const next: EditProject['clips'][0] = { ...clip, adjust };
      if (Object.keys(adjust).length === 0) delete next.adjust;
      return { ...project, clips: [next] };
    }
    case 'setAdjust': {
      const adjust: Adjust = {};
      for (const [k, v] of Object.entries(action.adjust) as [keyof Adjust, number][])
        if (v) adjust[k] = Math.max(-1, Math.min(1, v));
      const next: EditProject['clips'][0] = { ...clip, adjust };
      if (Object.keys(adjust).length === 0) delete next.adjust;
      return { ...project, clips: [next] };
    }
    case 'speed': {
      const next: EditProject['clips'][0] = { ...clip, speed: Math.max(0.25, Math.min(4, action.speed)) };
      if (next.speed === 1 || !Number.isFinite(action.speed)) delete next.speed;
      return { ...project, clips: [next] };
    }
    case 'flip':
      return action.axis === 'h'
        ? withTransform({ flipH: !clip.transform.flipH })
        : withTransform({ flipV: !clip.transform.flipV });
    case 'mute':
      return { ...project, audio: { ...project.audio, muted: action.muted } };
    case 'cover': {
      const next: EditProject = { ...project, cover: { timeMs: action.timeMs ?? 0 } };
      if (action.timeMs === undefined) delete next.cover;
      return next;
    }
    case 'output':
      return { ...project, output: { ...project.output, ...action.output } };
    case 'reset':
      return initial;
    default:
      return project;
  }
}

const FULL = { x: 0, y: 0, width: 1, height: 1 };

// The crop must stay inside the straightened image's content.
function fitStraighten(project: EditProject): EditProject {
  const clip = project.clips[0];
  const { straighten, crop } = clip.transform;
  const info = clip.source.info;
  if (!straighten || !info || info.uprightHeight <= 0) return project;
  const fitted = straightenFit(crop ?? FULL, straighten, info.uprightWidth / info.uprightHeight);
  if (fitted === crop) return project;
  return { ...project, clips: [{ ...clip, transform: { ...clip.transform, crop: fitted } }] };
}

// A locked crop aspect is in output pixels, so a quarter turn inverts it.
// Every change opens a history step, and undoing back to the start pops them all, so an open tool with
// nothing changed does not count.
export const hasEdits = (state: EditorState) => state.past.length > 0;

export function aspectAfterRotation(
  aspect: number | undefined,
  from: number,
  to: number,
): number | undefined {
  if (aspect === undefined) return undefined;
  return (to - from) % 180 === 0 ? aspect : 1 / aspect;
}

export function coverWithinTrim(
  timeMs: number,
  trim: { startMs: number; endMs: number } | undefined,
  durationMs: number,
): number {
  'worklet';
  const lo = trim?.startMs ?? 0;
  const hi = trim?.endMs ?? durationMs;
  return Math.min(Math.max(timeMs, lo), hi);
}
