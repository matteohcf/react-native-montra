import { engine } from './engine';
import { capabilities } from './capabilities';
import { fromNative, MontraError } from './errors';
import { adjustMatrix, isNeutralAdjust } from './model/adjust';
import { computeRenderPlan } from './model/geometry';
import {
  AUDIO_BITRATE,
  fitBudget,
  FILE_MARGIN,
  MIN_FIT_BITRATE,
  MIN_FIT_DIMENSION,
  outputDurationMs,
  resolveOutputSettings,
  frameRateCap,
} from './model/output';
import { isPassthroughEligible } from './model/passthrough';
import type { EditProject } from './model/types';
import { validateProject } from './model/validate';
import { probe } from './probe';
import type { MediaInfo } from './specs/Engine.nitro';
import type {
  ExportResult,
  ExportSession,
  PassthroughRequest,
  TranscodeRequest,
} from './specs/ExportSession.nitro';

export type ExportOptions = { onProgress?: (progress: number) => void };
export type ExportJob = { promise: Promise<ExportResult>; cancel(): void };

export function exportProject(project: EditProject, options: ExportOptions = {}): ExportJob {
  let cancelled = false;
  let cancelNative: (() => void) | undefined;

  const run = async (): Promise<ExportResult> => {
    validateProject(project);
    if (project.kind !== 'video')
      throw new MontraError('INVALID_PROJECT', 'use processImage for image projects');
    const clip = project.clips[0];
    const info = clip.source.info ?? (await probe(clip.source.uri));
    if (info.kind !== 'video') throw new MontraError('INVALID_PROJECT', 'the source is not a video');
    // Trim bounds against the duration can only be checked once the duration is known.
    if (!clip.source.info)
      validateProject({ ...project, clips: [{ ...clip, source: { ...clip.source, info } }] });
    const max = project.output.maxFileSize;
    // A size limit may need a second pass: the first one reports up to 0.9, the retry the rest.
    const start = (p: EditProject, from = 0, share = max === undefined ? 1 : 0.9) => {
      if (cancelled) throw new MontraError('CANCELLED', 'export cancelled');
      const session = createSession(p, info);
      const report = options.onProgress;
      if (report) session.setProgressListener((v) => report(from + v * share));
      cancelNative = () => session.cancel();
      return session.start();
    };

    if (!isPassthroughEligible(project, info)) {
      const fit = fitBudget(project, info, computeRenderPlan(project, info));
      project = { ...project, output: { ...project.output, ...fit } };
    }
    const first = await start(project);
    if (max === undefined) return first;
    if (first.fileSize <= max) {
      options.onProgress?.(1);
      return first;
    }
    const tooLarge = async (uri: string) => {
      // A failed delete must not hide why the export failed.
      await engine.removeFile(uri).catch(() => {});
      return new MontraError('FILE_TOO_LARGE', `cannot fit the video in ${max} bytes`);
    };
    const audio = project.audio.muted ? 0 : AUDIO_BITRATE;
    const seconds = outputDurationMs(project, info) / 1000;
    const done = (r: ExportResult) => {
      options.onProgress?.(1);
      return r;
    };
    // Each retry takes half of the progress left, so progress never goes back.
    let last = first;
    let current = project;
    for (let attempt = 0; attempt < 3; attempt++) {
      const used = last.passthrough
        ? (info.fileSize * 8000) / info.durationMs - audio
        : bitrateOf(current, info);
      const actual = (last.fileSize * 8) / seconds - audio;
      const share = 0.1 / 2 ** attempt;
      if (!last.passthrough && actual > used * 1.25) {
        // Far above the request: the encoder has a bitrate floor, so only a smaller frame gets smaller.
        // Software encoders shrink less than the frame area, hence a few tries.
        const plan = computeRenderPlan(current, info);
        const maxDimension = Math.floor(Math.max(plan.width, plan.height) * Math.sqrt(used / actual) * 0.95);
        if (maxDimension < MIN_FIT_DIMENSION) break;
        await engine.removeFile(last.uri).catch(() => {});
        current = { ...current, output: { ...current.output, maxDimension } };
        last = await start(current, 1 - share, share / 2);
        if (last.fileSize <= max) return done(last);
        continue;
      }
      // Near the request: one last pass with the whole file (audio included) scaled to the margin.
      const videoBitrate = Math.floor(((used + audio) * FILE_MARGIN * max) / last.fileSize - audio);
      if (videoBitrate < MIN_FIT_BITRATE) break;
      await engine.removeFile(last.uri).catch(() => {});
      last = await start({ ...current, output: { ...current.output, videoBitrate } }, 1 - share, share / 2);
      if (last.fileSize <= max) return done(last);
      break;
    }
    throw await tooLarge(last.uri);
  };

  const promise = run().catch((e: unknown) => {
    throw fromNative(e);
  });
  return {
    promise,
    cancel() {
      cancelled = true;
      cancelNative?.();
    },
  };
}

function bitrateOf(project: EditProject, info: MediaInfo): number {
  return resolveOutputSettings(project, info, computeRenderPlan(project, info)).videoBitrate;
}

function createSession(project: EditProject, info: MediaInfo): ExportSession {
  const clip = project.clips[0];
  const range: PassthroughRequest = {
    uri: clip.source.uri,
    startMs: clip.trim?.startMs ?? 0,
    endMs: clip.trim?.endMs ?? info.durationMs,
    muted: project.audio.muted,
  };
  if (isPassthroughEligible(project, info)) return engine.createPassthroughSession(range);
  return engine.createTranscodeSession(transcodeRequest(project, info, range));
}

export function transcodeRequest(
  project: EditProject,
  info: MediaInfo,
  range: PassthroughRequest,
): TranscodeRequest {
  const plan = computeRenderPlan(project, info);
  const output = resolveOutputSettings(project, info, plan);
  return {
    ...range,
    cropX: plan.crop.x,
    cropY: plan.crop.y,
    cropWidth: plan.crop.width,
    cropHeight: plan.crop.height,
    rotation: plan.rotation,
    straighten: plan.straighten,
    flipH: plan.flipH,
    flipV: plan.flipV,
    width: plan.width,
    height: plan.height,
    videoBitrate: output.videoBitrate,
    codec: output.codec,
    // HDR survives only into HEVC on an encoder that can do Main10 HLG; everything else is tone-mapped.
    // Adjustments are defined on SDR values, so an adjusted clip is tone-mapped.
    keepHDR:
      output.hdr === 'keep' &&
      output.codec === 'hevc' &&
      info.isHDR &&
      capabilities().hdrEncoding &&
      isNeutralAdjust(project.clips[0].adjust),
    colorMatrix: adjustMatrix(project.clips[0].adjust),
    speed: project.clips[0].speed ?? 1,
    maxFrameRate: frameRateCap(project, info),
  };
}
