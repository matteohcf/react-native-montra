import { capabilities } from './capabilities';
import { engine } from './engine';
import { fromNative, MontraError } from './errors';
import { adjustMatrix } from './model/adjust';
import { computeRenderPlan } from './model/geometry';
import { nextImageAttempt, resolveImageOutput, type ImageAttempt } from './model/image';
import type { EditProject } from './model/types';
import { validateProject } from './model/validate';
import { probe } from './probe';
import type { ImageResult } from './specs/Engine.nitro';

const MAX_ATTEMPTS = 8;

// A real encode is never empty; 0 means the size could not be read, and a size limit would then pass blindly.
async function checked(result: ImageResult): Promise<ImageResult> {
  if (result.fileSize > 0) return result;
  await engine.removeFile(result.uri).catch(() => {});
  throw new MontraError('ENCODER_FAILED', 'the encoded image is empty');
}

export async function processImage(project: EditProject): Promise<ImageResult> {
  try {
    validateProject(project);
    if (project.kind !== 'image')
      throw new MontraError('INVALID_PROJECT', 'processImage needs an image project');
    const clip = project.clips[0];
    const info = clip.source.info ?? (await probe(clip.source.uri));
    if (info.kind !== 'image') throw new MontraError('INVALID_PROJECT', 'the source is not an image');
    const { format, quality } = resolveImageOutput(project, info.mimeType, capabilities().imageFormats);
    if (!capabilities().imageFormats.includes(format)) {
      throw new MontraError('UNSUPPORTED_OUTPUT_FORMAT', `this device cannot encode ${format}`);
    }
    const plan = computeRenderPlan(project, info);
    const encode = ({ quality, scale }: ImageAttempt) =>
      engine.processImage({
        uri: clip.source.uri,
        cropX: plan.crop.x,
        cropY: plan.crop.y,
        cropWidth: plan.crop.width,
        cropHeight: plan.crop.height,
        rotation: plan.rotation,
        flipH: plan.flipH,
        flipV: plan.flipV,
        straighten: plan.straighten,
        colorMatrix: adjustMatrix(clip.adjust),
        width: Math.max(1, Math.round(plan.width * scale)),
        height: Math.max(1, Math.round(plan.height * scale)),
        format,
        quality,
      });

    const max = project.output.maxFileSize;
    const can = { lossy: format !== 'png', scalable: !project.output.size };
    let attempt: ImageAttempt = { quality, scale: 1 };
    let result = await checked(await encode(attempt));
    for (let tries = 1; max !== undefined && result.fileSize > max; tries++) {
      const next = tries < MAX_ATTEMPTS ? nextImageAttempt(attempt, result.fileSize, max, can) : undefined;
      await engine.removeFile(result.uri);
      if (!next) throw new MontraError('FILE_TOO_LARGE', `cannot fit the image in ${max} bytes`);
      attempt = next;
      result = await checked(await encode(attempt));
    }
    return result;
  } catch (e) {
    throw fromNative(e);
  }
}
