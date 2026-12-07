import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../text';
import type { Adjust } from '@react-native-montra/core';
import { RulerDial } from '../RulerDial';
import { useMontraTheme, useStrings } from '../theme';
import type { EditorTool, ToolProps } from './types';

const KEYS: (keyof Adjust)[] = ['brightness', 'contrast', 'saturation', 'warmth'];

function AdjustPanel({ editor }: ToolProps) {
  const theme = useMontraTheme();
  const strings = useStrings();
  const [key, setKey] = useState<keyof Adjust>('brightness');
  const adjust = editor.project.clips[0].adjust ?? {};
  const percent = (k: keyof Adjust) => Math.round((adjust[k] ?? 0) * 100);
  return (
    <View style={styles.root}>
      <View style={styles.row}>
        {KEYS.map((k) => {
          const selected = k === key;
          const value = percent(k);
          const color = selected ? theme.colors.accent : theme.colors.text;
          return (
            <Pressable
              key={k}
              accessibilityRole="button"
              accessibilityLabel={strings[k]}
              accessibilityState={{ selected }}
              onPress={() => setKey(k)}
              style={({ pressed }) => [styles.chip, { opacity: pressed ? 0.6 : 1 }]}
            >
              <View style={[styles.ring, { borderColor: value === 0 ? theme.colors.textMuted : color }]}>
                <Text style={[styles.number, { color }]}>{value}</Text>
              </View>
              <Text numberOfLines={1} style={{ fontSize: theme.fontSize - 3, fontWeight: '600', color }}>
                {strings[k]}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <RulerDial
        value={percent(key)}
        min={-100}
        max={100}
        step={1}
        a11yStep={5}
        pxPerUnit={3}
        majorEvery={20}
        label={strings[key]}
        format={(v) => (v > 0 ? `+${v}` : `${v}`)}
        onChange={(v, gesture) => editor.adjust(key, v / 100, { gesture })}
      />
    </View>
  );
}

export const adjustTool: EditorTool = {
  id: 'adjust',
  label: 'Adjust',
  icon: 'adjust',
  kinds: ['video', 'image'],
  Panel: AdjustPanel,
};

const styles = StyleSheet.create({
  root: { gap: 16 },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  chip: { flex: 1, alignItems: 'center', gap: 6 },
  ring: {
    width: 46,
    height: 46,
    borderRadius: 23,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  number: { fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'] },
});
