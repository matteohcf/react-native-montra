import { exportProject, type ExportJob } from './export';
import { createVideoProject } from './model/create';
import { fromNative, MontraError } from './errors';
import { probe } from './probe';
import {
  COMPRESS_DEFAULTS,
  needsCompression,
  type CompressOptions,
  type CompressResult,
} from './model/compress';

// Makes a video upload-sized in one call; a source that already is comes back as-is, without an export.
export function compressVideo(
  uri: string,
  options: CompressOptions = {},
): {
  promise: Promise<CompressResult>;
  cancel(): void;
} {
  let job: ExportJob | undefined;
  let cancelled = false;
  const run = async (): Promise<CompressResult> => {
    const info = await probe(uri);
    if (cancelled) throw new MontraError('CANCELLED', 'compression cancelled');
    if (!needsCompression(info, options)) {
      options.onProgress?.(1);
      return {
        uri,
        durationMs: info.durationMs,
        width: info.uprightWidth,
        height: info.uprightHeight,
        fileSize: info.fileSize,
        // The app does not own this file; `passthrough` would suggest an export it may delete.
        passthrough: false,
        hdr: info.isHDR,
        compressed: false,
      };
    }
    const { maxDimension, videoBitrate } = { ...COMPRESS_DEFAULTS, ...options };
    const project = createVideoProject({ uri, info });
    project.output = { maxDimension, videoBitrate, codec: options.codec ?? COMPRESS_DEFAULTS.codec };
    job = exportProject(project, { onProgress: options.onProgress });
    if (cancelled) job.cancel();
    return { ...(await job.promise), compressed: true };
  };
  return {
    promise: run().catch((e: unknown) => {
      throw fromNative(e);
    }),
    cancel() {
      cancelled = true;
      job?.cancel();
    },
  };
}

export { needsCompression, type CompressOptions, type CompressResult };
