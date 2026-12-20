import { forwardRef, useEffect, useImperativeHandle, useRef, useState, type ForwardedRef } from 'react';
import { type StyleProp, type ViewStyle } from 'react-native';
import {
  createVideoProject,
  fromNative,
  type EditProject,
  type MediaInfo,
  type MediaSource,
  type MontraError,
  type OutputOptions,
} from '@react-native-montra/core';
import { SourceGate } from './chrome';
import type { CropperProps } from './Cropper';
import { EditorShell, useDiscardGuard, type ChromeSlots } from './EditorShell';
import { ExportSheet } from './ExportSheet';
import { MontraThemeProvider, type ThemeOverrides } from './theme';
import { Timeline } from './Timeline';
import { resolveCropConfig, type CropConfig, type EditorTool } from './tools';
import { useResolvedTools } from './tools/resolve';
import type { TrimmerProps } from './Trimmer';
import { hasEdits } from './editor';
import { useEditor, type Editor } from './useEditor';
import { startVideoExport } from './videoExport';

import type { VideoEditorResult } from './videoExport';
import { useAlive } from './useAlive';

export type { VideoEditorResult };

export type VideoEditorHandle = {
  editor: Editor;
  // Same as pressing Save.
  done(): Promise<void>;
};

export type VideoEditorSlots = ChromeSlots & {
  renderTrimHandle?: TrimmerProps['renderHandle'];
  renderCropHandle?: CropperProps['renderHandle'];
  renderCropOverlay?: CropperProps['renderOverlay'];
};

export type VideoEditorProps = {
  source: string | MediaSource;
  onDone: (result: VideoEditorResult) => void;
  onCancel?: () => void;
  // Android back closes the open tool, then calls onCancel. Pass false, or tie it to screen focus, when your navigator owns back.
  handleBack?: boolean;
  onError?: (error: MontraError) => void;
  // Merged into the project's output options at export.
  exportOptions?: Partial<OutputOptions>;
  theme?: ThemeOverrides;
  // Defaults to videoTools; add, remove or reorder freely.
  tools?: EditorTool[];
  initialTool?: string;
  saveLabel?: string;
  // Trim length bounds; a longer source opens trimmed to maxDurationMs.
  minDurationMs?: number;
  maxDurationMs?: number;
  // Aspect ratios offered, a locked aspect (banners, avatars) or a circle mask.
  crop?: Pick<CropConfig, 'aspectRatios' | 'aspect' | 'shape'>;
  slots?: VideoEditorSlots;
  style?: StyleProp<ViewStyle>;
};

// A complete video editor: timeline trim, crop, rotate, sound, cover, export with progress.
export const VideoEditor = forwardRef<VideoEditorHandle, VideoEditorProps>(function VideoEditor(props, ref) {
  const content = (
    <SourceGate
      source={props.source}
      kind="video"
      onCancel={props.onCancel}
      onError={props.onError}
      style={props.style}
    >
      {(uri, info) => <VideoEditorBody key={uri} {...props} uri={uri} info={info} handleRef={ref} />}
    </SourceGate>
  );
  return props.theme ? <MontraThemeProvider theme={props.theme}>{content}</MontraThemeProvider> : content;
});

function VideoEditorBody({
  uri,
  info,
  onDone,
  onCancel,
  handleBack,
  onError,
  exportOptions,
  tools,
  initialTool,
  saveLabel,
  minDurationMs,
  maxDurationMs,
  crop,
  slots,
  style,
  handleRef,
}: VideoEditorProps & { uri: string; info: MediaInfo; handleRef: ForwardedRef<VideoEditorHandle> }) {
  const editor = useEditor(createVideoProject({ uri, info }), {
    aspect: resolveCropConfig(crop).aspect,
    minDurationMs,
    maxDurationMs,
  });
  const [progress, setProgress] = useState<number | undefined>();
  const job = useRef<{ cancel(): void } | undefined>(undefined);
  const available = useResolvedTools('video', tools, crop, slots);
  const renderTrimHandle = slots?.renderTrimHandle;

  const alive = useAlive();
  const cancelled = useRef(false);
  useEffect(() => () => job.current?.cancel(), []);

  const save = async (current: EditProject) => {
    if (job.current) return;
    cancelled.current = false;
    setProgress(0);
    const running = startVideoExport(current, info, exportOptions, (p) => alive() && setProgress(p));
    job.current = running;
    try {
      const result = await running.promise;
      if (alive() && !cancelled.current) onDone(result);
    } catch (e) {
      const err = fromNative(e);
      if (alive() && err.code !== 'CANCELLED') onError?.(err);
    } finally {
      job.current = undefined;
      if (alive()) setProgress(undefined);
    }
  };

  const cancelExport = () => {
    cancelled.current = true;
    job.current?.cancel();
  };

  useImperativeHandle(handleRef, () => ({
    editor,
    done: () => {
      editor.commit();
      return save(editor.getProject());
    },
  }));

  const discard = useDiscardGuard(() => hasEdits(editor.getState()), onCancel);

  return (
    <EditorShell
      kind="video"
      editor={editor}
      uri={uri}
      info={info}
      tools={available}
      initialTool={initialTool}
      renderTimeline={(props) => <Timeline {...props} renderHandle={renderTrimHandle} />}
      onSave={save}
      onCancel={discard}
      handleBack={handleBack}
      saveLabel={saveLabel}
      busy={progress !== undefined}
      style={style}
      slots={slots}
    >
      {progress !== undefined && <ExportSheet progress={progress} onCancel={cancelExport} />}
    </EditorShell>
  );
}
