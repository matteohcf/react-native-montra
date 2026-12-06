import type { HybridView, HybridViewMethods, HybridViewProps } from 'react-native-nitro-modules';

// Native props are already laid out by previewLayout() in TS: native code only applies clip + transform.
export interface MediaPreviewProps extends HybridViewProps {
  uri: string;
  // Playback loops inside [startMs, endMs].
  startMs: number;
  endMs: number;
  muted: boolean;
  paused: boolean;
  // Playback rate, pitch kept. Times stay in source time.
  speed: number;
  // The output frame in view points; content outside it is clipped.
  clipX: number;
  clipY: number;
  clipWidth: number;
  clipHeight: number;
  // Affine [a, b, c, d, tx, ty] from the upright source's unit square to clip-local points.
  transform: number[];
  // Row-major 4x5 color matrix (see adjustMatrix); empty means none.
  colorMatrix: number[];
  onReady?: (durationMs: number) => void;
  // About 4 Hz while playing, and after every seek.
  onTimeUpdate?: (timeMs: number) => void;
  // "montra/<CODE>: message".
  onError?: (message: string) => void;
}

export interface MediaPreviewMethods extends HybridViewMethods {
  // exact: frame-accurate (slower); otherwise the nearest keyframe is fine.
  seek(timeMs: number, exact: boolean): Promise<void>;
}

export type MediaPreview = HybridView<MediaPreviewProps, MediaPreviewMethods>;
