import type { EditProject, ImageFormat } from './types';

const ALL: ImageFormat[] = ['jpeg', 'png', 'heic', 'webp'];

// `auto` keeps formats that can carry transparency (png, gif, webp) lossless-capable; everything else becomes jpeg.
function autoFormat(mimeType: string, supported: ImageFormat[]): ImageFormat {
  if (mimeType === 'image/webp' && supported.includes('webp')) return 'webp';
  if (['image/png', 'image/gif', 'image/webp'].includes(mimeType)) return 'png';
  return 'jpeg';
}

export function resolveImageOutput(
  project: EditProject,
  mimeType = '',
  supported: ImageFormat[] = ALL,
): { format: ImageFormat; quality: number } {
  const requested = project.output.format ?? 'jpeg';
  const format = requested === 'auto' ? autoFormat(mimeType, supported) : requested;
  return { format, quality: project.output.quality ?? 0.85 };
}

export type ImageAttempt = { quality: number; scale: number };

// The next encode after one came out too big, or undefined when nothing is left to lower.
export function nextImageAttempt(
  attempt: ImageAttempt,
  fileSize: number,
  maxFileSize: number,
  can: { lossy: boolean; scalable: boolean },
): ImageAttempt | undefined {
  // Far over the limit, quality alone cannot get there: each skipped step saves a full decode.
  const farOver = fileSize > maxFileSize * 4;
  if (can.lossy && attempt.quality > 0.5 && (!farOver || !can.scalable))
    return { ...attempt, quality: Math.max(0.5, attempt.quality - 0.15) };
  if (!can.scalable) return undefined;
  // Bytes grow roughly with the pixel count.
  return { ...attempt, scale: attempt.scale * Math.min(0.9, Math.sqrt(maxFileSize / fileSize) * 0.95) };
}
