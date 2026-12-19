import { useEffect } from 'react';
import { Platform, View } from 'react-native';
import { describe, expect, it } from 'react-native-harness';
import { render } from './support/render';
import { createImageProject, createVideoProject, probe } from '@react-native-montra/core';
import {
  Cropper,
  Filmstrip,
  RotateControls,
  MontraThemeProvider,
  Trimmer,
  useEditor,
  useThumbnails,
  type Editor,
} from '@react-native-montra/ui';
import { accessibilityAction, press } from './support/fiber';
import { ensureFixture } from './support/fixtures';
import { SOURCE, transformQuadrants } from './support/quadrants';
import { eventually, screenQuadrants, type Measurable } from './support/screen';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { wait, waitFor } from './support/wait';

const QUADRANTS = 'quadrants_1280x720_3s.mp4';

describe('ui', () => {
  it('ui: filmstrip renders thumbnails', async () => {
    const uri = await ensureFixture(QUADRANTS);
    let container: Measurable | null = null;
    let loaded = 0;
    await render(
      <View ref={(v) => void (container = v)} style={{ width: 320, height: 90 }}>
        <Filmstrip uri={uri} count={4} height={90} onLoad={(n) => (loaded = n)} />
      </View>,
    );
    await waitFor(() => (loaded === 4 ? true : undefined), 20_000).catch(() => {
      throw new Error(`loaded ${loaded} of 4`);
    });
    await wait(300);
    // Each tile shows a whole (cover-cropped) frame of the quadrant video.
    expect(
      await eventually(() => screenQuadrants(container!, { x: 0, y: 0, width: 80, height: 90 }), SOURCE),
    ).toEqual(SOURCE);
  });

  it('ui: thumbnails switch source', async () => {
    const first = await ensureFixture(QUADRANTS);
    const second = await ensureFixture('h264_noaudio_5s.mp4');
    const seen: string[][] = [];
    function Probe({ uri }: { uri: string }) {
      const { thumbnails } = useThumbnails(uri, { count: 3, maxSize: 120 });
      seen.push(thumbnails.filter(Boolean).map((t) => t!.uri));
      return null;
    }
    const result = await render(<Probe uri={first} />);
    await waitFor(() => (seen[seen.length - 1]?.length === 3 ? true : undefined));
    const firstUris = seen[seen.length - 1]!;
    const mark = seen.length;
    await result.rerender(<Probe uri={second} />);
    await waitFor(() => {
      const last = seen[seen.length - 1]!;
      return last.length === 3 && last.every((u) => !firstUris.includes(u)) ? true : undefined;
    });
    // From the first render with the new source on, no render shows a thumbnail of the old one.
    for (const uris of seen.slice(mark)) expect(uris.some((u) => firstUris.includes(u))).toBe(false);
    await result.unmount();
  });

  it('ui: trimmer layout follows the trim, including undo', async () => {
    const uri = await ensureFixture(QUADRANTS);
    const info = await probe(uri);
    let editor: Editor | undefined;
    let container: Measurable | null = null;
    const handles: Record<string, Measurable | null> = {};
    function Harness() {
      editor = useEditor(createVideoProject({ uri, info }));
      return (
        <GestureHandlerRootView>
          <View ref={(v) => void (container = v)} style={{ width: 300 }}>
            <Trimmer
              editor={editor}
              uri={uri}
              durationMs={3000}
              renderHandle={({ handle }) => (
                <View
                  ref={(v) => void (handles[handle] = v)}
                  style={{ flex: 1, backgroundColor: 'yellow' }}
                />
              )}
            />
          </View>
        </GestureHandlerRootView>
      );
    }
    await render(<Harness />);
    await waitFor(() => editor);
    editor!.setTrim(1000, 2000);
    // Waits for the handle to reach `want`: Reanimated moves it on the UI thread, which lags on a loaded runner.
    const left = async (v: Measurable | null, want: number) => {
      let x = NaN;
      for (let i = 0; i < 40 && !(Math.abs(x - want) < 0.5); i++) {
        if (i) await wait(250);
        const [c, h] = await Promise.all([measure(container!), measure(v!)]);
        x = h.x - c.x;
      }
      return x;
    };
    // Track = 300 - 2 × 16 (handle width); handles sit outside the kept range.
    const kept = [(1000 / 3000) * 268, (2000 / 3000) * 268 + 16];
    expect(await left(handles.start!, kept[0]!)).toBeCloseTo(kept[0]!, 0);
    expect(await left(handles.end!, kept[1]!)).toBeCloseTo(kept[1]!, 0);
    editor!.undo();
    expect(await left(handles.start!, 0)).toBeCloseTo(0, 0);
    expect(await left(handles.end!, 268 + 16)).toBeCloseTo(268 + 16, 0);
  });

  it('ui: trimmer a11y increment', async () => {
    const uri = await ensureFixture(QUADRANTS);
    const info = await probe(uri);
    let editor: Editor | undefined;
    let container: Measurable | null = null;
    function Harness() {
      editor = useEditor(createVideoProject({ uri, info }));
      return (
        <GestureHandlerRootView>
          <MontraThemeProvider theme={{ locale: 'en' }}>
            <View ref={(v) => void (container = v)} style={{ width: 300 }}>
              <Trimmer editor={editor} uri={uri} durationMs={3000} />
            </View>
          </MontraThemeProvider>
        </GestureHandlerRootView>
      );
    }
    await render(<Harness />);
    await waitFor(() => container ?? undefined);
    const trim = () => editor!.project.clips[0].trim;

    accessibilityAction(container!, 'Trim start', 'increment');
    await waitFor(() => (trim()?.startMs === 100 ? true : undefined));
    accessibilityAction(container!, 'Trim end', 'decrement');
    await waitFor(() => (trim()?.endMs === 2900 ? true : undefined));
    accessibilityAction(container!, 'Trim start', 'decrement');
    await waitFor(() => (trim()?.startMs === 0 ? true : undefined));
    expect(trim()).toEqual({ startMs: 0, endMs: 2900 });
  });

  it('ui: cropper shows frame at crop', async () => {
    const uri = await ensureFixture(QUADRANTS);
    const info = await probe(uri);
    const crop = { x: 0.25, y: 0.25, width: 0.5, height: 0.5 };
    let container: Measurable | null = null;
    let inner: Measurable | null = null;
    function Harness() {
      const editor = useEditor(createVideoProject({ uri, info }));
      useEffect(() => editor.setCrop(crop), []); // eslint-disable-line react-hooks/exhaustive-deps
      return (
        <GestureHandlerRootView>
          <View ref={(v) => void (container = v)} style={{ width: 320, height: 180 }}>
            <Cropper
              editor={editor}
              info={info}
              style={{ flex: 1 }}
              renderOverlay={() => <View ref={(v) => void (inner = v)} style={{ flex: 1 }} />}
            />
          </View>
        </GestureHandlerRootView>
      );
    }
    await render(<Harness />);
    await waitFor(() => (container && inner ? true : undefined));
    await wait(1500);
    const [c, f] = await Promise.all([measure(container!), measure(inner!)]);
    // 16:9 source in a 16:9 view: the frame is the crop, inside a 2 pt border.
    expect(f.x - c.x).toBeCloseTo(0.25 * 320 + 2, 0);
    expect(f.y - c.y).toBeCloseTo(0.25 * 180 + 2, 0);
    expect(f.width).toBeCloseTo(0.5 * 320 - 4, 0);
    expect(f.height).toBeCloseTo(0.5 * 180 - 4, 0);
    // The centred crop of the quadrant frame still shows all four quadrants, undimmed. Skipped on the Android 15
    // emulator, which sometimes does not composite a paused video under animated overlays (a Galaxy S21 on
    // Android 15 does): https://github.com/matteohcf/react-native-montra/issues/1
    if (Platform.OS === 'android' && Platform.Version === 35 && /sdk_gphone/.test(Platform.constants.Model))
      return;
    expect(await eventually(() => screenQuadrants(inner!), SOURCE)).toEqual(SOURCE);
  });

  it('ui: rotate controls', async () => {
    const uri = await ensureFixture(QUADRANTS);
    const info = await probe(uri);
    let editor: Editor | undefined;
    let container: Measurable | null = null;
    function Harness() {
      editor = useEditor(createVideoProject({ uri, info }));
      return (
        <View ref={(v) => void (container = v)}>
          <RotateControls editor={editor} />
        </View>
      );
    }
    await render(<Harness />);
    await waitFor(() => container ?? undefined);
    const transform = () => editor!.project.clips[0].transform;

    press(container!, 'Rotate clockwise');
    await waitFor(() => (transform().rotation === 90 ? true : undefined));
    press(container!, 'Rotate counterclockwise');
    press(container!, 'Rotate counterclockwise');
    await waitFor(() => (transform().rotation === 270 ? true : undefined));
    press(container!, 'Flip horizontally');
    await waitFor(() => (transform().flipH ? true : undefined));
    press(container!, 'Flip vertically');
    await waitFor(() => (transform().flipV ? true : undefined));
    expect(transform()).toMatchObject({ rotation: 270, flipH: true, flipV: true });
    expect(editor!.canUndo).toBe(true);
  });

  it('ui: image cropper renders', async () => {
    const uri = await ensureFixture('img_quadrants_1200x800.jpg');
    const info = await probe(uri);
    let container: Measurable | null = null;
    let inner: Measurable | null = null;
    function Harness() {
      const editor = useEditor(createImageProject({ uri }));
      useEffect(() => editor.rotate('cw'), []); // eslint-disable-line react-hooks/exhaustive-deps
      return (
        <GestureHandlerRootView>
          <View ref={(v) => void (container = v)} style={{ width: 300, height: 300 }}>
            <Cropper
              editor={editor}
              info={info}
              style={{ flex: 1 }}
              renderOverlay={() => <View ref={(v) => void (inner = v)} style={{ flex: 1 }} />}
            />
          </View>
        </GestureHandlerRootView>
      );
    }
    await render(<Harness />);
    await waitFor(() => (container && inner ? true : undefined));
    await wait(1000);
    const [c, f] = await Promise.all([measure(container!), measure(inner!)]);
    // 1200×800 rotated 90 is 2:3: 200×300, centred, the full frame inside a 2 pt border.
    expect(f.x - c.x).toBeCloseTo(50 + 2, 0);
    expect(f.width).toBeCloseTo(200 - 4, 0);
    expect(f.height).toBeCloseTo(300 - 4, 0);
    // Skipped on the Android 10 emulator, which draws no rotated image:
    // https://github.com/matteohcf/react-native-montra/issues/2
    if (Platform.OS === 'android' && Platform.Version === 29) return;
    const want = transformQuadrants(SOURCE, { rotation: 90, flipH: false, flipV: false });
    expect(await eventually(() => screenQuadrants(inner!), want)).toEqual(want);
  });
});

function measure(view: Measurable): Promise<{ x: number; y: number; width: number; height: number }> {
  return new Promise((resolve) =>
    view.measureInWindow((x, y, width, height) => resolve({ x, y, width, height })),
  );
}
