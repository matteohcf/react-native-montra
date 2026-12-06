export { engine } from './engine';
export { probe, type ProbeOptions } from './probe';
export { thumbnails, frameAt, type ThumbnailOptions } from './thumbnails';
export { capabilities } from './capabilities';
export { cache } from './cache';
export { MediaPreview, type MediaPreviewProps, type MediaPreviewHandle } from './MediaPreview';
export { processImage } from './image';
export { exportProject, type ExportJob, type ExportOptions } from './export';
export { isPassthroughEligible } from './model/passthrough';
export { adjustMatrix, isNeutralAdjust } from './model/adjust';
export { compressVideo, needsCompression, type CompressOptions, type CompressResult } from './compress';
export { computeRenderPlan, type RenderPlan, type PixelRect } from './model/geometry';
export {
  previewLayout,
  applyAffine,
  type PreviewLayout,
  type ResizeMode,
  type Affine,
} from './model/preview';
export { resolveOutputSettings, presets, type OutputSettings } from './model/output';
export { resolveImageOutput } from './model/image';

export type {
  CacheConfig,
  CacheScope,
  CacheSize,
  Capabilities,
  ImageResult,
  MediaInfo,
  Thumbnail,
} from './specs/Engine.nitro';
export type { ExportResult, VideoCodec } from './specs/ExportSession.nitro';
export { MontraError, fromNative, type MontraErrorCode } from './errors';
export type {
  EditProject,
  Clip,
  Transform,
  Adjust,
  Rotation,
  NormalizedRect,
  MediaSource,
  OutputOptions,
  ImageFormat,
} from './model/types';
export { createVideoProject, createImageProject } from './model/create';
export { validateProject } from './model/validate';
export { migrateProject } from './model/migrate';
