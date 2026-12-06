import type { MediaInfo } from '../specs/Engine.nitro';
import { isNeutralAdjust } from './adjust';
import { trimmedDurationMs } from './output';
import type { EditProject, NormalizedRect } from './types';

// Passthrough copies compressed samples (trim + optional audio drop) without re-encoding:
// fast and lossless, so it is used whenever the output would look the same as a transcode.
export function isPassthroughEligible(project: EditProject, info: MediaInfo): boolean {
  const { transform, adjust, speed = 1 } = project.clips[0];
  if (!isNeutralAdjust(adjust) || speed !== 1) return false;
  const { output } = project;
  if (
    !isFullFrame(transform.crop) ||
    transform.rotation !== 0 ||
    transform.straighten ||
    transform.flipH ||
    transform.flipV
  )
    return false;
  if (output.codec !== undefined && output.codec !== info.videoCodec) return false;
  if (output.maxDimension !== undefined && output.maxDimension < Math.max(info.width, info.height))
    return false;
  if (output.maxFrameRate !== undefined && output.maxFrameRate < info.fps) return false;
  if (output.videoBitrate !== undefined && output.videoBitrate < (info.fileSize * 8000) / info.durationMs)
    return false;
  if (info.isHDR && output.hdr !== 'keep') return false;
  if (
    output.maxFileSize !== undefined &&
    (info.fileSize * trimmedDurationMs(project, info)) / info.durationMs > output.maxFileSize
  )
    return false;
  return true;
}

function isFullFrame(crop: NormalizedRect | undefined): boolean {
  if (!crop) return true;
  const e = 1e-9;
  return crop.x <= e && crop.y <= e && crop.width >= 1 - e && crop.height >= 1 - e;
}
