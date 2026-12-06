import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Text } from './text';
import { useMontraTheme, useStrings } from './theme';

// value is output width / height; undefined is free. Without a label, Free shows strings.free.
export type AspectRatio = { label?: string; value: number | undefined };

export const defaultAspectRatios: AspectRatio[] = [
  { value: undefined },
  { label: '9:16', value: 9 / 16 },
  { label: '4:5', value: 4 / 5 },
  { label: '1:1', value: 1 },
  { label: '16:9', value: 16 / 9 },
];

export type AspectRatioPickerProps = {
  value: number | undefined;
  // Typically: pass the value to <Cropper aspect> and editor.setCrop(cropForAspect(...)).
  onChange: (value: number | undefined) => void;
  ratios?: AspectRatio[];
  style?: StyleProp<ViewStyle>;
};

export function AspectRatioPicker({
  value,
  onChange,
  ratios = defaultAspectRatios,
  style,
}: AspectRatioPickerProps) {
  const theme = useMontraTheme();
  const strings = useStrings();
  return (
    <View style={[styles.row, style]}>
      {ratios.map((ratio) => {
        const selected = ratio.value === value;
        const color = selected ? theme.colors.accent : theme.colors.text;
        // A small frame drawn at the ratio itself; Free is a dashed square.
        const box = ratio.value
          ? ratio.value >= 1
            ? { width: 22, height: 22 / ratio.value }
            : { width: 22 * ratio.value, height: 22 }
          : { width: 20, height: 20 };
        return (
          <Pressable
            key={String(ratio.value)}
            accessibilityRole="button"
            accessibilityLabel={strings.aspectRatio(ratio.label ?? strings.free)}
            accessibilityState={{ selected }}
            onPress={() => onChange(ratio.value)}
            style={({ pressed }) => [styles.chip, { opacity: pressed ? 0.6 : 1 }]}
          >
            <View style={styles.boxSlot}>
              <View
                style={[
                  box,
                  {
                    borderWidth: 2,
                    borderRadius: 3,
                    borderColor: color,
                    borderStyle: ratio.value ? 'solid' : 'dashed',
                  },
                ]}
              />
            </View>
            <Text style={{ fontSize: theme.fontSize - 2, fontWeight: '600', color }}>
              {ratio.label ?? strings.free}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  chip: { minWidth: 52, height: 60, alignItems: 'center', justifyContent: 'center', gap: 6 },
  boxSlot: { width: 26, height: 26, alignItems: 'center', justifyContent: 'center' },
});
