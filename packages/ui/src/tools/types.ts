import type { ComponentType, ReactNode } from 'react';
import type { MediaInfo } from '@react-native-montra/core';
import type { IconName } from '../icons';
import type { Editor } from '../useEditor';
import type { PlaybackTime } from '../usePreviewSync';

export type PlayerControls = {
  paused: boolean;
  setPaused(paused: boolean): void;
  // Read it with usePlaybackTime(player.time) so only that component re-renders as it plays.
  time: PlaybackTime;
  // Coalesced: while a seek runs only the latest request is kept.
  seek(timeMs: number, options?: { exact?: boolean }): void;
  // While true the preview shows the whole clip, so a widened trim can be seen.
  scrubbing: boolean;
  setScrubbing(on: boolean): void;
};

export type ToolProps = {
  editor: Editor;
  info: MediaInfo;
  uri: string;
  // Present for video; images have nothing to play.
  player?: PlayerControls;
  // Keeps the session's edits and closes the tool, like ✓.
  close(): void;
};

export type EditorTool = {
  id: string;
  label: string;
  icon: IconName | ((props: { color: string; size: number }) => ReactNode);
  kinds: ('video' | 'image')[];
  Panel: ComponentType<ToolProps>;
  // Replaces the preview while the tool is open (the cropper does).
  Stage?: ComponentType<ToolProps>;
  // Hides the shell's timeline while open, for tools with their own strip (Cover).
  hideTimeline?: boolean;
};
