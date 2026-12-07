import {
  createImageProject,
  createVideoProject,
  exportProject,
  fromNative,
  probe,
  processImage,
  thumbnails,
} from '@react-native-montra/core';

// Exercises every native entry point once. Returns the line the smoke scripts look for in the device log.
export async function runSmoke(videoUri: string, imageUri: string): Promise<string> {
  try {
    const info = await probe(videoUri);
    if (info.kind !== 'video') throw new Error(`probe: expected video, got ${info.kind}`);
    const thumbs = await thumbnails(videoUri, { count: 3, maxSize: 160 });
    if (thumbs.length !== 3) throw new Error(`thumbnails: got ${thumbs.length}`);
    const project = createVideoProject({ uri: videoUri, info });
    project.clips[0].trim = { startMs: 500, endMs: 1500 };
    project.output = { maxDimension: 480 };
    const video = await exportProject(project).promise;
    const out = await probe(video.uri);
    if (Math.abs(out.durationMs - 1000) > 150) throw new Error(`export: duration ${out.durationMs} ms`);
    const image = await processImage({ ...createImageProject({ uri: imageUri }), output: { format: 'png' } });
    if (image.width !== 1200 || image.height !== 800)
      throw new Error(`image: ${image.width}x${image.height}`);
    return `MONTRA_SMOKE ok export=${video.width}x${video.height} image=${image.format}`;
  } catch (e) {
    const err = fromNative(e);
    return `MONTRA_SMOKE fail ${err.code} ${err.message}`;
  }
}
