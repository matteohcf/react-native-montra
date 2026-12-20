import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { BehindSheet } from './ExportSheet';
import { Text } from './text';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';
import { useBackHandler } from './useBackHandler';
import { useInsets } from './insets';
import { type EditProject, type MediaInfo } from '@react-native-montra/core';
import { Icon, type IconName } from './icons';
import { useHaptics, useMontraTheme, useStrings } from './theme';
import type { EditorTool, PlayerControls, ToolProps } from './tools/types';
import type { Editor } from './useEditor';
import { usePreviewSync } from './usePreviewSync';
import { ImageStage, TimeReadout, VideoStage } from './stages';

export type TopBarSlotProps = {
  onCancel?: () => void;
  onSave: () => void;
  saveLabel: string;
  // True while saving: disable your save control.
  busy: boolean;
  // Absent in ImageCropper, which has no undo.
  history?: { canUndo: boolean; canRedo: boolean; undo: () => void; redo: () => void };
};

export type ToolButtonSlotProps = { tool: EditorTool; label: string; onPress: () => void };

// Replace parts of the chrome; the rest stays as is.
export type ChromeSlots = {
  renderTopBar?: (props: TopBarSlotProps) => ReactNode;
  renderToolButton?: (props: ToolButtonSlotProps) => ReactNode;
};

export type EditorShellProps = {
  kind: 'video' | 'image';
  editor: Editor;
  uri: string;
  info: MediaInfo;
  tools: EditorTool[];
  // Opened on mount.
  initialTool?: string;
  // Drawn under the stage for video, outside tool panels; typically <Timeline {...props} />.
  renderTimeline?: (props: ToolProps) => ReactNode;
  // Called with the committed project; Save is disabled while `busy`.
  onSave(project: EditProject): void;
  onCancel?(): void;
  // Android back closes the open tool, then calls onCancel. Pass false, or tie it to screen focus, when your navigator owns back.
  handleBack?: boolean;
  saveLabel?: string;
  busy?: boolean;
  style?: StyleProp<ViewStyle>;
  // Drawn between the top bar and the stage while no tool is open, e.g. the carousel strip.
  header?: ReactNode;
  // Drawn over the editor, e.g. the export sheet.
  children?: ReactNode;
  slots?: ChromeSlots;
};

type ToolStateStore = { get(key: string): unknown; set(key: string, value: unknown): void };
const ToolStateContext = createContext<ToolStateStore | null>(null);

// State that outlives a tool session and is shared by a tool's Panel and Stage (e.g. the crop aspect).
export function useToolState<T>(key: string, initial: T): [T, (value: T) => void] {
  const store = useContext(ToolStateContext);
  if (!store) throw new Error('useToolState must be used inside an EditorShell');
  const value = store.get(key);
  return [value === undefined ? initial : (value as T), (next: T) => store.set(key, next)];
}

// The layout every Montra editor shares: top bar, stage, timeline, tool bar, and the open tool's panel.
// Opening a tool starts an editor session: ✕ reverts it, ✓ (or Save, or another tool) keeps it as one undo step.
export function EditorShell({
  kind,
  editor,
  uri,
  info,
  tools,
  initialTool,
  renderTimeline,
  onSave,
  onCancel,
  handleBack = true,
  saveLabel,
  busy,
  style,
  header,
  children,
  slots,
}: EditorShellProps) {
  const theme = useMontraTheme();
  const strings = useStrings();
  const haptic = useHaptics();
  const insets = useInsets();
  const available = useMemo(() => tools.filter((t) => t.kinds.includes(kind)), [tools, kind]);
  const [activeId, setActiveId] = useState(initialTool);
  const { begin } = editor;
  useLayoutEffect(() => {
    if (initialTool) begin();
    // Mount only: initialTool opens the first tool, later changes do nothing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // A tool is open only inside a session, so a commit from outside (the handle's done()) closes it too.
  const toolLabel = (tool: EditorTool) => strings.tools[tool.id] ?? tool.label;
  const active = editor.inSession ? available.find((t) => t.id === activeId) : undefined;

  const [toolState, setToolState] = useState<Record<string, unknown>>({});
  const store = useMemo<ToolStateStore>(
    () => ({
      get: (key) => toolState[key],
      set: (key, value) => setToolState((s) => ({ ...s, [key]: value })),
    }),
    [toolState],
  );

  const { previewRef, time, onTimeUpdate, seek } = usePreviewSync();
  const [paused, setPaused] = useState(false);
  const [scrubbing, setScrubbing] = useState(false);
  const player = useMemo<PlayerControls | undefined>(
    () => (kind === 'video' ? { paused, setPaused, time, seek, scrubbing, setScrubbing } : undefined),
    [kind, paused, time, seek, scrubbing],
  );

  const close = useCallback(() => {
    editor.commit();
    setActiveId(undefined);
  }, [editor]);
  const cancel = () => {
    editor.revert();
    setActiveId(undefined);
  };
  const open = (tool: EditorTool) => {
    haptic('selection');
    if (tool.id === active?.id) return close();
    editor.begin();
    setActiveId(tool.id);
  };
  // While saving, back is swallowed: leaving would orphan the export.
  useBackHandler(() => {
    if (busy) return true;
    if (active) cancel();
    else if (onCancel) onCancel();
    else return false;
    return true;
  }, handleBack);

  const save = () => {
    if (editor.inSession) close();
    setPaused(true);
    onSave(editor.getProject());
  };

  const toolProps = useMemo<ToolProps>(
    () => ({ editor, info, uri, player, close }),
    [editor, info, uri, player, close],
  );
  const { project } = editor;
  const topBar: TopBarSlotProps = {
    onCancel,
    onSave: save,
    saveLabel: saveLabel ?? strings.save,
    busy: !!busy,
    history: { canUndo: editor.canUndo, canRedo: editor.canRedo, undo: editor.undo, redo: editor.redo },
  };

  return (
    <ToolStateContext.Provider value={store}>
      <View
        style={[
          styles.screen,
          { backgroundColor: theme.colors.background, paddingTop: insets.top, paddingBottom: insets.bottom },
          style,
        ]}
      >
        <BehindSheet hidden={!!busy}>
          {slots?.renderTopBar ? <Slot render={slots.renderTopBar} props={topBar} /> : <TopBar {...topBar} />}

          {!active && header}
          <View
            style={[
              styles.stage,
              {
                marginHorizontal: theme.spacing,
                borderRadius: theme.radiusLarge,
                backgroundColor: theme.colors.stage,
              },
            ]}
          >
            {active?.Stage ? (
              <active.Stage {...toolProps} />
            ) : kind === 'video' ? (
              <VideoStage
                project={project}
                info={info}
                player={player!}
                previewRef={previewRef}
                onTimeUpdate={onTimeUpdate}
              />
            ) : (
              <ImageStage project={project} info={info} />
            )}
          </View>

          {kind === 'video' && <TimeReadout project={project} durationMs={info.durationMs} time={time} />}
          {kind === 'video' && renderTimeline && !active?.hideTimeline && (
            <View style={styles.timeline}>{renderTimeline(toolProps)}</View>
          )}

          <View style={styles.bottom}>
            {active ? (
              <Animated.View key={active.id} entering={FadeInDown.duration(180)} style={styles.panel}>
                <View style={[styles.panelHeader, { paddingHorizontal: theme.spacing }]}>
                  <IconButton icon="close" label={strings.cancelTool(toolLabel(active))} onPress={cancel} />
                  <Text
                    accessibilityRole="header"
                    style={[styles.panelTitle, { color: theme.colors.text, fontSize: theme.fontSize + 1 }]}
                  >
                    {toolLabel(active)}
                  </Text>
                  <IconButton
                    icon="check"
                    label={strings.applyTool(toolLabel(active))}
                    onPress={close}
                    accent
                  />
                </View>
                <View style={styles.panelBody}>
                  <active.Panel {...toolProps} />
                </View>
              </Animated.View>
            ) : (
              <Animated.View entering={FadeIn.duration(180)}>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={[styles.toolBar, { paddingHorizontal: 24 }]}
                >
                  {available.map((tool) =>
                    slots?.renderToolButton ? (
                      <Slot
                        key={tool.id}
                        render={slots.renderToolButton}
                        props={{ tool, label: toolLabel(tool), onPress: () => open(tool) }}
                      />
                    ) : (
                      <ToolButton key={tool.id} tool={tool} onPress={() => open(tool)} />
                    ),
                  )}
                </ScrollView>
              </Animated.View>
            )}
          </View>
        </BehindSheet>
        {children}
      </View>
    </ToolStateContext.Provider>
  );
}

// Rendered as its own component, so a slot may use hooks and come and go freely.
export function Slot<P>({ render, props }: { render: (props: P) => ReactNode; props: P }) {
  return <>{render(props)}</>;
}

// Close and Android back ask before dropping edits; unedited media closes at once.
export function useDiscardGuard(isEdited: () => boolean, onCancel?: () => void) {
  const strings = useStrings();
  if (!onCancel) return undefined;
  return () => {
    if (!isEdited()) return onCancel();
    Alert.alert(strings.discardTitle, undefined, [
      { text: strings.keepEditing, style: 'cancel' },
      { text: strings.discard, style: 'destructive', onPress: onCancel },
    ]);
  };
}

// The default top bar; ImageCropper uses it too, without history.
export function TopBar({ onCancel, onSave, saveLabel, busy, history }: TopBarSlotProps) {
  const theme = useMontraTheme();
  const strings = useStrings();
  return (
    <View style={[styles.topBar, { paddingHorizontal: theme.spacing }]}>
      {onCancel ? (
        <IconButton icon="close" label={strings.cancel} onPress={onCancel} />
      ) : (
        <View style={styles.iconButton} />
      )}
      {history && (
        <View style={styles.history}>
          <IconButton icon="undo" label={strings.undo} disabled={!history.canUndo} onPress={history.undo} />
          <IconButton icon="redo" label={strings.redo} disabled={!history.canRedo} onPress={history.redo} />
        </View>
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={saveLabel}
        accessibilityState={{ disabled: busy }}
        disabled={busy}
        onPress={onSave}
        hitSlop={8}
        style={({ pressed }) => [
          styles.save,
          { backgroundColor: theme.colors.accent, opacity: busy ? 0.4 : pressed ? 0.7 : 1 },
        ]}
      >
        <Text style={[styles.saveText, { color: theme.colors.onAccent, fontSize: theme.fontSize + 1 }]}>
          {saveLabel}
        </Text>
      </Pressable>
    </View>
  );
}

export function IconButton({
  icon,
  label,
  onPress,
  disabled,
  accent,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  accent?: boolean;
}) {
  const theme = useMontraTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => [styles.iconButton, { opacity: disabled ? 0.3 : pressed ? 0.6 : 1 }]}
    >
      <Icon name={icon} color={accent ? theme.colors.accent : theme.colors.text} />
    </Pressable>
  );
}

function ToolButton({ tool, onPress }: { tool: EditorTool; onPress: () => void }) {
  const theme = useMontraTheme();
  const label = useStrings().tools[tool.id] ?? tool.label;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.tool, { opacity: pressed ? 0.6 : 1 }]}
    >
      {typeof tool.icon === 'string' ? (
        <Icon name={tool.icon} color={theme.colors.text} />
      ) : (
        tool.icon({ color: theme.colors.text, size: 24 })
      )}
      <Text style={[styles.toolLabel, { color: theme.colors.textMuted, fontSize: theme.fontSize - 2 }]}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  topBar: { height: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  history: { flexDirection: 'row', gap: 8 },
  iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  save: { height: 36, paddingHorizontal: 18, borderRadius: 18, justifyContent: 'center' },
  saveText: { fontWeight: '700' },
  stage: { flex: 1, overflow: 'hidden' },
  timeline: { paddingHorizontal: 24, marginTop: 10 },
  bottom: { minHeight: 132, justifyContent: 'flex-end' },
  toolBar: { gap: 4, paddingVertical: 12, flexGrow: 1, justifyContent: 'center' },
  tool: { width: 68, height: 64, alignItems: 'center', justifyContent: 'center', gap: 6 },
  toolLabel: { fontWeight: '500' },
  panel: { paddingBottom: 8 },
  panelHeader: { height: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  panelTitle: { fontWeight: '600' },
  panelBody: { paddingHorizontal: 24, paddingTop: 4, minHeight: 72, justifyContent: 'center' },
});
