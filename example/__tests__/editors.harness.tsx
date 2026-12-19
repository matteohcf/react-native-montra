import { StrictMode, createRef, useEffect, useState, type ReactNode } from 'react';
import {
  BackHandler,
  DeviceEventEmitter,
  Platform,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { describe, expect, it } from 'react-native-harness';
import { render } from './support/render';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { cache, createVideoProject, exportProject, probe, type ImageResult } from '@react-native-montra/core';
import { Pressable, Text } from 'react-native';
import {
  CarouselEditor,
  Filmstrip,
  ImageCropper,
  ImageEditor,
  VideoEditor,
  videoTools,
  createAdjustTool,
  createFiltersTool,
  createFormatTool,
  createSpeedTool,
  type EditorTool,
  defaultStrings,
  type ImageCropperHandle,
  type Strings,
  type ImageEditorHandle,
  type CarouselEditorHandle,
  type CarouselItemResult,
  type VideoEditorHandle,
  type VideoEditorResult,
  MontraThemeProvider,
  type TopBarSlotProps,
  type ToolButtonSlotProps,
} from '@react-native-montra/ui';
import { accessibilityAction, hostPropsBelow, press, propsBelow, viewBelow } from './support/fiber';
import { ensureFixture } from './support/fixtures';
import { measure, type Measurable } from './support/screen';
import { wait, waitFor } from './support/wait';

const QUADRANTS = 'quadrants_1280x720_3s.mp4';

function Screen({ children, onRef }: { children: ReactNode; onRef?: (v: Measurable | null) => void }) {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      {/* Tests look up English labels whatever the simulator's language. */}
      <MontraThemeProvider theme={{ locale: 'en' }}>
        <View ref={onRef} style={{ flex: 1 }}>
          {children}
        </View>
      </MontraThemeProvider>
    </GestureHandlerRootView>
  );
}

describe('editors', () => {
  it('ui: theme font and stage color reach every editor', async () => {
    const theme = { fontFamily: 'Courier', colors: { stage: '#123456' } };
    const video = await ensureFixture(QUADRANTS);
    const image = await ensureFixture('img_quadrants_1200x800.jpg');
    const texts: Record<string, unknown>[] = [];
    const stages: unknown[] = [];
    for (const element of [
      <VideoEditor source={video} theme={theme} initialTool="adjust" onDone={() => {}} />,
      <VideoEditor source={video} theme={theme} onDone={() => {}} />,
      <ImageEditor source={image} theme={theme} initialTool="format" onDone={() => {}} />,
      <ImageCropper source={image} theme={theme} rotate onDone={() => {}} />,
    ]) {
      let container: Measurable | null = null;
      await render(<Screen onRef={(v) => void (container = v)}>{element}</Screen>);
      await wait(1500);
      const primitive = (c: unknown) => typeof c === 'string' || typeof c === 'number';
      const isText = (p: Record<string, unknown>) =>
        primitive(p.children) || (Array.isArray(p.children) && p.children.every(primitive));
      texts.push(...hostPropsBelow(container!, (p) => isText(p) && p.style !== undefined));
      stages.push(
        ...hostPropsBelow(
          container!,
          (p) => StyleSheet.flatten(p.style as ViewStyle)?.backgroundColor === '#123456',
        ),
      );
    }
    const fonts = texts.map(
      (p) => StyleSheet.flatten(p.style as ViewStyle & { fontFamily?: string })?.fontFamily,
    );
    expect(texts.length).toBeGreaterThan(10);
    expect(texts.filter((_, i) => fonts[i] !== 'Courier').map((p) => String(p.children))).toEqual([]);
    expect(stages.length).toBeGreaterThanOrEqual(3);
  });

  it('ui: custom top bar saves once and sees busy', async () => {
    const uri = await ensureFixture('img_48mp.jpg');
    let container: Measurable | null = null;
    let result: ImageResult | undefined;
    let saves = 0;
    const busy: boolean[] = [];
    const history: boolean[] = [];
    const renderTopBar = (p: TopBarSlotProps) => {
      busy.push(p.busy);
      history.push(!!p.history);
      return (
        <Pressable accessibilityLabel={`Next: ${p.saveLabel}`} disabled={p.busy} onPress={p.onSave}>
          <Text>Avanti</Text>
        </Pressable>
      );
    };
    await render(
      <Screen onRef={(v) => void (container = v)}>
        <ImageEditor
          source={uri}
          slots={{ renderTopBar }}
          saveLabel="Avanti"
          onDone={(r) => {
            saves++;
            result = r;
          }}
        />
      </Screen>,
    );
    // A slow export, so the busy render commits before the save ends; the second press is ignored.
    await waitFor(() => tryPress(container, 'Next: Avanti'), 10_000);
    tryPress(container, 'Next: Avanti');
    await waitFor(() => result, 60_000);
    await wait(300);
    expect(saves).toBe(1);
    expect(busy).toContain(true);
    expect(history.every(Boolean)).toBe(true);
    expect(() => propsBelow(container!, (p) => p.accessibilityLabel === 'Undo')).toThrow();
  });

  it('ui: custom tool buttons open their tool', async () => {
    const uri = await ensureFixture(QUADRANTS);
    let container: Measurable | null = null;
    const renderToolButton = (p: ToolButtonSlotProps) => (
      <Pressable key={p.tool.id} accessibilityLabel={`custom ${p.label}`} onPress={p.onPress}>
        <Text>{p.label}</Text>
      </Pressable>
    );
    await render(
      <Screen onRef={(v) => void (container = v)}>
        <VideoEditor source={uri} slots={{ renderToolButton }} onDone={() => {}} />
      </Screen>,
    );
    await waitFor(() => tryPress(container, 'custom Crop'), 10_000);
    await waitFor(() => tryPress(container, 'Cancel Crop'), 5_000);
  });

  it('ui: image cropper custom top bar has no history', async () => {
    const uri = await ensureFixture('img_quadrants_1200x800.jpg');
    let container: Measurable | null = null;
    let result: ImageResult | undefined;
    let history: unknown = 'unset';
    await render(
      <Screen onRef={(v) => void (container = v)}>
        <ImageCropper
          source={uri}
          renderTopBar={(p) => {
            history = p.history;
            return <Pressable accessibilityLabel="Use photo" onPress={p.onSave} />;
          }}
          onDone={(r) => (result = r)}
        />
      </Screen>,
    );
    await waitFor(() => tryPress(container, 'Use photo'), 10_000);
    await waitFor(() => result, 20_000);
    expect(history).toBeUndefined();
  });

  it('ui: image editor saves under StrictMode', async () => {
    const uri = await ensureFixture('img_quadrants_1200x800.jpg');
    const ref = createRef<ImageEditorHandle>();
    let result: ImageResult | undefined;
    await render(
      <StrictMode>
        <Screen>
          <ImageEditor ref={ref} source={uri} onDone={(r) => (result = r)} />
        </Screen>
      </StrictMode>,
    );
    await waitFor(() => ref.current ?? undefined, 10_000);
    await ref.current!.done();
    expect(result).toBeDefined();
  });

  it('ui: slots may use hooks', async () => {
    const uri = await ensureFixture(QUADRANTS);
    let container: Measurable | null = null;
    const HookedButton = (p: ToolButtonSlotProps) => {
      const [pressed, setPressed] = useState(false);
      return (
        <Pressable
          accessibilityLabel={`hooked ${p.label}`}
          onPress={() => {
            setPressed(!pressed);
            p.onPress();
          }}
        />
      );
    };
    // A component passed straight as the slot: its hooks are its own.
    const ToolButton = (p: ToolButtonSlotProps) => {
      const [label] = useState(`hooked ${p.label}`);
      return <HookedButton {...p} label={label.slice('hooked '.length)} />;
    };
    await render(
      <Screen onRef={(v) => void (container = v)}>
        <VideoEditor source={uri} slots={{ renderToolButton: ToolButton }} onDone={() => {}} />
      </Screen>,
    );
    await waitFor(() => tryPress(container, 'hooked Crop'), 10_000);
    await waitFor(() => tryPress(container, 'Cancel Crop'), 5_000);
    await waitFor(() => tryPress(container, 'hooked Rotate'), 5_000);
  });

  it('ui: story recipe exports a vertical 9:16 clip under the size limit', async () => {
    const uri = await ensureFixture('h264_1080p30_10s.mp4');
    const ref = createRef<VideoEditorHandle>();
    let result: VideoEditorResult | undefined;
    const limit = 8_000_000;
    await render(
      <Screen>
        <VideoEditor
          ref={ref}
          source={uri}
          maxDurationMs={60_000}
          crop={{ aspect: 9 / 16 }}
          exportOptions={{ maxDimension: 1920, maxFileSize: limit }}
          onDone={(r) => (result = r)}
        />
      </Screen>,
    );
    await waitFor(() => ref.current ?? undefined, 10_000);
    await ref.current!.done();
    await waitFor(() => result, 60_000);
    expect(Math.abs(result!.width / result!.height - 9 / 16)).toBeLessThan(0.01);
    expect(result!.height).toBe(1080);
    expect(result!.fileSize).toBeLessThanOrEqual(limit);
  });

  it('ui: filters apply a preset in one step and show a tinted tile per preset', async () => {
    for (const kind of ['video', 'image'] as const) {
      const uri = await ensureFixture(kind === 'video' ? QUADRANTS : 'img_quadrants_1200x800.jpg');
      const ref = createRef<VideoEditorHandle & ImageEditorHandle>();
      let container: Measurable | null = null;
      await render(
        <Screen onRef={(v) => void (container = v)}>
          {kind === 'video' ? (
            <VideoEditor ref={ref} source={uri} initialTool="filters" onDone={() => {}} />
          ) : (
            <ImageEditor ref={ref} source={uri} initialTool="filters" onDone={() => {}} />
          )}
        </Screen>,
      );
      await waitFor(() => tryPress(container, 'Mono'), 15_000);
      await wait(300);
      expect(ref.current!.editor.project.clips[0].adjust).toEqual({ saturation: -1 });
      await waitFor(() => tryPress(container, 'Original'));
      await wait(300);
      expect(ref.current!.editor.project.clips[0].adjust).toBeUndefined();
      expect(hostPropsBelow(container!, (p) => p.accessibilityLabel === 'Vivid').length).toBeGreaterThan(0);
    }
  });

  it('ui: speed tool sets the project speed and the export runs at it', async () => {
    const uri = await ensureFixture(QUADRANTS);
    const ref = createRef<VideoEditorHandle>();
    let container: Measurable | null = null;
    let result: VideoEditorResult | undefined;
    let failure: Error | undefined;
    await render(
      <Screen onRef={(v) => void (container = v)}>
        <VideoEditor
          ref={ref}
          source={uri}
          initialTool="speed"
          onDone={(r) => (result = r)}
          onError={(e) => (failure = e)}
        />
      </Screen>,
    );
    const pick = async (label: string) => {
      await waitFor(() => tryPress(container, label), 15_000);
      await wait(300);
    };
    await pick('Speed 4×');
    expect(ref.current!.editor.project.clips[0].speed).toBe(4);
    await pick('Speed 1×');
    expect(ref.current!.editor.project.clips[0].speed).toBeUndefined();
    await pick('Speed 2×');
    expect(ref.current!.editor.project.clips[0].speed).toBe(2);
    await ref.current!.done();
    expect(failure).toBeUndefined();
    const info = await probe(result!.uri);
    expect(Math.abs(info.durationMs - 1500)).toBeLessThan(150);
  });

  it('ui: video editor export', async () => {
    const uri = await ensureFixture(QUADRANTS);
    const ref = createRef<VideoEditorHandle>();
    let result: VideoEditorResult | undefined;
    let failure: Error | undefined;
    await render(
      <Screen>
        <VideoEditor ref={ref} source={uri} onDone={(r) => (result = r)} onError={(e) => (failure = e)} />
      </Screen>,
    );
    await waitFor(() => ref.current ?? undefined, 10_000);
    ref.current!.editor.setTrim(500, 2000);
    ref.current!.editor.setCover(1000);
    // The handle is rebuilt on render; wait until it sees the edits.
    await waitFor(() => (ref.current!.editor.project.cover?.timeMs === 1000 ? true : undefined));
    await ref.current!.done();
    expect(failure).toBeUndefined();
    expect(result).toBeDefined();
    const info = await probe(result!.uri);
    expect(Math.abs(info.durationMs - 1500)).toBeLessThan(150);
    expect(result!.cover?.uri).toMatch(/^file:\/\/.*\/montra\/exports\//);
    // Clearing thumbnails, as eviction would, keeps the cover.
    await cache.clear('thumbs');
    const cover = await probe(result!.cover!.uri);
    expect([cover.width, cover.height]).toEqual([result!.cover!.width, result!.cover!.height]);
  });

  it('ui: done uses the latest edits', async () => {
    const uri = await ensureFixture(QUADRANTS);
    const ref = createRef<VideoEditorHandle>();
    let result: VideoEditorResult | undefined;
    await render(
      <Screen>
        <VideoEditor ref={ref} source={uri} onDone={(r) => (result = r)} />
      </Screen>,
    );
    await waitFor(() => ref.current ?? undefined, 10_000);
    // No wait for a re-render between the edit and done().
    ref.current!.editor.setTrim(500, 2000);
    await ref.current!.done();
    const info = await probe(result!.uri);
    expect(Math.abs(info.durationMs - 1500)).toBeLessThan(150);
  });

  it('ui: unmount cancels the export', async () => {
    const uri = await ensureFixture(QUADRANTS);
    const ref = createRef<VideoEditorHandle>();
    let calls = 0;
    const result = await render(
      <Screen>
        <VideoEditor ref={ref} source={uri} onDone={() => calls++} onError={() => calls++} />
      </Screen>,
    );
    await waitFor(() => ref.current ?? undefined, 10_000);
    const done = ref.current!.done();
    await result.unmount();
    await done;
    await wait(1000);
    expect(calls).toBe(0);
  });

  it('ui: image editor done', async () => {
    const uri = await ensureFixture('img_quadrants_1200x800.jpg');
    const ref = createRef<ImageEditorHandle>();
    let result: ImageResult | undefined;
    await render(
      <Screen>
        <ImageEditor ref={ref} source={uri} output={{ format: 'png' }} onDone={(r) => (result = r)} />
      </Screen>,
    );
    await waitFor(() => ref.current ?? undefined, 10_000);
    ref.current!.editor.rotate('cw');
    await waitFor(() => (ref.current!.editor.project.clips[0].transform.rotation === 90 ? true : undefined));
    await ref.current!.done();
    expect(result).toMatchObject({ width: 800, height: 1200, format: 'png' });
  });

  it('ui: carousel keeps edits across items and saves all in order', async () => {
    const video = await ensureFixture(QUADRANTS);
    const photo = await ensureFixture('img_quadrants_1200x800.jpg');
    const ref = createRef<CarouselEditorHandle>();
    let results: CarouselItemResult[] | undefined;
    await render(
      <Screen>
        <CarouselEditor ref={ref} sources={[video, photo]} onDone={(r) => (results = r)} />
      </Screen>,
    );
    await waitFor(() => ref.current?.editor, 10_000);
    ref.current!.editor!.setTrim(0, 1500);
    await waitFor(() => (ref.current!.editor!.project.clips[0].trim?.endMs === 1500 ? true : undefined));
    ref.current!.select(1);
    await waitFor(() => (ref.current!.editor!.project.kind === 'image' ? true : undefined));
    ref.current!.editor!.rotate('cw');
    await waitFor(() => (ref.current!.editor!.project.clips[0].transform.rotation === 90 ? true : undefined));
    ref.current!.select(0);
    await waitFor(() => (ref.current!.editor!.project.kind === 'video' ? true : undefined));
    expect(ref.current!.editor!.project.clips[0].trim?.endMs).toBe(1500);
    await ref.current!.done();
    await waitFor(() => results, 30_000);
    expect(results!.map((r) => r.kind)).toEqual(['video', 'image']);
    const first = results![0]!;
    expect(first.kind === 'video' && first.durationMs).toBeLessThan(1700);
    expect(results![1]).toMatchObject({ width: 800, height: 1200 });
  });

  it('ui: carousel thumbnails show the filter', async () => {
    const photo = await ensureFixture('img_quadrants_1200x800.jpg');
    const other = await ensureFixture('img_alpha_400x400.png');
    const ref = createRef<CarouselEditorHandle>();
    let container: Measurable | null = null;
    await render(
      <Screen onRef={(v) => void (container = v)}>
        <CarouselEditor ref={ref} sources={[photo, other]} onDone={() => {}} />
      </Screen>,
    );
    await waitFor(() => ref.current?.editor, 10_000);
    ref.current!.editor!.setAdjust({ saturation: -1 });
    // The strip's frames, resized from their source; the filtered one is a render, not the source.
    const thumbs = () =>
      hostPropsBelow(container!, (p) => p.resizeMethod === 'resize').map((p) => {
        const source = p.source as { uri: string } | { uri: string }[];
        return Array.isArray(source) ? source[0]!.uri : source.uri;
      });
    const tinted = await waitFor(() => thumbs().find((u) => u !== photo && u !== other), 15_000);
    expect(tinted).toBeDefined();
    expect(thumbs()).toContain(other);
  });

  it('ui: carousel applies the aspect to items never opened', async () => {
    const video = await ensureFixture(QUADRANTS);
    const photo = await ensureFixture('img_quadrants_1200x800.jpg');
    const ref = createRef<CarouselEditorHandle>();
    let results: CarouselItemResult[] | undefined;
    await render(
      <Screen>
        <CarouselEditor
          ref={ref}
          sources={[video, photo]}
          crop={{ aspect: 1 }}
          video={{ maxDurationMs: 1000 }}
          onDone={(r) => (results = r)}
        />
      </Screen>,
    );
    await waitFor(() => ref.current?.editor, 10_000);
    await ref.current!.done();
    await waitFor(() => results, 30_000);
    expect(results!.map((r) => r.width === r.height)).toEqual([true, true]);
  });

  it('ui: carousel locks photo crops to image.output.size', async () => {
    const photo = await ensureFixture('img_quadrants_1200x800.jpg');
    const video = await ensureFixture(QUADRANTS);
    const ref = createRef<CarouselEditorHandle>();
    let results: CarouselItemResult[] | undefined;
    await render(
      <Screen>
        <CarouselEditor
          ref={ref}
          sources={[photo, video]}
          image={{ output: { size: { width: 400, height: 200 } } }}
          onDone={(r) => (results = r)}
        />
      </Screen>,
    );
    await waitFor(() => ref.current?.editor, 10_000);
    const c = ref.current!.editor!.project.clips[0].transform.crop!;
    expect((c.width * 1200) / (c.height * 800)).toBeCloseTo(2, 3);
    await ref.current!.done();
    await waitFor(() => results, 30_000);
    expect([results![0]!.width, results![0]!.height]).toEqual([400, 200]);
  });

  it('ui: carousel undoes several removals and follows moved neighbours', async () => {
    const photo = await ensureFixture('img_quadrants_1200x800.jpg');
    const video = await ensureFixture(QUADRANTS);
    const gray = await ensureFixture('img_gray_600x400.jpg');
    const ref = createRef<CarouselEditorHandle>();
    let container: Measurable | null = null;
    let results: CarouselItemResult[] | undefined;
    await render(
      <Screen onRef={(v) => void (container = v)}>
        <CarouselEditor ref={ref} sources={[photo, video, gray]} onDone={(r) => (results = r)} />
      </Screen>,
    );
    await waitFor(() => ref.current?.editor, 10_000);
    const shape = (r: CarouselItemResult[]) => r.map((x) => (x.kind === 'video' ? 'video' : `${x.width}`));

    // Two removals, two undos: both come back, in order.
    await waitFor(() => tryPress(container, 'Remove item 1'));
    await wait(300);
    await waitFor(() => tryPress(container, 'Remove item 1'));
    await wait(300);
    await waitFor(() => tryPress(container, 'Undo: Item removed'));
    await wait(300);
    await waitFor(() => tryPress(container, 'Undo: Item removed'));
    await wait(300);

    // Remove the video, move the last photo first: the video comes back after its old neighbour.
    ref.current!.select(1);
    await wait(300);
    await waitFor(() => tryPress(container, 'Remove item 2'));
    await wait(300);
    ref.current!.move(1, 0);
    await wait(300);
    await waitFor(() => tryPress(container, 'Undo: Item removed'));
    await wait(300);
    await ref.current!.done();
    await waitFor(() => results, 60_000);
    expect(shape(results!)).toEqual(['600', '1200', 'video']);
  });

  it('ui: carousel reorders and keeps the open item', async () => {
    const video = await ensureFixture(QUADRANTS);
    const photo = await ensureFixture('img_quadrants_1200x800.jpg');
    const ref = createRef<CarouselEditorHandle>();
    let results: CarouselItemResult[] | undefined;
    await render(
      <Screen>
        <CarouselEditor ref={ref} sources={[video, photo]} onDone={(r) => (results = r)} />
      </Screen>,
    );
    await waitFor(() => ref.current?.editor, 10_000);
    ref.current!.move(1, 0);
    await wait(300);
    expect(ref.current!.editor!.project.kind).toBe('video');
    await ref.current!.done();
    await waitFor(() => results, 30_000);
    expect(results!.map((r) => r.kind)).toEqual(['image', 'video']);
  });

  it('ui: carousel keeps undo history across items', async () => {
    const video = await ensureFixture(QUADRANTS);
    const photo = await ensureFixture('img_quadrants_1200x800.jpg');
    const ref = createRef<CarouselEditorHandle>();
    await render(
      <Screen>
        <CarouselEditor ref={ref} sources={[video, photo]} onDone={() => {}} />
      </Screen>,
    );
    await waitFor(() => ref.current?.editor, 10_000);
    ref.current!.editor!.setTrim(0, 1500);
    await waitFor(() => (ref.current!.editor!.project.clips[0].trim?.endMs === 1500 ? true : undefined));
    ref.current!.select(1);
    await waitFor(() => (ref.current!.editor!.project.kind === 'image' ? true : undefined));
    ref.current!.select(0);
    await waitFor(() => (ref.current!.editor!.project.kind === 'video' ? true : undefined));
    expect(ref.current!.editor!.canUndo).toBe(true);
    ref.current!.editor!.undo();
    await waitFor(() => (ref.current!.editor!.project.clips[0].trim?.endMs !== 1500 ? true : undefined));
    expect(ref.current!.editor!.canRedo).toBe(true);
  });

  it('ui: carousel reports an unreadable source', async () => {
    const video = await ensureFixture(QUADRANTS);
    let failure: Error | undefined;
    await render(
      <Screen>
        <CarouselEditor
          sources={[video, 'file:///nope/missing.jpg']}
          onDone={() => {}}
          onError={(e) => (failure = e)}
        />
      </Screen>,
    );
    await waitFor(() => failure, 10_000);
    expect((failure as { code?: string }).code).toBe('SOURCE_NOT_FOUND');
  });

  it('ui: short clip', async () => {
    const source = await ensureFixture(QUADRANTS);
    const info = await probe(source);
    const project = createVideoProject({ uri: source, info });
    project.clips[0].trim = { startMs: 0, endMs: 500 };
    const short = await exportProject(project).promise;
    let container: Measurable | null = null;
    const ref = createRef<VideoEditorHandle>();
    await render(
      <Screen onRef={(v) => void (container = v)}>
        <VideoEditor ref={ref} source={short.uri} onDone={() => {}} />
      </Screen>,
    );
    await waitFor(() => ref.current ?? undefined, 10_000);
    await wait(500);
    const value = (label: string) =>
      (propsBelow(container!, (p) => p.accessibilityLabel === label).accessibilityValue as { text: string })
        .text;
    expect(value('Trim start')).toBe('0.0 s');
    expect(value('Trim end')).toMatch(/^0\.[4-6] s$/);
    // The minimum trim length is clamped to the clip: a step can't push the handles past each other.
    const action = propsBelow(container!, (p) => p.accessibilityLabel === 'Trim start')
      .onAccessibilityAction as (e: { nativeEvent: { actionName: string } }) => void;
    action({ nativeEvent: { actionName: 'increment' } });
    await wait(300);
    const trim = ref.current!.editor.project.clips[0].trim;
    expect(trim === undefined || (trim.startMs >= 0 && trim.startMs < trim.endMs)).toBe(true);
  });

  it('ui: video editor rejects an image', async () => {
    const uri = await ensureFixture('img_quadrants_1200x800.jpg');
    let container: Measurable | null = null;
    await render(
      <Screen onRef={(v) => void (container = v)}>
        <VideoEditor source={uri} onDone={() => {}} />
      </Screen>,
    );
    await waitFor(() => {
      try {
        return propsBelow(container!, (p) => p.children === 'This file is not a video.') ? true : undefined;
      } catch {
        return undefined;
      }
    }, 10_000);
  });

  it('ui: save commits open tool', async () => {
    const uri = await ensureFixture(QUADRANTS);
    let container: Measurable | null = null;
    let result: VideoEditorResult | undefined;
    await render(
      <Screen onRef={(v) => void (container = v)}>
        <VideoEditor source={uri} onDone={(r) => (result = r)} />
      </Screen>,
    );
    await waitFor(() => tryPress(container, 'Rotate'), 10_000);
    await waitFor(() => tryPress(container, 'Rotate clockwise'));
    await wait(300);
    press(container!, 'Save');
    await waitFor(() => result, 30_000);
    expect(result).toMatchObject({ width: 720, height: 1280 });
  });

  it('ui: tool cancel reverts', async () => {
    const uri = await ensureFixture(QUADRANTS);
    let container: Measurable | null = null;
    const ref = createRef<VideoEditorHandle>();
    await render(
      <Screen onRef={(v) => void (container = v)}>
        <VideoEditor ref={ref} source={uri} onDone={() => {}} />
      </Screen>,
    );
    await waitFor(() => tryPress(container, 'Crop'), 10_000);
    await waitFor(() => tryPress(container, 'Aspect ratio 1:1'));
    await waitFor(() => (ref.current!.editor.project.clips[0].transform.crop ? true : undefined));
    press(container!, 'Cancel Crop');
    await waitFor(() => (ref.current!.editor.project.clips[0].transform.crop ? undefined : true));
    expect(ref.current!.editor.canUndo).toBe(false);
  });

  it('ui: custom tool', async () => {
    const uri = await ensureFixture(QUADRANTS);
    let container: Measurable | null = null;
    const ref = createRef<VideoEditorHandle>();
    const muteTool: EditorTool = {
      id: 'test-mute',
      label: 'Test mute',
      icon: 'mute',
      kinds: ['video'],
      Panel: ({ editor }) => (
        <Pressable accessibilityLabel="Mute it" onPress={() => editor.setMuted(true)}>
          <Text>Mute it</Text>
        </Pressable>
      ),
    };
    await render(
      <Screen onRef={(v) => void (container = v)}>
        <VideoEditor ref={ref} source={uri} tools={[...videoTools, muteTool]} onDone={() => {}} />
      </Screen>,
    );
    await waitFor(() => tryPress(container, 'Test mute'), 10_000);
    await waitFor(() => tryPress(container, 'Mute it'));
    await waitFor(() => tryPress(container, 'Apply Test mute'));
    await waitFor(() => (ref.current!.editor.project.audio.muted ? true : undefined));
    ref.current!.editor.undo();
    await waitFor(() => (ref.current!.editor.project.audio.muted ? undefined : true));
  });

  it('ui: timeline long video', async () => {
    const uri = await ensureFixture('h264_360p_10min.mp4');
    let container: Measurable | null = null;
    await render(
      <Screen onRef={(v) => void (container = v)}>
        <VideoEditor source={uri} onDone={() => {}} />
      </Screen>,
    );
    const value = (label: string) =>
      (propsBelow(container!, (p) => p.accessibilityLabel === label).accessibilityValue as { text: string })
        .text;
    await waitFor(() => {
      try {
        return value('Trim end');
      } catch {
        return undefined;
      }
    }, 15_000);
    expect(value('Trim start')).toBe('0.0 s');
    expect(parseFloat(value('Trim end'))).toBeGreaterThan(590);
    const strip = propsBelow(container!, (p) => typeof p.count === 'number' && typeof p.uri === 'string');
    expect(strip.count as number).toBeLessThanOrEqual(30);
  });

  it('ui: done closes the open tool', async () => {
    const uri = await ensureFixture(QUADRANTS);
    let container: Measurable | null = null;
    const ref = createRef<VideoEditorHandle>();
    await render(
      <Screen onRef={(v) => void (container = v)}>
        <VideoEditor ref={ref} source={uri} onDone={() => {}} />
      </Screen>,
    );
    await waitFor(() => tryPress(container, 'Rotate'), 10_000);
    await waitFor(() => tryPress(container, 'Rotate clockwise'));
    await ref.current!.done();
    await waitFor(() => {
      try {
        propsBelow(container!, (p) => p.accessibilityLabel === 'Cancel Rotate');
        return undefined;
      } catch {
        return true;
      }
    });
    expect(ref.current!.editor.project.clips[0].transform.rotation).toBe(90);
  });

  it('ui: initial tool opens without render-phase updates', async () => {
    const uri = await ensureFixture(QUADRANTS);
    const errors: string[] = [];
    const original = console.error;
    console.error = (...args: unknown[]) => {
      errors.push(args.map(String).join(' '));
      original(...args);
    };
    try {
      let container: Measurable | null = null;
      const ref = createRef<VideoEditorHandle>();
      await render(
        <Screen onRef={(v) => void (container = v)}>
          <VideoEditor ref={ref} source={uri} initialTool="rotate" onDone={() => {}} />
        </Screen>,
      );
      await waitFor(() => tryPress(container, 'Rotate clockwise'), 10_000);
      await waitFor(() => tryPress(container, 'Cancel Rotate'));
      await waitFor(() => (ref.current!.editor.project.clips[0].transform.rotation === 0 ? true : undefined));
      expect(ref.current!.editor.canUndo).toBe(false);
    } finally {
      console.error = original;
    }
    expect(errors.filter((e) => e.includes('while rendering a different component'))).toEqual([]);
  });

  it('perf: shell renders on time update', async () => {
    const uri = await ensureFixture(QUADRANTS);
    let container: Measurable | null = null;
    let renders = 0;
    const counter: EditorTool = {
      id: 'counter',
      label: 'Counter',
      icon: 'format',
      kinds: ['video'],
      Panel: () => {
        renders++;
        return null;
      },
    };
    await render(
      <Screen onRef={(v) => void (container = v)}>
        <VideoEditor source={uri} tools={[counter]} onDone={() => {}} />
      </Screen>,
    );
    await waitFor(() => tryPress(container, 'Counter'), 10_000);
    await wait(500);
    const before = renders;
    // The preview plays from mount; 2 s of playback is about 8 time updates.
    await wait(2000);
    expect(renders - before).toBeLessThanOrEqual(1);
  });

  it('ui: image done twice saves once', async () => {
    const uri = await ensureFixture('img_quadrants_1200x800.jpg');
    const ref = createRef<ImageEditorHandle>();
    let calls = 0;
    await render(
      <Screen>
        <ImageEditor ref={ref} source={uri} onDone={() => calls++} />
      </Screen>,
    );
    await waitFor(() => ref.current ?? undefined, 10_000);
    await Promise.all([ref.current!.done(), ref.current!.done()]);
    await wait(300);
    expect(calls).toBe(1);
  });

  it('ui: save button is labeled by saveLabel', async () => {
    const uri = await ensureFixture(QUADRANTS);
    let container: Measurable | null = null;
    await render(
      <Screen onRef={(v) => void (container = v)}>
        <VideoEditor source={uri} saveLabel="Export" onDone={() => {}} />
      </Screen>,
    );
    await waitFor(() => {
      try {
        return propsBelow(container!, (p) => p.accessibilityLabel === 'Export');
      } catch {
        return undefined;
      }
    }, 10_000);
  });

  it('ui: image cropper circle exports square', async () => {
    const uri = await ensureFixture('img_quadrants_1200x800.jpg');
    const ref = createRef<ImageCropperHandle>();
    let result: ImageResult | undefined;
    await render(
      <Screen>
        <ImageCropper
          ref={ref}
          source={uri}
          shape="circle"
          output={{ maxDimension: 400 }}
          onDone={(r) => (result = r)}
        />
      </Screen>,
    );
    await waitFor(() => ref.current ?? undefined, 10_000);
    const c = ref.current!.editor.project.clips[0].transform.crop!;
    expect([c.x, c.y, c.width, c.height].map((v) => +v.toFixed(6))).toEqual([0.166667, 0, 0.666667, 1]);
    await ref.current!.done();
    expect([result!.width, result!.height]).toEqual([400, 400]);
  });

  it('ui: image cropper locked aspect', async () => {
    const uri = await ensureFixture('img_quadrants_1200x800.jpg');
    const ref = createRef<ImageCropperHandle>();
    let result: ImageResult | undefined;
    await render(
      <Screen>
        <ImageCropper ref={ref} source={uri} aspect={16 / 9} onDone={(r) => (result = r)} />
      </Screen>,
    );
    await waitFor(() => ref.current ?? undefined, 10_000);
    ref.current!.editor.rotate('ccw');
    await ref.current!.done();
    expect(Math.abs(result!.width / result!.height - 16 / 9)).toBeLessThan(0.01);
  });

  it('ui: image editor locks the crop to output.size', async () => {
    const uri = await ensureFixture('img_quadrants_1200x800.jpg');
    let container: Measurable | null = null;
    const ref = createRef<ImageEditorHandle>();
    let result: ImageResult | undefined;
    await render(
      <Screen onRef={(v) => void (container = v)}>
        <ImageEditor
          ref={ref}
          source={uri}
          output={{ size: { width: 400, height: 200 } }}
          initialTool="crop"
          onDone={(r) => (result = r)}
        />
      </Screen>,
    );
    await waitFor(() => tryPress(container, 'Reset crop'), 10_000);
    const c = ref.current!.editor.project.clips[0].transform.crop!;
    expect((c.width * 1200) / (c.height * 800)).toBeCloseTo(2, 3);
    expect(() => propsBelow(container!, (p) => p.accessibilityLabel === 'Aspect ratio 16:9')).toThrow();
    await ref.current!.done();
    expect([result!.width, result!.height]).toEqual([400, 200]);
  });

  it('ui: image cropper locks the crop to output.size', async () => {
    const uri = await ensureFixture('img_quadrants_1200x800.jpg');
    const ref = createRef<ImageCropperHandle>();
    await render(
      <Screen>
        <ImageCropper
          ref={ref}
          source={uri}
          output={{ size: { width: 300, height: 300 } }}
          onDone={() => {}}
        />
      </Screen>,
    );
    await waitFor(() => ref.current ?? undefined, 10_000);
    const c = ref.current!.editor.project.clips[0].transform.crop!;
    expect((c.width * 1200) / (c.height * 800)).toBeCloseTo(1, 3);
  });

  it('ui: format tool hides png when an exact size has a file limit', async () => {
    const uri = await ensureFixture('img_quadrants_1200x800.jpg');
    let container: Measurable | null = null;
    await render(
      <Screen onRef={(v) => void (container = v)}>
        <ImageEditor
          source={uri}
          output={{ size: { width: 400, height: 400 }, maxFileSize: 100_000 }}
          initialTool="format"
          onDone={() => {}}
        />
      </Screen>,
    );
    await waitFor(() => propsBelow(container!, (p) => p.accessibilityLabel === 'Format JPEG'), 10_000);
    expect(() => propsBelow(container!, (p) => p.accessibilityLabel === 'Format PNG')).toThrow();
  });

  it('ui: tool factories offer only the configured options', async () => {
    const has = (c: Measurable | null, label: string) =>
      hostPropsBelow(c!, (p) => p.accessibilityLabel === label).length > 0;
    const video = await ensureFixture(QUADRANTS);
    const tools = [
      createSpeedTool({ speeds: [2] }),
      createFiltersTool({ filters: ['mono'] }),
      createAdjustTool({ controls: ['contrast'] }),
    ];
    for (const tool of ['speed', 'filters', 'adjust'] as const) {
      let container: Measurable | null = null;
      await render(
        <Screen onRef={(v) => void (container = v)}>
          <VideoEditor source={video} tools={tools} initialTool={tool} onDone={() => {}} />
        </Screen>,
      );
      const [shown, hidden] = {
        speed: [['Speed 1×', 'Speed 2×'], ['Speed 4×']],
        filters: [['Original', 'Mono'], ['Vivid']],
        adjust: [['Contrast'], ['Brightness']],
      }[tool];
      await waitFor(() => has(container, shown[0]) || undefined, 15_000);
      expect({
        shown: shown.map((l) => has(container, l)),
        hidden: hidden.map((l) => has(container, l)),
      }).toEqual({
        shown: shown.map(() => true),
        hidden: hidden.map(() => false),
      });
    }
    const image = await ensureFixture('img_quadrants_1200x800.jpg');
    let container: Measurable | null = null;
    await render(
      <Screen onRef={(v) => void (container = v)}>
        <ImageEditor
          source={image}
          tools={[createFormatTool({ formats: ['jpeg'], quality: false })]}
          initialTool="format"
          onDone={() => {}}
        />
      </Screen>,
    );
    await waitFor(() => has(container, 'Format JPEG') || undefined, 10_000);
    expect({ png: has(container, 'Format PNG'), quality: has(container, 'Quality') }).toEqual({
      png: false,
      quality: false,
    });
  });

  it('ui: image editor locked crop opens without picker', async () => {
    const uri = await ensureFixture('img_quadrants_1200x800.jpg');
    let container: Measurable | null = null;
    const ref = createRef<ImageEditorHandle>();
    await render(
      <Screen onRef={(v) => void (container = v)}>
        <ImageEditor ref={ref} source={uri} crop={{ aspect: 3 }} initialTool="crop" onDone={() => {}} />
      </Screen>,
    );
    await waitFor(() => tryPress(container, 'Reset crop'), 10_000);
    const c = ref.current!.editor.project.clips[0].transform.crop!;
    expect((c.width * 1200) / (c.height * 800)).toBeCloseTo(3, 3);
    expect(() => propsBelow(container!, (p) => p.accessibilityLabel === 'Aspect ratio 16:9')).toThrow();
  });

  it('ui: max duration clamps the initial trim', async () => {
    const uri = await ensureFixture('h264_360p_10min.mp4');
    const ref = createRef<VideoEditorHandle>();
    await render(
      <Screen>
        <VideoEditor ref={ref} source={uri} maxDurationMs={30_000} onDone={() => {}} />
      </Screen>,
    );
    await waitFor(() => ref.current ?? undefined, 10_000);
    expect(ref.current!.editor.project.clips[0].trim).toEqual({ startMs: 0, endMs: 30_000 });
    expect(ref.current!.editor.canUndo).toBe(false);
    ref.current!.editor.setTrim(60_000, 200_000);
    await waitFor(() => (ref.current!.editor.project.clips[0].trim?.startMs === 60_000 ? true : undefined));
    expect(ref.current!.editor.project.clips[0].trim).toEqual({ startMs: 60_000, endMs: 90_000 });
  });

  it('ui: strings localize every label', async () => {
    const english = new Set(
      Object.values(defaultStrings).flatMap((v) =>
        typeof v === 'string'
          ? [v]
          : typeof v === 'function'
            ? [(v as (x: string) => string)('Crop')]
            : Object.values(v),
      ),
    );
    // Every key translated, so any English label left is a string that bypasses `strings`.
    const italian = Object.fromEntries(
      Object.entries(defaultStrings).map(([k, v]) => [
        k,
        typeof v === 'string'
          ? `it:${v}`
          : typeof v === 'function'
            ? (x: string | number) => `it:${(v as (y: string | number) => string)(x)}`
            : Object.fromEntries(Object.entries(v).map(([kk, vv]) => [kk, `it:${vv}`])),
      ]),
    ) as unknown as Strings;
    const labels = (root: Measurable) => {
      const found = new Set<string>();
      try {
        propsBelow(root, (p) => {
          if (typeof p.accessibilityLabel === 'string') found.add(p.accessibilityLabel);
          if (typeof p.children === 'string') found.add(p.children);
          return false;
        });
      } catch {
        // Nothing matches on purpose: the walk only collects.
      }
      return [...found];
    };
    const uri = await ensureFixture(QUADRANTS);
    let container: Measurable | null = null;
    const seen: string[] = [];
    await render(
      <Screen onRef={(v) => void (container = v)}>
        <VideoEditor source={uri} theme={{ strings: italian }} onCancel={() => {}} onDone={() => {}} />
      </Screen>,
    );
    for (const tool of ['trim', 'crop', 'rotate', 'sound', 'cover']) {
      const label = `it:${defaultStrings.tools[tool]}`;
      await waitFor(() => tryPress(container, label), 10_000);
      await wait(300);
      seen.push(...labels(container!));
      await waitFor(() => tryPress(container, `it:${defaultStrings.cancelTool(label)}`));
    }
    seen.push(...labels(container!));
    const image = await ensureFixture('img_quadrants_1200x800.jpg');
    await render(
      <Screen onRef={(v) => void (container = v)}>
        <ImageEditor source={image} theme={{ strings: italian }} initialTool="format" onDone={() => {}} />
      </Screen>,
    );
    await wait(800);
    seen.push(...labels(container!));
    await render(
      <Screen onRef={(v) => void (container = v)}>
        <ImageCropper source={image} theme={{ strings: italian }} onCancel={() => {}} onDone={() => {}} />
      </Screen>,
    );
    await wait(800);
    seen.push(...labels(container!));
    expect([...new Set(seen.filter((l) => english.has(l)))]).toEqual([]);
    expect(seen.length).toBeGreaterThan(20);
  });

  it('ui: trim nudge stops at the max duration', async () => {
    const uri = await ensureFixture('h264_360p_10min.mp4');
    let container: Measurable | null = null;
    const ref = createRef<VideoEditorHandle>();
    await render(
      <Screen onRef={(v) => void (container = v)}>
        <VideoEditor ref={ref} source={uri} maxDurationMs={30_000} initialTool="trim" onDone={() => {}} />
      </Screen>,
    );
    await waitFor(() => ref.current ?? undefined, 10_000);
    ref.current!.editor.setTrim(60_000, 90_000);
    await waitFor(() => (ref.current!.editor.project.clips[0].trim?.startMs === 60_000 ? true : undefined));
    await waitFor(() => tryPress(container, 'Start one frame earlier'));
    await wait(200);
    expect(ref.current!.editor.project.clips[0].trim).toEqual({ startMs: 60_000, endMs: 90_000 });
  });

  it('ui: rtl keeps the timeline left to right', async () => {
    const uri = await ensureFixture('h264_1080p30_10s.mp4');
    let container: Measurable | null = null;
    await render(
      <Screen onRef={(v) => void (container = v)}>
        <View style={{ flex: 1, direction: 'rtl' }}>
          <VideoEditor source={uri} onDone={() => {}} />
        </View>
      </Screen>,
    );
    const at = async (label: string) => {
      const view = await waitFor(() => {
        try {
          return viewBelow(container!, (p) => p.accessibilityLabel === label);
        } catch {
          return undefined;
        }
      }, 10_000);
      return (await measure(view)).x;
    };
    expect((await at('Trim start')) < (await at('Trim end'))).toBe(true);
  });

  it('ui: rtl keeps filmstrip frames in time order', async () => {
    const uri = await ensureFixture('h264_1080p30_10s.mp4');
    const frames: (Measurable | null)[] = [];
    await render(
      <Screen>
        <View style={{ direction: 'rtl' }}>
          <Filmstrip
            uri={uri}
            count={4}
            height={40}
            renderThumbnail={(_, index) => (
              <View ref={(v) => void (frames[index] = v)} collapsable={false} style={{ flex: 1 }} />
            )}
          />
        </View>
      </Screen>,
    );
    await waitFor(() => (frames[0] && frames[3] ? true : undefined), 10_000);
    expect((await measure(frames[0]!)).x < (await measure(frames[3]!)).x).toBe(true);
  });

  it('ui: locale it labels', async () => {
    const uri = await ensureFixture('h264_1080p30_10s.mp4');
    let container: Measurable | null = null;
    await render(
      <Screen onRef={(v) => void (container = v)}>
        <VideoEditor source={uri} theme={{ locale: 'it' }} onDone={() => {}} onCancel={() => {}} />
      </Screen>,
    );
    for (const label of ['Salva', 'Annulla']) {
      await waitFor(() => {
        try {
          return propsBelow(container!, (p) => p.accessibilityLabel === label);
        } catch {
          return undefined;
        }
      }, 10_000);
    }
  });

  it('ui: trim handles have a 44 pt touch target', async () => {
    const uri = await ensureFixture('h264_1080p30_10s.mp4');
    let container: Measurable | null = null;
    await render(
      <Screen onRef={(v) => void (container = v)}>
        <VideoEditor source={uri} onDone={() => {}} />
      </Screen>,
    );
    for (const label of ['Trim start', 'Trim end']) {
      const handle = await waitFor(() => {
        try {
          return propsBelow(container!, (p) => p.accessibilityLabel === label);
        } catch {
          return undefined;
        }
      }, 10_000);
      const width = StyleSheet.flatten(handle.style as StyleProp<ViewStyle>)?.width;
      expect(typeof width === 'number' && width >= 44).toBe(true);
    }
  });

  it('ui: trimming the end keeps the cursor on the end frame', async () => {
    const uri = await ensureFixture('h264_1080p30_10s.mp4');
    let container: Measurable | null = null;
    const ref = createRef<VideoEditorHandle>();
    await render(
      <Screen onRef={(v) => void (container = v)}>
        <VideoEditor ref={ref} source={uri} onDone={() => {}} />
      </Screen>,
    );
    await waitFor(() => ref.current ?? undefined, 10_000);
    const readout = () => {
      try {
        return propsBelow(container!, (p) => p.accessibilityLabel === 'Playback position').children as [
          { props: { children: string } },
          string,
        ];
      } catch {
        return undefined;
      }
    };
    // Loaded: the readout knows the duration.
    await waitFor(() => (readout()?.[1] === ' / 0:10' ? true : undefined), 10_000);
    ref.current!.editor.setTrim(0, 6000);
    // What the Trimmer calls when the end handle is released.
    const trimmer = propsBelow(container!, (p) => typeof p.onScrubEnd === 'function');
    (trimmer.onScrubEnd as (t: { startMs: number; endMs: number }, h: 'start' | 'end') => void)(
      { startMs: 0, endMs: 6000 },
      'end',
    );
    await waitFor(() => (readout()?.[0].props.children === '0:06' ? true : undefined), 5000);
  });

  it('ui: long source with max shows a window', async () => {
    const uri = await ensureFixture('h264_360p_10min.mp4');
    let container: Measurable | null = null;
    const ref = createRef<VideoEditorHandle>();
    await render(
      <Screen onRef={(v) => void (container = v)}>
        <VideoEditor ref={ref} source={uri} maxDurationMs={30_000} onDone={() => {}} />
      </Screen>,
    );
    await waitFor(() => (tryAction(container, 'Selection position', 'increment') ? true : undefined), 10_000);
    await waitFor(() => (ref.current!.editor.project.clips[0].trim?.startMs === 30_000 ? true : undefined));
    expect(ref.current!.editor.project.clips[0].trim).toEqual({ startMs: 30_000, endMs: 60_000 });
    await waitFor(() => {
      const props = propsBelow(container!, (p) => p.accessibilityLabel === 'Selection position');
      return (props.accessibilityValue as { text?: string })?.text === '30.0 – 60.0 s' ? true : undefined;
    });
  });

  it('ui: short source has no overview', async () => {
    const uri = await ensureFixture(QUADRANTS);
    let container: Measurable | null = null;
    await render(
      <Screen onRef={(v) => void (container = v)}>
        <VideoEditor source={uri} maxDurationMs={30_000} onDone={() => {}} />
      </Screen>,
    );
    await waitFor(() => tryPress(container, 'Trim'), 10_000);
    expect(tryAction(container, 'Selection position', 'increment')).toBe(false);
  });

  // BackHandler exists on Android only.
  const androidIt = Platform.OS === 'android' ? it : it.skip;

  androidIt('ui: back closes the open tool', async () => {
    const uri = await ensureFixture(QUADRANTS);
    let container: Measurable | null = null;
    let cancelled = 0;
    const ref = createRef<VideoEditorHandle>();
    await render(
      <Screen onRef={(v) => void (container = v)}>
        <VideoEditor ref={ref} source={uri} onCancel={() => cancelled++} onDone={() => {}} />
      </Screen>,
    );
    await waitFor(() => tryPress(container, 'Rotate'), 10_000);
    await waitFor(() => tryPress(container, 'Rotate clockwise'));
    await waitFor(() => (ref.current!.editor.project.clips[0].transform.rotation === 90 ? true : undefined));
    DeviceEventEmitter.emit('hardwareBackPress');
    await waitFor(() => (ref.current!.editor.project.clips[0].transform.rotation === 0 ? true : undefined));
    expect(ref.current!.editor.inSession).toBe(false);
    expect(cancelled).toBe(0);
  });

  androidIt('ui: handleBack false leaves back to the app', async () => {
    const uri = await ensureFixture(QUADRANTS);
    let cancelled = 0;
    let appHandled = 0;
    // Registered first, so it runs only if the editor does not handle the press.
    const app = BackHandler.addEventListener('hardwareBackPress', () => {
      appHandled++;
      return true;
    });
    try {
      const ref = createRef<VideoEditorHandle>();
      await render(
        <Screen>
          <VideoEditor
            ref={ref}
            source={uri}
            handleBack={false}
            onCancel={() => cancelled++}
            onDone={() => {}}
          />
        </Screen>,
      );
      await waitFor(() => ref.current ?? undefined, 10_000);
      // The handle is set in the layout phase; the back listener registers in the passive phase.
      await wait(300);
      DeviceEventEmitter.emit('hardwareBackPress');
      await waitFor(() => (appHandled === 1 ? true : undefined));
      expect(cancelled).toBe(0);
    } finally {
      app.remove();
    }
  });

  androidIt('ui: back cancels the editor', async () => {
    const uri = await ensureFixture(QUADRANTS);
    let cancelled = 0;
    const ref = createRef<VideoEditorHandle>();
    await render(
      <Screen>
        <VideoEditor ref={ref} source={uri} onCancel={() => cancelled++} onDone={() => {}} />
      </Screen>,
    );
    await waitFor(() => ref.current ?? undefined, 10_000);
    await wait(300);
    DeviceEventEmitter.emit('hardwareBackPress');
    await waitFor(() => (cancelled === 1 ? true : undefined));
  });

  it('ui: inline aspect ratios keep the crop stage mounted', async () => {
    const uri = await ensureFixture(QUADRANTS);
    let mounts = 0;
    let rerender: (() => void) | undefined;
    function MountProbe() {
      useEffect(() => {
        mounts++;
      }, []);
      return <View style={{ width: 12, height: 12, backgroundColor: 'white' }} />;
    }
    const handle = () => <MountProbe />;
    function Host() {
      const [, setN] = useState(0);
      useEffect(() => {
        rerender = () => setN((n) => n + 1);
      }, []);
      return (
        <VideoEditor
          source={uri}
          initialTool="crop"
          crop={{ aspectRatios: [{ value: undefined }, { label: '1:1', value: 1 }] }}
          slots={{ renderCropHandle: handle }}
          onDone={() => {}}
        />
      );
    }
    await render(
      <Screen>
        <Host />
      </Screen>,
    );
    await waitFor(() => (mounts >= 8 ? true : undefined), 10_000);
    const before = mounts;
    rerender!();
    await wait(300);
    rerender!();
    await wait(300);
    expect(mounts).toBe(before);
  });

  it('ui: missing source shows openError', async () => {
    let container: Measurable | null = null;
    const codes: string[] = [];
    await render(
      <Screen onRef={(v) => void (container = v)}>
        <VideoEditor
          source="file:///nope/missing.mp4"
          onError={(e) => codes.push(e.code)}
          onDone={() => {}}
        />
      </Screen>,
    );
    await waitFor(() => (codes.length ? true : undefined), 10_000);
    expect(codes).toEqual(['SOURCE_NOT_FOUND']);
    expect(propsBelow(container!, (p) => p.children === defaultStrings.openError)).toBeTruthy();
  });
});

function tryPress(container: Measurable | null, label: string): true | undefined {
  try {
    press(container!, label);
    return true;
  } catch {
    return undefined;
  }
}

function tryAction(container: Measurable | null, label: string, action: string): boolean {
  if (!container) return false;
  try {
    accessibilityAction(container, label, action);
    return true;
  } catch {
    return false;
  }
}
