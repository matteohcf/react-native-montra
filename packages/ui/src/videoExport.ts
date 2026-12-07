import {
  createImageProject,
  engine,
  exportProject,
  MontraError,
  frameAt,
  processImage,
  type EditProject,
  type ExportResult,
  type MediaInfo,
  type OutputOptions,
  type Thumbnail,
} from '@react-native-montra/core';
import { coverWithinTrim } from './editor';

export type VideoEditorResult = ExportResult & { cover?: Thumbnail };

// Exports the project and, when it has a cover, takes it from the export so it is framed like the video.
export function startVideoExport(
  project: EditProject,
  info: MediaInfo,
  exportOptions: Partial<OutputOptions> | undefined,
  onProgress: (p: number) => void,
): { promise: Promise<VideoEditorResult>; cancel(): void } {
  const job = exportProject({ ...project, output: { ...project.output, ...exportOptions } }, { onProgress });
  let cancelled = false;
  // Files made after the export finished are ours to delete if the user leaves or the cover fails.
  const discard = (...uris: string[]) => Promise.all(uris.map((u) => engine.removeFile(u).catch(() => {})));
  const cancelledError = () => new MontraError('CANCELLED', 'export cancelled');
  const promise = job.promise.then(async (result) => {
    // Native can finish just as the user cancels: nobody will take this file.
    if (cancelled) {
      await discard(result.uri);
      throw cancelledError();
    }
    if (!project.cover) return result;
    const trim = project.clips[0].trim;
    let cover: Thumbnail;
    try {
      cover = await frameAt(
        result.uri,
        Math.min(
          // The cover is picked in source time; the exported file runs at the clip's speed.
          (coverWithinTrim(project.cover.timeMs, trim, info.durationMs) - (trim?.startMs ?? 0)) /
            (project.clips[0].speed ?? 1),
          Math.max(0, result.durationMs - 50),
        ),
        { maxSize: Math.max(result.width, result.height) },
      );
    } catch (e) {
      await discard(result.uri);
      throw cancelled ? cancelledError() : e;
    }
    if (cancelled) {
      await discard(result.uri, cover.uri);
      throw cancelledError();
    }
    // The thumbnail cache is evicted by age and size; exports stay until the app removes them.
    let saved: string;
    try {
      const image = createImageProject({ uri: cover.uri });
      saved = (await processImage({ ...image, output: { format: 'jpeg', quality: 0.92 } })).uri;
    } catch (e) {
      await discard(result.uri, cover.uri);
      throw cancelled ? cancelledError() : e;
    }
    await discard(cover.uri);
    if (cancelled) {
      await discard(result.uri, saved);
      throw cancelledError();
    }
    return { ...result, cover: { ...cover, uri: saved } };
  });
  return {
    promise,
    cancel: () => {
      cancelled = true;
      job.cancel();
    },
  };
}
