import { describe, it } from 'react-native-harness';
import ReactNativeBlobUtil from 'react-native-blob-util';
import { engine, exportProject, presets, thumbnails } from '@react-native-montra/core';
import { ensureFixture } from './support/fixtures';
import { crop, nearlyFull, trim, videoProject } from './support/projects';

// One benchmark per test: `yarn bench:ios|android` prints each duration.
// Fixtures are downloaded by the regular suite first, so the timings exclude downloads.
describe('benchmark', () => {
  it('passthrough trim 10 s 1080p', async () => {
    await exportProject(await videoProject('h264_1080p30_10s.mp4', trim(500, 10_000))).promise;
  });

  it('transcode 10 s 1080p h264', async () => {
    await exportProject(await videoProject('h264_1080p30_10s.mp4', nearlyFull)).promise;
  });

  it('transcode 10 s 1080p social', async () => {
    const project = await videoProject(
      'h264_1080p30_10s.mp4',
      crop({ x: 0.05, y: 0.05, width: 0.9, height: 0.9 }),
      (p) => Object.assign(p.output, presets.social),
    );
    await exportProject(project).promise;
  });

  it('10 thumbnails of 10 min, cold', async () => {
    const uri = await ensureFixture('h264_360p_10min.mp4');
    const cache = `${engine.cacheDirectory}/thumbs`;
    if (await ReactNativeBlobUtil.fs.isDir(cache)) await ReactNativeBlobUtil.fs.unlink(cache);
    await thumbnails(uri, { count: 10, maxSize: 200 });
  });
});
