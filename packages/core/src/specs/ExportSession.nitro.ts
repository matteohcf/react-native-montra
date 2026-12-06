import type { HybridObject } from 'react-native-nitro-modules';

export interface PassthroughRequest {
  uri: string;
  startMs: number;
  endMs: number;
  muted: boolean;
}

export type VideoCodec = 'h264' | 'hevc';

// A RenderPlan plus resolved output settings, flattened for Nitro. Computed in TS (model/geometry.ts,
// model/output.ts); native renders exactly this and never recomputes geometry.
export interface TranscodeRequest {
  uri: string;
  startMs: number;
  endMs: number;
  muted: boolean;
  // Integer crop in upright source pixels.
  cropX: number;
  cropY: number;
  cropWidth: number;
  cropHeight: number;
  // Clockwise, applied after the crop; flips apply last, in output space.
  rotation: number;
  // Degrees clockwise about the upright center, before the crop.
  straighten: number;
  flipH: boolean;
  flipV: boolean;
  // Even output size.
  width: number;
  height: number;
  videoBitrate: number;
  codec: VideoCodec;
  keepHDR: boolean;
  // Row-major 4x5 color matrix, offsets in 0..1; empty means none.
  colorMatrix: number[];
  // Playback rate: the output lasts (endMs - startMs) / speed, audio pitch kept.
  speed: number;
  // Output frames per second at most; 0 keeps the source rate.
  maxFrameRate: number;
}

export interface ExportResult {
  // file:// URI inside <cacheDirectory>/exports. The app owns it from here: move it or delete it.
  uri: string;
  durationMs: number;
  width: number;
  height: number;
  fileSize: number;
  passthrough: boolean;
  hdr: boolean;
}

// One export. Sessions run one at a time through a global native queue.
export interface ExportSession extends HybridObject<{ ios: 'swift'; android: 'kotlin' }> {
  // 0..1, non-decreasing, 1 only on success.
  readonly progress: number;
  setProgressListener(listener: (progress: number) => void): void;
  // Call once. Rejects with "montra/CANCELLED: ..." after cancel().
  start(): Promise<ExportResult>;
  cancel(): void;
}
