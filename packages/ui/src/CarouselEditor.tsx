import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type ForwardedRef,
  type MutableRefObject,
} from 'react';
import { AccessibilityInfo, Alert, type StyleProp, type ViewStyle } from 'react-native';
import {
  cache,
  createImageProject,
  createVideoProject,
  fromNative,
  MontraError,
  probe,
  processImage,
  type ImageResult,
  type MediaSource,
  type OutputOptions,
} from '@react-native-montra/core';
import { exportAll, moveItem, removeItem, restoreIndex, restoreItem, type CarouselJob } from './carousel';
import { createEditorState, type EditorState } from './editor';
import { StatusScreen } from './chrome';
import { EditorShell, type ChromeSlots } from './EditorShell';
import { ExportSheet } from './ExportSheet';
import { isEdited, Strip, useVideoThumbs, type Item } from './CarouselStrip';
import { MontraThemeProvider, useHaptics, useStrings, type ThemeOverrides } from './theme';
import { Timeline } from './Timeline';
import { resolveCropConfig, type EditorTool } from './tools';
import { useResolvedTools, withOutputSize, type CropOptions, type CropSlots } from './tools/resolve';
import { useEditor, type Editor } from './useEditor';
import { startVideoExport, type VideoEditorResult } from './videoExport';
import { useAlive } from './useAlive';

export type CarouselItemResult = ({ kind: 'video' } & VideoEditorResult) | ({ kind: 'image' } & ImageResult);

export type CarouselEditorHandle = {
  // The open item's editor.
  editor: Editor | undefined;
  select(index: number): void;
  // Moves an item; the open one stays open.
  move(from: number, to: number): void;
  done(): Promise<void>;
};

export type CarouselEditorProps = {
  // At least one photo or video, in post order.
  sources: (string | MediaSource)[];
  // One result per item, in the order shown (after removals).
  onDone: (items: CarouselItemResult[]) => void;
  // Asked to confirm first when anything was edited or removed.
  onCancel?: () => void;
  handleBack?: boolean;
  onError?: (error: MontraError) => void;
  theme?: ThemeOverrides;
  saveLabel?: string;
  // Applies to every item, e.g. one aspect for the whole post.
  crop?: CropOptions;
  video?: {
    exportOptions?: Partial<OutputOptions>;
    tools?: EditorTool[];
    minDurationMs?: number;
    maxDurationMs?: number;
  };
  image?: { output?: Partial<OutputOptions>; tools?: EditorTool[] };
  slots?: CropSlots & ChromeSlots;
  style?: StyleProp<ViewStyle>;
};

// The editor state, history included, so undo survives switching items.

// A post of several photos and videos: edit one at a time, switch with the strip or the arrows, save all.
export const CarouselEditor = forwardRef<CarouselEditorHandle, CarouselEditorProps>(
  function CarouselEditor(props, ref) {
    const content = <CarouselLoader {...props} handleRef={ref} />;
    return props.theme ? <MontraThemeProvider theme={props.theme}>{content}</MontraThemeProvider> : content;
  },
);

type InnerProps = CarouselEditorProps & { handleRef: ForwardedRef<CarouselEditorHandle> };

function CarouselLoader(props: InnerProps) {
  const strings = useStrings();
  const { sources, image, video, crop, onError } = props;
  const [loaded, setState] = useState<{ key: string; items?: Item[]; error?: MontraError }>();
  const key = sources.map((s) => (typeof s === 'string' ? s : s.uri)).join('\n');

  useEffect(() => {
    let live = true;
    if (sources.length === 0) {
      const error = new MontraError('INVALID_ARGUMENT', 'CarouselEditor needs at least one source');
      setTimeout(() => {
        if (!live) return;
        setState({ key, error });
        onError?.(error);
      });
      return () => {
        live = false;
      };
    }
    Promise.all(
      sources.map(async (source, i): Promise<Item> => {
        const uri = typeof source === 'string' ? source : source.uri;
        const info = (typeof source === 'string' ? undefined : source.info) ?? (await probe(uri));
        const base =
          info.kind === 'video'
            ? createVideoProject({ uri, info })
            : { ...createImageProject({ uri, info }), output: { format: 'jpeg' as const, ...image?.output } };
        // The constraints apply now: items never opened are saved as they are.
        const state = createEditorState(base, {
          aspect: resolveCropConfig(info.kind === 'video' ? crop : withOutputSize(crop, image?.output?.size))
            .aspect,
          ...(info.kind === 'video'
            ? { minDurationMs: video?.minDurationMs, maxDurationMs: video?.maxDurationMs }
            : {}),
        });
        return { key: String(i), uri, info, state };
      }),
    ).then(
      (items) => live && setState({ key, items }),
      (e) => {
        if (!live) return;
        const error = fromNative(e);
        setState({ key, error });
        onError?.(error);
      },
    );
    return () => {
      live = false;
    };
    // Probed again only when the sources change, not on a new options object.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const state: { items?: Item[]; error?: MontraError } = loaded?.key === key ? loaded : {};
  if (!state.items || state.items.length === 0)
    return (
      <StatusScreen
        text={state.error ? strings.openError : undefined}
        onCancel={props.onCancel}
        style={props.style}
      />
    );
  return <CarouselBody key={key} {...props} initial={state.items} />;
}

function CarouselBody({
  initial,
  onDone,
  onCancel,
  handleBack,
  onError,
  saveLabel,
  crop,
  video,
  image,
  slots,
  style,
  handleRef,
}: InnerProps & { initial: Item[] }) {
  const strings = useStrings();
  const haptic = useHaptics();
  const [items, setItems] = useState(initial);
  const [active, setActive] = useState(0);
  const [reshaped, setReshaped] = useState(false);
  // The open item's latest committed state, for its thumbnail and dot; `items` gets it on switch.
  const [live, setLive] = useState<EditorState | undefined>();
  // Latest last; Undo brings them back one by one.
  const [removed, setRemoved] = useState<{ item: Item; index: number; after?: string }[]>([]);
  useEffect(() => {
    if (!removed.length) return;
    const timer = setTimeout(() => setRemoved([]), 5000);
    return () => clearTimeout(timer);
  }, [removed]);
  const thumbs = useVideoThumbs(initial);
  // The strip remounts with each item's shell; it starts where it was.
  const [strip] = useState(() => {
    let x = 0;
    return {
      get: () => x,
      set: (next: number) => {
        x = next;
      },
    };
  });
  const [progress, setProgress] = useState<number | undefined>();
  const editorRef = useRef<Editor | undefined>(undefined);
  const job = useRef<{ cancel(): void } | undefined>(undefined);
  const alive = useAlive();
  useEffect(() => () => job.current?.cancel(), []);

  // Every item with the open one's latest state, committing an open tool first.
  const current = (): Item[] => {
    const editor = editorRef.current;
    if (!editor) return items;
    editor.commit();
    const state = editor.getState();
    return items.map((item, i) => (i === active ? { ...item, state } : item));
  };
  const shown = live ? items.map((item, i) => (i === active ? { ...item, state: live } : item)) : items;

  const select = (index: number) => {
    if (index === active || index < 0 || index >= items.length || progress !== undefined) return;
    haptic('selection');
    setItems(current());
    setActive(index);
    setLive(undefined);
  };

  const remove = (index: number) => {
    if (progress !== undefined) return;
    haptic('impact');
    const all = current();
    const next = removeItem(all, index, active);
    if (next.items === all) return;
    setItems(next.items);
    setActive(next.active);
    setLive(undefined);
    setRemoved([...removed, { item: all[index]!, index, after: all[index - 1]?.key }]);
    AccessibilityInfo.announceForAccessibility(strings.itemRemoved);
    setReshaped(true);
  };

  const undoRemove = () => {
    const last = removed[removed.length - 1];
    if (!last || progress !== undefined) return;
    haptic('selection');
    const all = current();
    const next = restoreItem(
      all,
      last.item,
      restoreIndex(
        all.map((i) => i.key),
        last,
      ),
    );
    setItems(next.items);
    setActive(next.active);
    setLive(undefined);
    setRemoved(removed.slice(0, -1));
  };

  const move = (from: number, to: number) => {
    if (progress !== undefined) return;
    const next = moveItem(current(), from, to, active);
    if (next.active === active && from === to) return;
    haptic('selection');
    setItems(next.items);
    setActive(next.active);
    setReshaped(true);
  };

  const save = async (all: Item[]) => {
    if (job.current) return;
    setItems(all);
    setRemoved([]);
    setProgress(0);
    const jobs = all.map((item): CarouselJob<CarouselItemResult> => (report) => {
      if (item.info.kind === 'video') {
        const running = startVideoExport(item.state.present, item.info, video?.exportOptions, report);
        return {
          promise: running.promise.then((r) => ({ kind: 'video' as const, ...r })),
          cancel: running.cancel,
        };
      }
      return {
        promise: processImage(item.state.present).then((r) => ({ kind: 'image' as const, ...r })),
        cancel: () => {},
      };
    });
    const running = exportAll(
      jobs,
      (p) => alive() && setProgress(p),
      async (r) => {
        await cache.remove(r.uri);
        if (r.kind === 'video' && r.cover) await cache.remove(r.cover.uri);
      },
    );
    job.current = running;
    try {
      const results = await running.promise;
      if (alive()) onDone(results);
    } catch (e) {
      const err = fromNative(e);
      if (alive() && err.code !== 'CANCELLED') onError?.(err);
    } finally {
      job.current = undefined;
      if (alive()) setProgress(undefined);
    }
  };

  const back = onCancel
    ? () => {
        const editor = editorRef.current;
        const edited = reshaped || shown.some(isEdited) || !!editor?.canUndo || !!editor?.inSession;
        if (!edited) return onCancel();
        Alert.alert(strings.discardTitle, undefined, [
          { text: strings.keepEditing, style: 'cancel' },
          { text: strings.discard, style: 'destructive', onPress: onCancel },
        ]);
      }
    : undefined;

  useImperativeHandle(handleRef, () => ({
    // A getter: the item editor re-renders without this component.
    get editor() {
      return editorRef.current;
    },
    select,
    move,
    done: () => save(current()),
  }));

  const item = items[active]!;
  return (
    <ItemEditor
      key={item.key}
      item={item}
      editorRef={editorRef}
      onState={setLive}
      crop={item.info.kind === 'video' ? crop : withOutputSize(crop, image?.output?.size)}
      slots={slots}
      tools={item.info.kind === 'video' ? video?.tools : image?.tools}
      minDurationMs={video?.minDurationMs}
      maxDurationMs={video?.maxDurationMs}
      onSave={() => save(current())}
      onCancel={back}
      handleBack={handleBack}
      saveLabel={saveLabel}
      busy={progress !== undefined}
      style={style}
      header={
        items.length > 1 || removed.length > 0 ? (
          <Strip
            items={shown}
            active={active}
            removed={removed.length > 0}
            onUndoRemove={undoRemove}
            thumbs={thumbs}
            offset={strip}
            onSelect={select}
            onRemove={remove}
            onMove={move}
          />
        ) : undefined
      }
    >
      {progress !== undefined && <ExportSheet progress={progress} onCancel={() => job.current?.cancel()} />}
    </ItemEditor>
  );
}

function ItemEditor({
  item,
  editorRef,
  onState,
  crop,
  slots,
  tools,
  minDurationMs,
  maxDurationMs,
  onSave,
  onCancel,
  handleBack,
  saveLabel,
  busy,
  style,
  header,
  children,
}: {
  item: Item;
  editorRef: MutableRefObject<Editor | undefined>;
  onState(state: EditorState): void;
  crop?: CropOptions;
  slots?: CropSlots & ChromeSlots;
  tools?: EditorTool[];
  minDurationMs?: number;
  maxDurationMs?: number;
  onSave(): void;
  onCancel?: () => void;
  handleBack?: boolean;
  saveLabel?: string;
  busy: boolean;
  style?: StyleProp<ViewStyle>;
  header?: React.ReactNode;
  children?: React.ReactNode;
}) {
  const kind = item.info.kind === 'video' ? 'video' : 'image';
  const editor = useEditor(item.state, {
    aspect: resolveCropConfig(crop).aspect,
    ...(kind === 'video' ? { minDurationMs, maxDurationMs } : {}),
  });
  useLayoutEffect(() => {
    editorRef.current = editor;
  });
  const { inSession, project } = editor;
  const { getState } = editor;
  useEffect(() => {
    if (!inSession) onState(getState());
  }, [onState, getState, inSession, project]);
  const available = useResolvedTools(kind, tools, crop, slots);
  return (
    <EditorShell
      kind={kind}
      editor={editor}
      uri={item.uri}
      info={item.info}
      tools={available}
      renderTimeline={kind === 'video' ? (props) => <Timeline {...props} /> : undefined}
      onSave={onSave}
      onCancel={onCancel}
      handleBack={handleBack}
      saveLabel={saveLabel}
      busy={busy}
      style={style}
      header={header}
      slots={slots}
    >
      {children}
    </EditorShell>
  );
}
