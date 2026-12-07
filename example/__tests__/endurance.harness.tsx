import { View } from 'react-native';
import { describe, expect, it } from 'react-native-harness';
import { render } from './support/render';
import {
  exportProject,
  frameAt,
  MediaPreview,
  probe,
  thumbnails,
  type EditProject,
} from '@react-native-montra/core';
import { ensureFixture } from './support/fixtures';
import { videoProject } from './support/projects';
import { waitFor } from './support/wait';

// Phones have a handful of hardware decoders; anything that keeps one open after use makes later work fail.
const VIDEO = 'h264_1080p30_10s.mp4';
const CYCLES = 30;

async function previewReady(project: EditProject) {
  let ready = false;
  let error: Error | undefined;
  await render(
    <View style={{ width: 160, height: 160 }}>
      <MediaPreview
        style={{ width: 160, height: 160 }}
        project={project}
        paused
        onReady={() => void (ready = true)}
        onError={(e) => void (error = e)}
      />
    </View>,
  );
  await waitFor(() => (ready || error ? true : undefined), 15_000);
  // Unmounting the preview must release its player.
  await render(<View />);
  if (error) throw error;
}

describe('endurance', () => {
  it(`endurance: ${CYCLES} previews, thumbnail runs and frame grabs leave decoders for an export`, async () => {
    const uri = await ensureFixture(VIDEO);
    const project = await videoProject(VIDEO);
    for (let i = 0; i < CYCLES; i++) {
      await previewReady(project);
      // A new size each time: no cache hit, a fresh decoder every run.
      await thumbnails(uri, { count: 3, maxSize: 64 + i });
      await frameAt(uri, 300 * i, { maxSize: 64 + i });
    }
    // Exports cancelled mid-way must release their encoder and decoder too.
    const resized = await videoProject(VIDEO, (p) => (p.output.maxDimension = 720));
    for (let i = 0; i < 8; i++) {
      let progressed = false;
      const job = exportProject(resized, { onProgress: (v) => void (progressed ||= v > 0.05) });
      await waitFor(() => (progressed ? true : undefined), 30_000);
      job.cancel();
      await expect(job.promise).rejects.toMatchObject({ code: 'CANCELLED' });
    }
    const rotated = await videoProject(VIDEO, (p) => (p.clips[0].transform.rotation = 270));
    const result = await exportProject(rotated).promise;
    const info = await probe(result.uri);
    expect([info.uprightWidth, info.uprightHeight]).toEqual([1080, 1920]);
    await previewReady(project);
  });
});
