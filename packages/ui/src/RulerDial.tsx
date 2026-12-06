import { useRef, useState } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Text } from './text';
import { GestureDetector } from 'react-native-gesture-handler';
import { scheduleOnRN } from 'react-native-worklets';
import { usePanGesture } from './gestures';
import { useHaptics, useMontraTheme } from './theme';

export type RulerDialProps = {
  value: number;
  min: number;
  max: number;
  // Values snap to multiples of `step`; accessibility increments move by `a11yStep`.
  step: number;
  a11yStep?: number;
  pxPerUnit: number;
  // A long tick every `majorEvery` units, a short one halfway.
  majorEvery: number;
  label: string;
  format(value: number): string;
  // `gesture` is shared by every change of one drag; taps and accessibility changes have none.
  onChange(value: number, gesture?: number): void;
  onBegin?(): void;
  style?: StyleProp<ViewStyle>;
};

// A horizontal ruler under the preview: drag to change the value, tap the label to reset to 0.
export function RulerDial({
  value,
  min,
  max,
  step,
  a11yStep = step,
  pxPerUnit,
  majorEvery,
  label,
  format,
  onChange,
  onBegin,
  style,
}: RulerDialProps) {
  const theme = useMontraTheme();
  const haptic = useHaptics();
  // While dragging, the label follows the finger; otherwise the value (undo, reset, other writers).
  const [dragged, setDragged] = useState<number | undefined>();
  const shown = dragged ?? value;
  const drag = useRef({ start: 0, gesture: 0 });

  const set = (v: number, gesture?: number) => {
    const next = Math.round(Math.max(min, Math.min(max, v)) / step) * step;
    if (next === 0 && shown !== 0) haptic('selection');
    onChange(next, gesture);
    return next;
  };
  const begin = () => {
    onBegin?.();
    drag.current = { start: value, gesture: Date.now() };
  };
  const move = (dx: number) => setDragged(set(drag.current.start + dx / pxPerUnit, drag.current.gesture));
  const end = () => setDragged(undefined);

  const pan = usePanGesture({
    onBegin: () => scheduleOnRN(begin),
    onUpdate: (e) => scheduleOnRN(move, e.translationX),
    onFinalize: () => scheduleOnRN(end),
  });

  const spacing = (majorEvery / 2) * pxPerUnit;
  const offset = (((shown * pxPerUnit) % spacing) + spacing) % spacing;
  // Enough ticks to cover a phone or tablet panel at any spacing.
  const ticks = 2 * Math.ceil(600 / spacing);
  return (
    <View style={[styles.root, style]}>
      <Pressable
        accessibilityRole="adjustable"
        accessibilityLabel={label}
        accessibilityValue={{ text: format(shown) }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }, { name: 'activate' }]}
        onAccessibilityAction={(e) => {
          const name = e.nativeEvent.actionName;
          if (name === 'increment') set(shown + a11yStep);
          else if (name === 'decrement') set(shown - a11yStep);
          else set(0);
        }}
        onPress={() => set(0)}
        hitSlop={8}
      >
        <Text style={[styles.value, { color: shown === 0 ? theme.colors.textMuted : theme.colors.accent }]}>
          {format(shown)}
        </Text>
      </Pressable>
      <GestureDetector gesture={pan}>
        <View style={styles.ruler}>
          {Array.from({ length: ticks }, (_, i) => (
            <View
              key={i}
              style={[
                styles.tick,
                {
                  marginLeft: (i - ticks / 2) * spacing + offset,
                  height: i % 2 === 0 ? 14 : 8,
                  backgroundColor: theme.colors.textMuted,
                },
              ]}
            />
          ))}
          <View style={[styles.needle, { backgroundColor: theme.colors.accent }]} />
        </View>
      </GestureDetector>
    </View>
  );
}

const styles = StyleSheet.create({
  // Values run left to right in any layout direction, like the timeline.
  root: { alignItems: 'center', gap: 6, direction: 'ltr' },
  value: { fontSize: 13, fontWeight: '600', fontVariant: ['tabular-nums'] },
  ruler: { width: '100%', height: 28, overflow: 'hidden', justifyContent: 'center' },
  tick: { position: 'absolute', left: '50%', width: 1, opacity: 0.6 },
  needle: { position: 'absolute', left: '50%', width: 2, height: 22, marginLeft: -1, borderRadius: 1 },
});
