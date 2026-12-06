import { useEffect, useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { Filmstrip } from './Filmstrip';
import { usePanGesture } from './gestures';
import { useHaptics, useMontraTheme, useStrings } from './theme';
import { shiftTrim, timelineWindow, type TrimRange } from './trim';
import type { Editor } from './useEditor';

export type TimelineOverviewProps = {
  editor: Editor;
  uri: string;
  durationMs: number;
  // The zoomed Trimmer's window, outlined here.
  windowMs: number;
  height?: number;
  style?: StyleProp<ViewStyle>;
};

// The whole source in a thin strip, inset like the Trimmer strip: drag the selection to move it anywhere, then fine-tune it on the zoomed
// Trimmer below.
export function TimelineOverview({
  editor,
  uri,
  durationMs,
  windowMs,
  height = 28,
  style,
}: TimelineOverviewProps) {
  const theme = useMontraTheme();
  const strings = useStrings();
  const haptic = useHaptics();
  const trim = editor.project.clips[0].trim ?? { startMs: 0, endMs: durationMs };
  const [width, setWidth] = useState(0);
  const track = useSharedValue(0);
  const start = useSharedValue(trim.startMs);
  const end = useSharedValue(trim.endMs);
  const origin = useSharedValue(trim);
  const dragging = useSharedValue(false);

  useEffect(() => {
    if (dragging.value) return;
    start.set(trim.startMs);
    end.set(trim.endMs);
  }, [trim.startMs, trim.endMs, start, end, dragging]);

  const commit = (next: TrimRange) => editor.setTrim(next.startMs, next.endMs);
  // The whole strip is the grip: a touch outside the selection first centers it there, then the drag moves it.
  const pan = usePanGesture({
    minDistance: 0,
    hitSlop: { vertical: 10 },
    onBegin: (e) => {
      dragging.set(true);
      let current = { startMs: start.value, endMs: end.value };
      const ms = (e.x / Math.max(track.value, 1)) * durationMs;
      if (ms < current.startMs || ms > current.endMs)
        current = shiftTrim(current, ms - (current.startMs + current.endMs) / 2, durationMs);
      start.set(current.startMs);
      end.set(current.endMs);
      origin.set(current);
      scheduleOnRN(haptic, 'selection');
    },
    onUpdate: (e) => {
      const deltaMs = (e.translationX / Math.max(track.value, 1)) * durationMs;
      const next = shiftTrim(origin.value, deltaMs, durationMs);
      start.set(next.startMs);
      end.set(next.endMs);
    },
    onFinalize: () => {
      dragging.set(false);
      scheduleOnRN(commit, { startMs: start.value, endMs: end.value });
    },
  });

  const x = (ms: number) => {
    'worklet';
    return durationMs > 0 ? (ms / durationMs) * track.value : 0;
  };
  const selection = useAnimatedStyle(() => ({
    left: x(start.value),
    width: Math.max(4, x(end.value) - x(start.value)),
  }));
  const windowStyle = useAnimatedStyle(() => {
    const w = timelineWindow({ startMs: start.value, endMs: end.value }, durationMs, windowMs);
    return { left: x(w.startMs), width: x(w.endMs) - x(w.startMs) };
  });

  const onLayout = (e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width;
    setWidth(w);
    track.set(w);
  };

  const step = (action: string) => {
    if (action !== 'increment' && action !== 'decrement') return;
    const latest = editor.getProject().clips[0].trim ?? { startMs: 0, endMs: durationMs };
    commit(shiftTrim(latest, (action === 'increment' ? 1 : -1) * (windowMs / 2), durationMs));
  };

  return (
    <GestureDetector gesture={pan}>
      <View
        style={[{ height, marginHorizontal: theme.handleWidth, direction: 'ltr' }, style]}
        onLayout={onLayout}
      >
        {width > 0 && (
          <Filmstrip
            uri={uri}
            count={12}
            height={height}
            durationMs={durationMs}
            style={{ borderRadius: theme.radius / 2, opacity: 0.55 }}
          />
        )}
        <Animated.View
          pointerEvents="none"
          style={[
            styles.window,
            { borderColor: theme.colors.text, borderRadius: theme.radius / 2 },
            windowStyle,
          ]}
        />
        <Animated.View
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={strings.selectionPosition}
          accessibilityValue={{
            text: `${(trim.startMs / 1000).toFixed(1)} – ${(trim.endMs / 1000).toFixed(1)} s`,
          }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={(e) => step(e.nativeEvent.actionName)}
          style={[
            styles.selection,
            { backgroundColor: theme.colors.handle, borderRadius: theme.radius / 2 },
            selection,
          ]}
        />
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  window: { position: 'absolute', top: -2, bottom: -2, borderWidth: 1.5 },
  selection: { position: 'absolute', top: 0, bottom: 0, opacity: 0.85 },
});
