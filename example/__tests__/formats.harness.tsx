import { Platform, View } from 'react-native';
import { describe, expect, it, render } from 'react-native-harness';
import {
  exportProject,
  frameAt,
  MediaPreview,
  MontraError,
  probe,
  thumbnails,
  type EditProject,
} from '@montra/core';
import { ensureFixture, fixtures, legacyExtractor, unsupportedHere } from './support/fixtures';
import { nearlyFull, trim, videoProject } from './support/projects';
import { pixelsOfFile } from './support/quadrants';
import { waitFor } from './support/wait';

// What phones and cameras actually record: odd codecs, audio formats, HDR flavors, rotation, slow motion.
// Each file either works end to end or is turned down up front with UNSUPPORTED_FORMAT, never anything else.
const PHONE = fixtures.filter((f) => f.file.startsWith('phone_') && f.expect);

const GRID: [number, number][] = [0.25, 0.5, 0.75].flatMap((y) =>
  [0.25, 0.5, 0.75].map((x): [number, number] => [x, y]),
);

async function looksReal(jpegUri: string) {
  const px = await pixelsOfFile(jpegUri, GRID);
  const luma = px.map(([r, g, b]) => 0.299 * r! + 0.587 * g! + 0.114 * b!);
  return Math.max(...luma) - Math.min(...luma) > 20;
}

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
  await render(<View />);
  if (error) throw error;
}

// 'ok', or the message the platform turned the file down with.
async function supported(work: () => Promise<unknown>): Promise<string> {
  try {
    await work();
    return 'ok';
  } catch (e) {
    if (e instanceof MontraError && e.code === 'UNSUPPORTED_FORMAT') return e.message;
    throw e;
  }
}

describe('formats', () => {
  for (const fixture of PHONE) {
    const { file } = fixture;
    const want = fixture.expect!;

    it(`formats: ${file} thumbnails, preview, transcode and passthrough`, async () => {
      const support = unsupportedHere(fixture);
      const outcome = await supported(async () => {
        const uri = await ensureFixture(file);
        const source = await probe(uri);
        // Media3 reads audio tracks the legacy extractor misses, so the export can gain sound there.
        const audio = (info: { hasAudio: boolean }) =>
          expect(info.hasAudio).toBe(legacyExtractor && !source.hasAudio ? info.hasAudio : source.hasAudio);
        const thumbs = await thumbnails(uri, { count: 3, maxSize: 160 });
        expect(thumbs.length).toBe(3);
        for (const t of thumbs)
          expect([t.requestedTimeMs, await looksReal(t.uri)]).toEqual([t.requestedTimeMs, true]);

        await previewReady(await videoProject(file));

        const upright =
          want.rotation === 90 || want.rotation === 270
            ? want.height! / want.width!
            : want.width! / want.height!;
        const transcoded = await exportProject(
          await videoProject(file, nearlyFull, (p) => (p.output.maxDimension = 720)),
        ).promise;
        const out = await probe(transcoded.uri);
        // Android 10-16 decoders hand Media3 an Opus-in-MP4 tail about 0.3 s long; Android 17 does not.
        const slackMs = file === 'phone_opus.mp4' && Platform.OS === 'android' ? 350 : 200;
        expect(transcoded.passthrough).toBe(false);
        expect({ transcodedMs: out.durationMs, ok: Math.abs(out.durationMs - 2000) < slackMs }).toEqual({
          transcodedMs: out.durationMs,
          ok: true,
        });
        expect(Math.abs(out.uprightWidth / out.uprightHeight - upright)).toBeLessThan(0.03);
        audio(out);
        expect(await looksReal((await frameAt(transcoded.uri, 1000, { maxSize: 160 })).uri)).toBe(true);

        const cut = await exportProject(await videoProject(file, trim(500, 1500))).promise;
        const cutInfo = await probe(cut.uri);
        // A passthrough cut starts at the keyframe before; extractors that ignore the edit list (API <= 29)
        // count that preroll too, up to one GOP (1 s here).
        const [min, max] = cut.passthrough ? [900, 2100] : [850, 1150];
        expect({
          cutMs: cutInfo.durationMs,
          ok: cutInfo.durationMs >= min && cutInfo.durationMs <= max,
        }).toEqual({
          cutMs: cutInfo.durationMs,
          ok: true,
        });
        audio(cutInfo);
        expect(Math.abs(cutInfo.uprightWidth / cutInfo.uprightHeight - upright)).toBeLessThan(0.03);
      });
      if (support === 'always') expect(outcome).not.toBe('ok');
      else if (support !== 'device') expect(outcome).toBe('ok');
    });
  }
});
