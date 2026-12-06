import type { MediaInfo } from '../specs/Engine.nitro';
import type { RenderPlan } from './geometry';
import { MontraError } from '../errors';
import type { EditProject, OutputOptions } from './types';

export type OutputSettings = { codec: 'h264' | 'hevc'; videoBitrate: number; hdr: 'tonemap' | 'keep' };

const MIN_BITRATE = 500_000;
// Matches the native encoders.
export const AUDIO_BITRATE = 128_000;
export const MIN_FIT_BITRATE = 100_000;
// Leaves room for the container, keyframes and encoder overshoot.
export const FILE_MARGIN = 0.9;

export const presets: { social: OutputOptions } = {
  // A sensible default for social apps.
  social: { maxDimension: 1920, videoBitrate: 4_500_000, codec: 'h264' },
};

export function resolveOutputSettings(
  project: EditProject,
  info: MediaInfo,
  plan: RenderPlan,
): OutputSettings {
  const { output } = project;
  const sourceBitrate = (info.fileSize * 8000) / info.durationMs;
  const areaRatio = (plan.width * plan.height) / (info.uprightWidth * info.uprightHeight);
  // Re-encoding above what the source carries only adds bytes, never quality.
  const natural = Math.max(MIN_BITRATE, Math.round(sourceBitrate * Math.min(1, areaRatio)));
  let videoBitrate = output.videoBitrate === undefined ? natural : Math.min(output.videoBitrate, natural);
  if (output.maxFileSize !== undefined) {
    const fit = fileSizeBitrate(project, info, output.maxFileSize);
    if (fit < MIN_FIT_BITRATE)
      throw new MontraError('FILE_TOO_LARGE', `cannot fit the video in ${output.maxFileSize} bytes`);
    videoBitrate = Math.min(videoBitrate, fit);
  }
  return { codec: output.codec ?? 'h264', videoBitrate, hdr: output.hdr ?? 'tonemap' };
}

// Below this, H.264 turns to blocks; a smaller frame at the same bitrate looks better.
export const MIN_BITS_PER_PIXEL = 0.02;
export const MIN_FIT_DIMENSION = 240;

// Output options that give the size-limited bitrate enough bits per pixel: first 30 fps for faster sources,
// then a smaller frame. Empty when the bitrate already has them.
export function fitBudget(
  project: EditProject,
  info: MediaInfo,
  plan: RenderPlan,
): { maxFrameRate?: number; maxDimension?: number } {
  const max = project.output.maxFileSize;
  if (max === undefined) return {};
  const { videoBitrate } = resolveOutputSettings(project, info, plan);
  // A lower source bitrate scales with the frame: shrinking it would not add bits per pixel.
  if (videoBitrate < fileSizeBitrate(project, info, max)) return {};
  const sourceFps = (info.fps > 0 ? info.fps : 30) * (project.clips[0].speed ?? 1);
  const fps = Math.min(sourceFps, project.output.maxFrameRate ?? Infinity);
  const bppAt = (rate: number) => videoBitrate / (plan.width * plan.height * rate);
  if (bppAt(fps) >= MIN_BITS_PER_PIXEL) return {};
  const fit: { maxFrameRate?: number; maxDimension?: number } = {};
  if (fps > 30) fit.maxFrameRate = 30;
  const bpp = bppAt(Math.min(fps, 30));
  if (bpp < MIN_BITS_PER_PIXEL) {
    const longest = Math.max(plan.width, plan.height);
    fit.maxDimension = Math.max(MIN_FIT_DIMENSION, Math.floor(longest * Math.sqrt(bpp / MIN_BITS_PER_PIXEL)));
  }
  return fit;
}

export function trimmedDurationMs(project: EditProject, info: MediaInfo): number {
  const trim = project.clips[0].trim;
  return (trim?.endMs ?? info.durationMs) - (trim?.startMs ?? 0);
}

// What the exported file lasts: the trimmed span played at the clip's speed.
export function outputDurationMs(project: EditProject, info: MediaInfo): number {
  return trimmedDurationMs(project, info) / (project.clips[0].speed ?? 1);
}

function fileSizeBitrate(project: EditProject, info: MediaInfo, maxFileSize: number): number {
  const seconds = outputDurationMs(project, info) / 1000;
  const audio = project.audio.muted ? 0 : AUDIO_BITRATE;
  return Math.floor((maxFileSize * 8 * FILE_MARGIN) / seconds - audio);
}
