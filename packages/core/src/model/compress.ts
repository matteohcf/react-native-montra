import type { MediaInfo } from '../specs/Engine.nitro';
import type { ExportResult } from '../specs/ExportSession.nitro';
import type { OutputOptions } from './types';

export type CompressOptions = {
  maxDimension?: number;
  videoBitrate?: number;
  codec?: OutputOptions['codec'];
  // A source up to videoBitrate × slack is left alone: re-encoding it would cost time and quality for few bytes.
  slack?: number;
  onProgress?: (progress: number) => void;
};

// `compressed: false` means `uri` is the untouched source: the app does not own it, so must not delete it.
export type CompressResult = ExportResult & { compressed: boolean };

export const COMPRESS_DEFAULTS = {
  maxDimension: 1920,
  videoBitrate: 4_500_000,
  slack: 1.2,
  codec: 'h264' as const,
};

export function needsCompression(
  info: MediaInfo,
  options: Pick<CompressOptions, 'maxDimension' | 'videoBitrate' | 'codec' | 'slack'> = {},
): boolean {
  const { maxDimension, videoBitrate, slack, codec } = { ...COMPRESS_DEFAULTS, ...options };
  // An unknown size (iOS ph:// assets, some Android providers report 0) or a non-file source cannot be
  // vouched for as small, and only a file:// result is something the app can upload as-is.
  if (!(info.fileSize > 0) || !(info.durationMs > 0) || !/^(file:\/\/|\/)/.test(info.uri)) return true;
  const bitrate = (info.fileSize * 8000) / info.durationMs;
  return (
    Math.max(info.width, info.height) > maxDimension ||
    bitrate > videoBitrate * slack ||
    info.isHDR ||
    codec !== info.videoCodec
  );
}
