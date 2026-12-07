import { useCallback, useMemo, useReducer, useRef } from 'react';
import type { Adjust, EditProject, NormalizedRect, OutputOptions } from '@react-native-montra/core';
import {
  createEditorState,
  editorReducer,
  type EditorAction,
  type EditorConstraints,
  type EditorState,
} from './editor';

export type Editor = {
  project: EditProject;
  // The project including actions dispatched since the last render, e.g. right before an export.
  getProject(): EditProject;
  // The whole state, history included; pass it back to useEditor to resume.
  getState(): EditorState;
  dispatch(action: EditorAction): void;
  undo(): void;
  redo(): void;
  canUndo: boolean;
  canRedo: boolean;
  setTrim(startMs: number, endMs: number): void;
  setCrop(rect: NormalizedRect | undefined): void;
  rotate(direction?: 'cw' | 'ccw'): void;
  flip(axis: 'h' | 'v'): void;
  // Images only, -45..45 degrees clockwise. `from`: the crop to fit from (a drag's start crop, undefined = full).
  // Calls sharing `gesture` make one undo step.
  straighten(degrees: number, options?: { from?: NormalizedRect; gesture?: number }): void;
  adjust(key: keyof Adjust, value: number, options?: { gesture?: number }): void;
  // Replaces every adjust value in one step (a filter preset).
  setAdjust(adjust: Adjust): void;
  // Video playback rate, 0.25..4.
  setSpeed(speed: number): void;
  setMuted(muted: boolean): void;
  setCover(timeMs: number | undefined): void;
  setOutput(output: Partial<OutputOptions>): void;
  reset(): void;
  // Tool sessions: everything between begin and commit is one undo step; revert drops it.
  begin(): void;
  commit(): void;
  revert(): void;
  inSession: boolean;
  constraints?: EditorConstraints;
};

// Editing state with undo/redo. The initial project (or a saved state, history included) is read once;
// remount (or change `key`) to edit another one.
// Constraints hold for every edit: a locked aspect is refitted after rotate or reset, trims are clamped.
export function useEditor(initial: EditProject | EditorState, constraints?: EditorConstraints): Editor {
  const [state, dispatch] = useReducer(editorReducer, undefined, () =>
    'present' in initial ? initial : createEditorState(initial, constraints),
  );
  // The reducer is pure, so applying it eagerly gives the state the next render will have.
  const latest = useRef<EditorState | null>(null);
  if (latest.current === null) latest.current = state;
  const act = useCallback((action: EditorAction) => {
    latest.current = editorReducer(latest.current!, action);
    dispatch(action);
  }, []);
  const actions = useMemo(
    () => ({
      dispatch: act,
      getProject: () => latest.current!.present,
      getState: () => latest.current!,
      undo: () => act({ type: 'undo' }),
      redo: () => act({ type: 'redo' }),
      setTrim: (startMs: number, endMs: number) => act({ type: 'trim', startMs, endMs }),
      setCrop: (rect: NormalizedRect | undefined) => act({ type: 'crop', rect }),
      rotate: (direction: 'cw' | 'ccw' = 'cw') => act({ type: 'rotate', direction }),
      flip: (axis: 'h' | 'v') => act({ type: 'flip', axis }),
      straighten: (degrees: number, options?: { from?: NormalizedRect; gesture?: number }) =>
        act({ type: 'straighten', degrees, ...options }),
      adjust: (key: keyof Adjust, value: number, options?: { gesture?: number }) =>
        act({ type: 'adjust', key, value, ...options }),
      setAdjust: (adjust: Adjust) => act({ type: 'setAdjust', adjust }),
      setSpeed: (speed: number) => act({ type: 'speed', speed }),
      setMuted: (muted: boolean) => act({ type: 'mute', muted }),
      setCover: (timeMs: number | undefined) => act({ type: 'cover', timeMs }),
      setOutput: (output: Partial<OutputOptions>) => act({ type: 'output', output }),
      reset: () => act({ type: 'reset' }),
      begin: () => act({ type: 'begin' }),
      commit: () => act({ type: 'commit' }),
      revert: () => act({ type: 'revert' }),
    }),
    [act],
  );
  return useMemo(
    () => ({
      ...actions,
      project: state.present,
      canUndo: state.past.length > (state.session?.depth ?? 0),
      canRedo: state.future.length > 0,
      inSession: !!state.session,
      constraints: state.constraints,
    }),
    [actions, state],
  );
}
