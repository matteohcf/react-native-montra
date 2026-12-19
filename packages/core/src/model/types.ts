import type { ImageFormat, MediaInfo } from '../specs/Engine.nitro';

export type { ImageFormat };

// Rectangle in upright source space, every value in 0..1.
export type NormalizedRect = { x: number; y: number; width: number; height: number };

export type Rotation = 0 | 90 | 180 | 270;

export type Transform = {
  crop?: NormalizedRect;
  // Clockwise, applied after crop.
  rotation: Rotation;
  flipH: boolean;
  flipV: boolean;
  // Images only. Degrees, -45..45, clockwise: levels a tilted horizon. Applied first, about the image center;
  // the crop is taken from the rotated image and must stay inside its content.
  straighten?: number;
};

// Light and color, each -1..1; 0 or absent is neutral.
export type Adjust = { brightness?: number; contrast?: number; saturation?: number; warmth?: number };

export type MediaSource = { uri: string; info?: MediaInfo };

export type Clip = {
  source: MediaSource;
  trim?: { startMs: number; endMs: number };
  transform: Transform;
  adjust?: Adjust;
  // Video playback rate, 0.25..4; absent is 1. Trim and cover times stay in source time.
  speed?: number;
};

export type OutputOptions = {
  // Longest output side. Unset, a re-encoded video stops at 3840; set it higher for 8K.
  maxDimension?: number;
  videoBitrate?: number;
  codec?: 'h264' | 'hevc';
  hdr?: 'tonemap' | 'keep';
  // Videos only, 1..240. Faster sources drop frames down to this rate. Unset, clips that play faster than
  // 60 fps (a 120 fps source, or 30 fps at 4x) are capped at 60.
  maxFrameRate?: number;
  // Images only.
  // 'auto' keeps png / gif / webp sources (and their transparency) as png or webp, else jpeg.
  format?: ImageFormat | 'auto';
  // Images only, 0..1.
  quality?: number;
  // Images only. Exact output pixels, scaled up if needed; the crop is centered on this ratio. Wins over maxDimension.
  size?: { width: number; height: number };
  // Bytes. Images: lowers the quality, then the size (unless `size` is set). Videos: caps the bitrate.
  maxFileSize?: number;
};

export type EditProject = {
  version: 1;
  kind: 'video' | 'image';
  // Exactly one clip until multi-clip timelines exist.
  clips: [Clip];
  // Always empty until overlays exist; present so adding them is not a breaking change.
  layers: [];
  audio: { muted: boolean };
  cover?: { timeMs: number };
  output: OutputOptions;
};
