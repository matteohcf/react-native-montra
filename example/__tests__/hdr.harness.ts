import { describe, expect, it } from 'react-native-harness';
import { Platform } from 'react-native';
import {
  cache,
  capabilities,
  exportProject,
  MontraError,
  probe,
  thumbnails,
  type OutputOptions,
} from '@react-native-montra/core';
import { ensureFixture } from './support/fixtures';
import { nearlyFull, trim, videoProject } from './support/projects';

const HLG = 'hevc_hlg10_5s.mov';

// The Android emulator cannot decode or tone-map 10-bit HLG at all; there the export has to fail
// cleanly instead. Real devices are covered by the benchmarks.
const exportHLG = async (output: Partial<OutputOptions> = {}) => {
  const project = await videoProject(HLG, trim(0, 2000), nearlyFull, (p) => Object.assign(p.output, output));
  try {
    const result = await exportProject(project).promise;
    return { result, info: await probe(result.uri) };
  } catch (e) {
    if (Platform.OS === 'android' && e instanceof MontraError && e.code === 'UNSUPPORTED_FORMAT')
      return undefined;
    throw e;
  }
};

describe('hdr', () => {
  it('capabilities: h264 always', () => {
    expect(capabilities().videoCodecs).toContain('h264');
  });

  it('hdr: default tonemaps', async () => {
    const exported = await exportHLG();
    if (!exported) return;
    const { result, info } = exported;
    expect(info.isHDR).toBe(false);
    expect(result.hdr).toBe(false);
  });

  it('hdr: keep never fails', async () => {
    const exported = await exportHLG({ hdr: 'keep', codec: 'hevc' });
    if (!exported) return;
    const { result, info } = exported;
    expect(result.hdr).toBe(info.isHDR);
    if (capabilities().hdrEncoding) expect(result.hdr).toBe(true);
  });

  it('hdr: keep with h264 tonemaps', async () => {
    const exported = await exportHLG({ hdr: 'keep', codec: 'h264' });
    if (exported) expect(exported.result.hdr).toBe(false);
  });

  it('hdr: pq thumbnails', async () => {
    await cache.clear('thumbs');
    try {
      const thumbs = await thumbnails(await ensureFixture('hevc_pq10_2s.mov'), { count: 4, maxSize: 200 });
      expect(thumbs.length).toBe(4);
    } catch (e) {
      // See exportHLG: the emulator has no 10-bit HEVC decoder.
      if (!(Platform.OS === 'android' && e instanceof MontraError && e.code === 'UNSUPPORTED_FORMAT'))
        throw e;
    }
  });
});
