import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import { callback, getHostComponent } from 'react-native-nitro-modules';
import { fromNative, type MontraError } from './errors';
import { adjustMatrix } from './model/adjust';
import { previewLayout, type ResizeMode } from './model/preview';
import type { EditProject } from './model/types';
import MediaPreviewConfig from '../nitrogen/generated/shared/json/MediaPreviewConfig.json';
import { probe } from './probe';
import type { MediaInfo } from './specs/Engine.nitro';
import type { MediaPreviewMethods, MediaPreviewProps as NativeProps } from './specs/MediaPreview.nitro';

const NativeMediaPreview = getHostComponent<NativeProps, MediaPreviewMethods>(
  'MediaPreview',
  () => MediaPreviewConfig,
);

export type MediaPreviewProps = {
  project: EditProject;
  // Skips a probe when the caller already has it.
  info?: MediaInfo;
  resizeMode?: ResizeMode;
  paused?: boolean;
  style?: StyleProp<ViewStyle>;
  onReady?: (durationMs: number) => void;
  onTimeUpdate?: (timeMs: number) => void;
  onError?: (error: MontraError) => void;
};

export type MediaPreviewHandle = {
  seek(timeMs: number, options?: { exact?: boolean }): Promise<void>;
};

// Plays the project's clip inside its trim range with crop/rotate/flip applied, framed exactly like the export.
export const MediaPreview = forwardRef<MediaPreviewHandle, MediaPreviewProps>(function MediaPreview(
  { project, info: givenInfo, resizeMode = 'contain', paused = false, style, onReady, onTimeUpdate, onError },
  ref,
) {
  const clip = project.clips[0];
  const uri = clip.source.uri;
  const [probed, setProbed] = useState<MediaInfo | undefined>();
  const info = givenInfo ?? clip.source.info ?? (probed?.uri === uri ? probed : undefined);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const native = useRef<MediaPreviewMethods | null>(null);

  // Latest handlers without re-sending callback props to native on every render.
  const handlers = useRef({ onReady, onTimeUpdate, onError });
  handlers.current = { onReady, onTimeUpdate, onError };

  useEffect(() => {
    if (info) return;
    let live = true;
    probe(uri).then(
      (result) => live && setProbed(result),
      (e) => live && handlers.current.onError?.(fromNative(e)),
    );
    return () => {
      live = false;
    };
  }, [uri, info]);

  useImperativeHandle(ref, () => ({
    seek: async (timeMs, options) => {
      if (!native.current) return;
      try {
        await native.current.seek(timeMs, options?.exact ?? true);
      } catch (e) {
        throw fromNative(e);
      }
    },
  }));

  const callbacks = useMemo(
    () => ({
      hybridRef: callback((view: MediaPreviewMethods) => {
        native.current = view;
      }),
      onReady: callback((durationMs: number) => handlers.current.onReady?.(durationMs)),
      onTimeUpdate: callback((timeMs: number) => handlers.current.onTimeUpdate?.(timeMs)),
      onError: callback((message: string) => handlers.current.onError?.(fromNative(new Error(message)))),
    }),
    [],
  );

  const colorMatrix = useMemo(() => adjustMatrix(clip.adjust), [clip.adjust]);

  const layout = useMemo(() => {
    if (!info) return undefined;
    const { clip: rect, transform } = previewLayout(project, info, size, resizeMode);
    return { clipX: rect.x, clipY: rect.y, clipWidth: rect.width, clipHeight: rect.height, transform };
  }, [project, info, size, resizeMode]);

  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setSize((s) => (s.width === width && s.height === height ? s : { width, height }));
  };

  // Native starts loading only once the trim range is final, so a source is never loaded (or fails) twice.
  if (!info || !layout) return <View style={style} onLayout={onLayout} />;

  return (
    <NativeMediaPreview
      style={style}
      onLayout={onLayout}
      uri={uri}
      startMs={clip.trim?.startMs ?? 0}
      endMs={clip.trim?.endMs ?? info.durationMs}
      muted={project.audio.muted}
      paused={paused}
      speed={clip.speed ?? 1}
      colorMatrix={colorMatrix}
      {...layout}
      {...callbacks}
    />
  );
});
