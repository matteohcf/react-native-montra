import { createRef, type ReactNode } from 'react';
import { View } from 'react-native';
import { describe, expect, it } from 'react-native-harness';
import { render } from './support/render';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import {
  capabilities,
  compressVideo,
  exportProject,
  frameAt,
  probe,
  processImage,
  thumbnails,
  type EditProject,
} from '@react-native-montra/core';
import {
  CarouselEditor,
  ImageEditor,
  MontraThemeProvider,
  VideoEditor,
  type CarouselEditorHandle,
  type CarouselItemResult,
  type ImageEditorHandle,
  type VideoEditorHandle,
  type VideoEditorResult,
} from '@react-native-montra/ui';
import type { ImageResult } from '@react-native-montra/core';
import { press } from './support/fiber';
import { ensureFixture } from './support/fixtures';
import { imageProject, videoProject, trim } from './support/projects';
import { pixelsOfFile } from './support/quadrants';
import type { Measurable } from './support/screen';
import { wait, waitFor } from './support/wait';

// Real encoder output from fixtures/real.json (NASA, public domain): what generated fixtures miss.
const LOW = 'real_iss_320p15.mp4'; // 320x180 15 fps Baseline, HE-AACv2 22.05 kHz, 200 s
const HD = 'real_iss_720p5994.mp4'; // 1280x720 59.94 fps High with B-frames, 200 s
const PHOTO = 'real_iss_helmet_20mp.jpg'; // 5568x3712 camera JPEG
const PORTRAIT = 'real_iss_sunrise_portrait_20mp.jpg'; // 3712x5568 camera JPEG

const GRID: [number, number][] = [0.2, 0.4, 0.6, 0.8].flatMap((y) =>
  [0.2, 0.4, 0.6, 0.8].map((x): [number, number] => [x, y]),
);

// A real picture: not blank, not a flat color.
async function picture(jpegUri: string) {
  const px = await pixelsOfFile(jpegUri, GRID);
  const luma = px.map(([r, g, b]) => 0.299 * r! + 0.587 * g! + 0.114 * b!);
  const chroma = Math.max(...px.map(([r, g, b]) => Math.max(r!, g!, b!) - Math.min(r!, g!, b!)));
  return {
    mean: luma.reduce((a, b) => a + b, 0) / luma.length,
    spread: Math.max(...luma) - Math.min(...luma),
    chroma,
  };
}

async function frameOf(uri: string, timeMs: number) {
  return picture((await frameAt(uri, timeMs, { maxSize: 160 })).uri);
}

const looksReal = (p: { mean: number; spread: number }) => [p.mean > 15, p.spread > 20];

function Screen({ children, onRef }: { children: ReactNode; onRef?: (v: Measurable | null) => void }) {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <MontraThemeProvider theme={{ locale: 'en' }}>
        <View ref={onRef} style={{ flex: 1 }}>
          {children}
        </View>
      </MontraThemeProvider>
    </GestureHandlerRootView>
  );
}

function tryPress(container: Measurable | null, label: string): true | undefined {
  try {
    press(container!, label);
    return true;
  } catch {
    return undefined;
  }
}

// 4:5 out of a 16:9 frame, centered.
const centered45 = (p: EditProject) => {
  p.clips[0].transform.crop = { x: 0.275, y: 0, width: 0.45, height: 1 };
};

describe('real media', () => {
  for (const file of [LOW, HD]) {
    it(`real: ${file} probes with audio and its full length`, async () => {
      const info = await probe(await ensureFixture(file));
      expect(Math.abs(info.durationMs - 200_800)).toBeLessThan(600);
      expect([info.hasAudio, info.videoCodec, info.isHDR]).toEqual([true, 'h264', false]);
    });

    it(`real: ${file} thumbnails are real pictures`, async () => {
      const thumbs = await thumbnails(await ensureFixture(file), { count: 6, maxSize: 160 });
      expect(thumbs.length).toBe(6);
      // The clip opens on a title card: black with small text.
      for (const t of thumbs.slice(1)) expect(looksReal(await picture(t.uri))).toEqual([true, true]);
    });

    it(`real: ${file} exports trim, 4:5 crop, 2x speed and mono with sound`, async () => {
      const project = await videoProject(file, trim(100_000, 110_000), centered45, (p) => {
        p.clips[0].speed = 2;
        p.clips[0].adjust = { saturation: -1 };
      });
      const result = await exportProject(project).promise;
      const info = await probe(result.uri);
      expect(Math.abs(info.durationMs - 5000)).toBeLessThan(250);
      expect(Math.abs(info.uprightWidth / info.uprightHeight - 4 / 5)).toBeLessThan(0.02);
      expect(info.hasAudio).toBe(true);
      for (const t of [500, 2500, 4500]) {
        const f = await frameOf(result.uri, t);
        expect([...looksReal(f), f.chroma < 25]).toEqual([true, true, true]);
      }
    });

    it(`real: ${file} passthrough trim keeps the cut`, async () => {
      const result = await exportProject(await videoProject(file, trim(20_000, 30_000))).promise;
      const info = await probe(result.uri);
      expect(Math.abs(info.durationMs - 10_000)).toBeLessThan(1500);
      expect(looksReal(await frameOf(result.uri, 5000))).toEqual([true, true]);
    });

    it(`real: ${file} fits a 2 MB limit for 30 s`, async () => {
      const project = await videoProject(
        file,
        trim(60_000, 90_000),
        (p) => (p.output.maxFileSize = 2_000_000),
      );
      const result = await exportProject(project).promise;
      expect(result.fileSize).toBeLessThanOrEqual(2_000_000);
      const info = await probe(result.uri);
      expect(Math.abs(info.durationMs - 30_000)).toBeLessThan(300);
      expect(looksReal(await frameOf(result.uri, 15_000))).toEqual([true, true]);
    });
  }

  it('real: compressVideo leaves the small clip alone', async () => {
    const uri = await ensureFixture(LOW);
    const result = await compressVideo(uri).promise;
    expect([result.compressed, result.uri]).toEqual([false, uri]);
  });

  it('real: the 720p clip scaled to 640 px keeps its sound', async () => {
    const project = await videoProject(HD, trim(50_000, 70_000), (p) => (p.output.maxDimension = 640));
    const result = await exportProject(project).promise;
    const info = await probe(result.uri);
    expect(Math.max(info.width, info.height)).toBe(640);
    expect(Math.abs(info.durationMs - 20_000)).toBeLessThan(250);
    expect(info.hasAudio).toBe(true);
    expect(looksReal(await frameOf(result.uri, 10_000))).toEqual([true, true]);
  });

  for (const file of [PHOTO, PORTRAIT]) {
    it(`real: ${file} square crop, rotate and 1080 px export`, async () => {
      const project = await imageProject(file, (p) => {
        p.clips[0].transform.rotation = 90;
        p.output = { format: 'jpeg', size: { width: 1080, height: 1080 } };
      });
      const result = await processImage(project);
      expect([result.width, result.height]).toEqual([1080, 1080]);
      expect(looksReal(await picture(result.uri))).toEqual([true, true]);
    });

    it(`real: ${file} every supported format and a 300 KB limit`, async () => {
      const formats = (await capabilities()).imageFormats;
      for (const format of formats) {
        const result = await processImage(
          await imageProject(file, (p) => (p.output = { format, maxDimension: 2000 })),
        );
        const info = await probe(result.uri);
        expect([format, Math.max(info.uprightWidth, info.uprightHeight)]).toEqual([format, 2000]);
      }
      const small = await processImage(
        await imageProject(file, (p) => (p.output = { format: 'jpeg', maxFileSize: 300_000 })),
      );
      expect(small.fileSize).toBeLessThanOrEqual(300_000);
      expect(looksReal(await picture(small.uri))).toEqual([true, true]);
    });
  }

  it('ui: real 720p in the video editor: speed, mono, trim, save', async () => {
    const ref = createRef<VideoEditorHandle>();
    let container: Measurable | null = null;
    let result: VideoEditorResult | undefined;
    let failure: Error | undefined;
    await render(
      <Screen onRef={(v) => void (container = v)}>
        <VideoEditor
          ref={ref}
          source={await ensureFixture(HD)}
          initialTool="speed"
          onDone={(r) => (result = r)}
          onError={(e) => (failure = e)}
        />
      </Screen>,
    );
    await waitFor(() => tryPress(container, 'Speed 2×'), 15_000);
    await wait(300);
    await waitFor(() => tryPress(container, 'Apply Speed'));
    await wait(300);
    await waitFor(() => tryPress(container, 'Filters'));
    await waitFor(() => tryPress(container, 'Mono'), 15_000);
    await wait(300);
    await waitFor(() => tryPress(container, 'Apply Filters'));
    await wait(300);
    ref.current!.editor.setTrim(30_000, 40_000);
    await waitFor(() => (ref.current!.editor.project.clips[0].trim?.endMs === 40_000 ? true : undefined));
    await ref.current!.done();
    expect(failure).toBeUndefined();
    const info = await probe(result!.uri);
    expect(Math.abs(info.durationMs - 5000)).toBeLessThan(250);
    const f = await frameOf(result!.uri, 2500);
    expect([...looksReal(f), f.chroma < 25]).toEqual([true, true, true]);
  });

  it('ui: real photo in the photo editor: warm filter, save', async () => {
    const ref = createRef<ImageEditorHandle>();
    let container: Measurable | null = null;
    let result: ImageResult | undefined;
    await render(
      <Screen onRef={(v) => void (container = v)}>
        <ImageEditor
          ref={ref}
          source={await ensureFixture(PHOTO)}
          initialTool="filters"
          onDone={(r) => (result = r)}
        />
      </Screen>,
    );
    await waitFor(() => tryPress(container, 'Warm'), 20_000);
    await wait(300);
    expect(ref.current!.editor.project.clips[0].adjust).toEqual({ warmth: 0.5, saturation: 0.1 });
    await ref.current!.done();
    await waitFor(() => result, 60_000);
    expect(looksReal(await picture(result!.uri))).toEqual([true, true]);
  });

  it('ui: real carousel with a video and two photos saves all three', async () => {
    const ref = createRef<CarouselEditorHandle>();
    let results: CarouselItemResult[] | undefined;
    await render(
      <Screen>
        <CarouselEditor
          ref={ref}
          sources={[await ensureFixture(LOW), await ensureFixture(PHOTO), await ensureFixture(PORTRAIT)]}
          onDone={(r) => (results = r)}
        />
      </Screen>,
    );
    await waitFor(() => ref.current ?? undefined, 15_000);
    await ref.current!.done();
    await waitFor(() => results, 300_000);
    expect(results!.length).toBe(3);
    for (const r of results!) expect(r.fileSize).toBeGreaterThan(0);
  });
});
