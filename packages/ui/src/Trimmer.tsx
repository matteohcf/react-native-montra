import { useEffect, useLayoutEffect, useState, type ReactNode } from 'react';
import {
  StyleSheet,
  TextInput,
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedProps, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { Filmstrip } from './Filmstrip';
import { usePanGesture } from './gestures';
import { useHaptics, useMontraTheme, useStrings } from './theme';
import { formatTime, moveTrimHandle, stepTrim, thumbnailCount, timelineWindow, type TrimRange } from './trim';
import type { Editor } from './useEditor';

export type TrimHandleSlot = { handle: 'start' | 'end'; active: boolean };

export type TrimmerProps = {
  editor: Editor;
  uri: string;
  durationMs: number;
  height?: number;
  minDurationMs?: number;
  // Default to the editor's constraints. The selection never gets longer than the max; the bubble turns `danger` at it.
  maxDurationMs?: number;
  // Playhead position, e.g. from usePreviewSync.
  currentTimeMs?: number;
  // Called while a handle moves (about once per frame), so a preview can follow.
  onScrub?: (timeMs: number) => void;
  // `handle` is the one released: editors leave the cursor on its frame.
  onScrubEnd?: (trim: TrimRange, handle: 'start' | 'end') => void;
  // Makes the strip seekable: tap or drag between the handles moves the playhead. `end` is the release.
  onSeek?: (timeMs: number, phase: 'move' | 'end') => void;
  style?: StyleProp<ViewStyle>;
  renderHandle?: (slot: TrimHandleSlot) => ReactNode;
  // Width / height of a video frame; thumbnails tile the strip at this aspect.
  frameAspect?: number;
  thumbnailCount?: number;
  // Zooms the strip to a window this long around the selection; see TimelineOverview to move it.
  windowMs?: number;
};

const AnimatedTextInput = Animated.createAnimatedComponent(TextInput);

// Filmstrip with two handles and a playhead. Handles and the playhead move on the UI thread; the editor gets
// one setTrim per gesture.
export function Trimmer({
  editor,
  uri,
  durationMs,
  height = 56,
  minDurationMs: minProp,
  maxDurationMs: maxProp,
  currentTimeMs,
  onScrub,
  onScrubEnd,
  onSeek,
  style,
  renderHandle,
  frameAspect = 1,
  thumbnailCount: count,
  windowMs,
}: TrimmerProps) {
  const theme = useMontraTheme();
  const strings = useStrings();
  const haptic = useHaptics();
  const hw = theme.handleWidth;
  // Limits and the bubble are in output time; the handles move in source time.
  const speed = editor.project.clips[0].speed ?? 1;
  const minDurationMs = Math.min((minProp ?? editor.constraints?.minDurationMs ?? 1000) * speed, durationMs);
  const maxOutput = maxProp ?? editor.constraints?.maxDurationMs;
  const maxDurationMs = maxOutput === undefined ? undefined : maxOutput * speed;
  const trim = editor.project.clips[0].trim ?? { startMs: 0, endMs: durationMs };
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState<'start' | 'end' | undefined>();

  const track = useSharedValue(0);
  const start = useSharedValue(trim.startMs);
  const end = useSharedValue(trim.endMs);
  const origin = useSharedValue(trim);
  const view =
    windowMs !== undefined && windowMs < durationMs
      ? timelineWindow(trim, durationMs, windowMs)
      : { startMs: 0, endMs: durationMs };
  const viewStart = useSharedValue(view.startMs);
  const viewSpan = useSharedValue(view.endMs - view.startMs);
  // Before paint, so the handles never draw against the previous window.
  useLayoutEffect(() => {
    viewStart.set(view.startMs);
    viewSpan.set(view.endMs - view.startMs);
  }, [view.startMs, view.endMs, viewStart, viewSpan]);
  const atLimit = useSharedValue(false);
  const dragging = useSharedValue(0);
  const head = useSharedValue(currentTimeMs ?? trim.startMs);
  const seeking = useSharedValue(false);

  // Undo, redo and other writers move the handles too; never while a gesture owns them.
  useEffect(() => {
    if (active) return;
    start.set(trim.startMs);
    end.set(trim.endMs);
  }, [trim.startMs, trim.endMs, active, start, end]);

  useEffect(() => {
    if (currentTimeMs !== undefined && !seeking.value) head.set(currentTimeMs);
  }, [currentTimeMs, head, seeking]);

  const begin = (handle: 'start' | 'end') => {
    setActive(handle);
    haptic('selection');
  };
  const commit = (next: TrimRange, handle: 'start' | 'end') => {
    setActive(undefined);
    editor.setTrim(next.startMs, next.endMs);
    onScrubEnd?.(next, handle);
  };
  const scrub = (ms: number) => onScrub?.(ms);

  const pan = (handle: 'start' | 'end') =>
    // eslint-disable-next-line react-hooks/rules-of-hooks -- called exactly twice, unconditionally, below
    usePanGesture({
      hitSlop: { vertical: 8 },
      onBegin: () => {
        origin.set({ startMs: start.value, endMs: end.value });
        dragging.set(1);
        atLimit.set(false);
        scheduleOnRN(begin, handle);
      },
      onUpdate: (e) => {
        const next = moveTrimHandle(origin.value, handle, e.translationX, {
          durationMs,
          width: track.value,
          minMs: minDurationMs,
          maxMs: maxDurationMs,
          spanMs: viewSpan.value,
          boundsMs: { startMs: viewStart.value, endMs: viewStart.value + viewSpan.value },
        });
        start.set(next.startMs);
        end.set(next.endMs);
        const limited =
          next.endMs - next.startMs <= Math.min(minDurationMs, durationMs) ||
          (maxDurationMs !== undefined && next.endMs - next.startMs >= maxDurationMs) ||
          (handle === 'start'
            ? next.startMs <= viewStart.value
            : next.endMs >= viewStart.value + viewSpan.value);
        if (limited && !atLimit.value) scheduleOnRN(haptic, 'limit');
        atLimit.set(limited);
        scheduleOnRN(scrub, handle === 'start' ? next.startMs : next.endMs);
      },
      onFinalize: () => {
        dragging.set(0);
        scheduleOnRN(commit, { startMs: start.value, endMs: end.value }, handle);
      },
    });
  const startPan = pan('start');
  const endPan = pan('end');

  const seekTo = (ms: number, phase: 'move' | 'end') => onSeek?.(ms, phase);
  const seekPan = usePanGesture({
    enabled: !!onSeek,
    minDistance: 0,
    // A touch in a handle's hit slop overlaps the strip: the handle gets it, never the playhead.
    requireToFail: [startPan, endPan],
    onBegin: (e) => {
      seeking.set(true);
      const ms = Math.min(
        Math.max(viewStart.value + (e.x / Math.max(track.value, 1)) * viewSpan.value, start.value),
        end.value,
      );
      head.set(ms);
      scheduleOnRN(seekTo, ms, 'move');
    },
    onUpdate: (e) => {
      const ms = Math.min(
        Math.max(viewStart.value + (e.x / Math.max(track.value, 1)) * viewSpan.value, start.value),
        end.value,
      );
      head.set(ms);
      scheduleOnRN(seekTo, ms, 'move');
    },
    onFinalize: () => {
      seeking.set(false);
      scheduleOnRN(seekTo, head.value, 'end');
    },
  });

  const x = (ms: number) => {
    'worklet';
    return viewSpan.value > 0 ? ((ms - viewStart.value) / viewSpan.value) * track.value : 0;
  };
  const startStyle = useAnimatedStyle(() => ({ left: x(start.value) }));
  const endStyle = useAnimatedStyle(() => ({ left: x(end.value) + hw }));
  const leftDim = useAnimatedStyle(() => ({ width: x(start.value) + hw }));
  const rightDim = useAnimatedStyle(() => ({ left: x(end.value) + hw, right: 0 }));
  const frame = useAnimatedStyle(() => ({ left: x(start.value) + hw, width: x(end.value) - x(start.value) }));
  const headStyle = useAnimatedStyle(() => {
    const visible = !dragging.value && end.value > start.value;
    const ms = Math.min(Math.max(head.value, start.value), end.value);
    return { left: hw + x(ms) - 7, opacity: visible ? 1 : 0 };
  });
  const surface = theme.colors.surface;
  const danger = theme.colors.danger;
  const bubbleStyle = useAnimatedStyle(() => ({
    left: hw + x((start.value + end.value) / 2) - 40,
    opacity: dragging.value,
    backgroundColor:
      maxDurationMs !== undefined && end.value - start.value >= maxDurationMs ? danger : surface,
  }));
  const bubbleText = useAnimatedProps(() => {
    const text = formatTime((end.value - start.value) / speed, true);
    return { text, defaultValue: text } as object;
  });

  const onLayout = (e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width;
    setWidth(w);
    track.set(Math.max(0, w - 2 * hw));
  };

  const step = (handle: 'start' | 'end', action: string) => {
    if (action !== 'increment' && action !== 'decrement') return;
    // Repeated actions can arrive before a re-render; step from the latest project.
    const latest = editor.getProject().clips[0].trim ?? { startMs: 0, endMs: durationMs };
    const next = stepTrim(latest, handle, action, {
      durationMs,
      minMs: minDurationMs,
      maxMs: maxDurationMs,
      stepMs: 100,
    });
    editor.setTrim(next.startMs, next.endMs);
  };

  // The grab area is a real view wider than the handle: hit slop does not reach over the sibling seek layer.
  const handle = (which: 'start' | 'end', animated: object) => (
    <GestureDetector gesture={which === 'start' ? startPan : endPan}>
      <Animated.View
        style={[styles.handle, { width: hw + 2 * GRAB, height, marginLeft: -GRAB }, animated]}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={which === 'start' ? strings.trimStart : strings.trimEnd}
        accessibilityValue={{
          text: `${((which === 'start' ? trim.startMs : trim.endMs) / 1000).toFixed(1)} s`,
        }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => step(which, e.nativeEvent.actionName)}
      >
        <View style={[styles.handleBody, { left: GRAB, width: hw }]}>
          {renderHandle ? (
            renderHandle({ handle: which, active: active === which })
          ) : (
            <View
              style={[
                StyleSheet.absoluteFill,
                styles.defaultHandle,
                {
                  backgroundColor: theme.colors.handle,
                  borderTopLeftRadius: which === 'start' ? theme.radius : 0,
                  borderBottomLeftRadius: which === 'start' ? theme.radius : 0,
                  borderTopRightRadius: which === 'end' ? theme.radius : 0,
                  borderBottomRightRadius: which === 'end' ? theme.radius : 0,
                },
              ]}
            >
              <View style={[styles.grip, { backgroundColor: theme.colors.onAccent }]} />
            </View>
          )}
        </View>
      </Animated.View>
    </GestureDetector>
  );

  const strip = Math.max(0, width - 2 * hw);
  return (
    // Timelines read left to right in every locale, like system photo editors; handles use physical offsets.
    <View style={[{ height, direction: 'ltr' }, style]} onLayout={onLayout}>
      <Filmstrip
        uri={uri}
        count={count ?? thumbnailCount(strip, frameAspect, height)}
        height={height}
        startMs={view.startMs}
        durationMs={view.endMs - view.startMs}
        style={{ marginHorizontal: hw, borderRadius: theme.radius }}
      />
      <GestureDetector gesture={seekPan}>
        <View
          style={[styles.seekLayer, { left: hw, right: hw }]}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        />
      </GestureDetector>
      <Animated.View
        pointerEvents="none"
        style={[
          styles.dim,
          {
            backgroundColor: theme.colors.overlay,
            borderTopLeftRadius: theme.radius,
            borderBottomLeftRadius: theme.radius,
          },
          leftDim,
        ]}
      />
      <Animated.View
        pointerEvents="none"
        style={[
          styles.dim,
          {
            backgroundColor: theme.colors.overlay,
            borderTopRightRadius: theme.radius,
            borderBottomRightRadius: theme.radius,
          },
          rightDim,
        ]}
      />
      <Animated.View
        pointerEvents="none"
        style={[styles.frame, { borderColor: theme.colors.handle }, frame]}
      />
      {currentTimeMs !== undefined && (
        <Animated.View pointerEvents="none" style={[styles.playhead, headStyle]}>
          <View style={[styles.playheadLine, { backgroundColor: theme.colors.text }]} />
        </Animated.View>
      )}
      {handle('start', startStyle)}
      {handle('end', endStyle)}
      <Animated.View pointerEvents="none" style={[styles.bubble, bubbleStyle]}>
        <AnimatedTextInput
          editable={false}
          maxFontSizeMultiplier={theme.maxFontScale}
          underlineColorAndroid="transparent"
          animatedProps={bubbleText}
          style={[
            styles.bubbleText,
            { color: theme.colors.text, fontSize: theme.fontSize - 1, fontFamily: theme.fontFamily },
          ]}
        />
      </Animated.View>
    </View>
  );
}

// Extra touch width on each side: a 16 pt handle gets the 44 pt minimum target.
const GRAB = 14;

const styles = StyleSheet.create({
  handle: { position: 'absolute', top: 0, left: 0 },
  handleBody: { position: 'absolute', top: 0, bottom: 0 },
  defaultHandle: { alignItems: 'center', justifyContent: 'center' },
  grip: { width: 3, height: 20, borderRadius: 1.5, opacity: 0.55 },
  seekLayer: { position: 'absolute', top: 0, bottom: 0 },
  dim: { position: 'absolute', top: 0, bottom: 0, left: 0 },
  frame: { position: 'absolute', top: 0, bottom: 0, borderTopWidth: 3, borderBottomWidth: 3 },
  playhead: { position: 'absolute', top: -6, bottom: -6, width: 14, alignItems: 'center' },
  playheadLine: { width: 3, flex: 1, borderRadius: 1.5 },
  bubble: {
    position: 'absolute',
    top: -34,
    width: 80,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bubbleText: { padding: 0, textAlign: 'center', fontWeight: '600', fontVariant: ['tabular-nums'] },
});
