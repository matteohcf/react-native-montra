import type { HybridObject } from 'react-native-nitro-modules';
import type { ExportSession, PassthroughRequest, TranscodeRequest, VideoCodec } from './ExportSession.nitro';

export type MediaKind = 'video' | 'image';

export interface MediaInfo {
  uri: string;
  kind: MediaKind;
  durationMs: number;
  // Encoded frame size; uprightWidth/uprightHeight are what the user sees after `rotation`.
  width: number;
  height: number;
  uprightWidth: number;
  uprightHeight: number;
  // Clockwise display rotation: 0, 90, 180 or 270.
  rotation: number;
  fps: number;
  videoCodec: string;
  hasAudio: boolean;
  isHDR: boolean;
  fileSize: number;
  mimeType: string;
}

export interface Thumbnail {
  requestedTimeMs: number;
  actualTimeMs: number;
  // file:// URI of an upright JPEG inside cacheDirectory.
  uri: string;
  width: number;
  height: number;
  cached: boolean;
}

export type ImageFormat = 'jpeg' | 'png' | 'heic' | 'webp';

// A RenderPlan for a still image plus its encoding, flattened for Nitro. Computed in TS.
export interface ImageRequest {
  uri: string;
  // Integer crop in upright source pixels (EXIF orientation applied).
  cropX: number;
  cropY: number;
  cropWidth: number;
  cropHeight: number;
  // Clockwise, applied after the crop; flips apply last, in output space.
  rotation: number;
  flipH: boolean;
  flipV: boolean;
  // Degrees clockwise about the upright image's center, applied before the crop.
  straighten: number;
  // Row-major 4x5 color matrix, offsets in 0..1; empty means none.
  colorMatrix: number[];
  width: number;
  height: number;
  format: ImageFormat;
  // 0..1; ignored by lossless formats.
  quality: number;
}

export interface ImageResult {
  // file:// URI inside <cacheDirectory>/exports. The app owns it from here: move it or delete it.
  uri: string;
  width: number;
  height: number;
  fileSize: number;
  format: ImageFormat;
}

export interface Capabilities {
  // Codecs this device can encode.
  videoCodecs: VideoCodec[];
  // True when HEVC Main10 with HLG can be encoded, so `hdr: 'keep'` really keeps HDR.
  hdrEncoding: boolean;
  // Image formats this device can encode.
  imageFormats: ImageFormat[];
}

// 'all' is thumbs + exports. tmp is never cleared by hand: running exports write there.
export type CacheScope = 'thumbs' | 'exports' | 'all';

// Bytes per directory under cacheDirectory.
export interface CacheSize {
  thumbs: number;
  exports: number;
  tmp: number;
  total: number;
}

export interface CacheConfig {
  // Thumbnail cache budget; least recently used files go first.
  maxBytes: number;
  // Thumbnails not used for this long are deleted.
  maxAgeMs: number;
  // Exports older than this are deleted; 0 keeps them until the app deletes them.
  exportsMaxAgeMs: number;
}

export interface Engine extends HybridObject<{ ios: 'swift'; android: 'kotlin' }> {
  readonly version: string;
  // <app cache>/montra: the only place the library writes files.
  readonly cacheDirectory: string;
  // Supports file://, content:// (Android) and ph:// (iOS). Rejects with "montra/<CODE>: message".
  probe(uri: string, allowNetwork: boolean): Promise<MediaInfo>;
  // Fast seek (within about one frame), cached on disk. onThumbnail fires as each one is ready.
  thumbnails(
    uri: string,
    timesMs: number[],
    maxSize: number,
    onThumbnail: (thumbnail: Thumbnail) => void,
  ): Promise<Thumbnail[]>;
  // Exact frame, for covers.
  frameAt(uri: string, timeMs: number, maxSize: number): Promise<Thumbnail>;
  // Trim and optional audio removal without re-encoding. Input is validated in TS.
  createPassthroughSession(request: PassthroughRequest): ExportSession;
  // Re-encodes with crop/rotate/flip/resize/bitrate/codec. Input is computed and validated in TS.
  createTranscodeSession(request: TranscodeRequest): ExportSession;
  // Crop/rotate/flip/resize/encode a still image; output is upright and carries no metadata.
  processImage(request: ImageRequest): Promise<ImageResult>;
  capabilities(): Capabilities;
  cacheSize(): Promise<CacheSize>;
  clearCache(scope: CacheScope): Promise<void>;
  // Deletes a file inside cacheDirectory; a missing file is fine, anything outside is INVALID_ARGUMENT.
  removeFile(uri: string): Promise<void>;
  // Stores the limits and applies them right away.
  configureCache(config: CacheConfig): Promise<void>;
}
