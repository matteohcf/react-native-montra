import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../text';
import { capabilities, resolveImageOutput, type ImageFormat } from '@react-native-montra/core';
import { Icon } from '../icons';
import { useMontraTheme, useStrings } from '../theme';
import { pickFormats } from './options';
import type { EditorTool, ToolProps } from './types';

export type FormatConfig = {
  // The formats offered, among those the device can write; default all of them.
  formats?: ImageFormat[];
  // Hide the quality stepper; the output keeps project.output.quality or the default.
  quality?: boolean;
};

const LABELS: Record<ImageFormat, string> = { jpeg: 'JPEG', png: 'PNG', heic: 'HEIC', webp: 'WebP' };
const LOSSY: ImageFormat[] = ['jpeg', 'heic', 'webp'];

function FormatPanel({ editor, info, config }: ToolProps & { config: FormatConfig }) {
  const theme = useMontraTheme();
  const strings = useStrings();
  const resolved = resolveImageOutput(editor.project, info.mimeType, capabilities().imageFormats);
  const format = resolved.format;
  const quality = Math.round(resolved.quality * 100);
  const { size, maxFileSize } = editor.project.output;
  // PNG can only shrink in size to fit a file limit; with an exact size it could never fit.
  const fixedAndCapped = !!size && maxFileSize !== undefined;
  const setQuality = (q: number) => editor.setOutput({ quality: Math.min(100, Math.max(10, q)) / 100 });
  return (
    <View style={styles.column}>
      <View style={styles.row}>
        {pickFormats(config.formats, capabilities().imageFormats)
          .filter((f) => f !== 'png' || !fixedAndCapped)
          .map((f) => {
            const selected = f === format;
            return (
              <Pressable
                key={f}
                accessibilityRole="button"
                accessibilityLabel={strings.format(LABELS[f])}
                accessibilityState={{ selected }}
                onPress={() => editor.setOutput({ format: f })}
                style={({ pressed }) => [
                  styles.chip,
                  {
                    backgroundColor: selected ? theme.colors.accent : theme.colors.track,
                    opacity: pressed ? 0.7 : 1,
                  },
                ]}
              >
                <Text
                  style={{
                    color: selected ? theme.colors.onAccent : theme.colors.text,
                    fontSize: theme.fontSize,
                    fontWeight: '600',
                  }}
                >
                  {LABELS[f]}
                </Text>
              </Pressable>
            );
          })}
      </View>
      {config.quality !== false && LOSSY.includes(format) && (
        <View
          style={styles.quality}
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={strings.quality}
          accessibilityValue={{ text: `${quality}%` }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={(e) =>
            setQuality(quality + (e.nativeEvent.actionName === 'increment' ? 10 : -10))
          }
        >
          <Pressable onPress={() => setQuality(quality - 10)} hitSlop={8} style={styles.step}>
            <Icon name="chevronLeft" size={20} color={theme.colors.text} />
          </Pressable>
          <Text style={[styles.qualityText, { color: theme.colors.text, fontSize: theme.fontSize }]}>
            {strings.qualityValue(quality)}
          </Text>
          <Pressable onPress={() => setQuality(quality + 10)} hitSlop={8} style={styles.step}>
            <Icon name="chevronRight" size={20} color={theme.colors.text} />
          </Pressable>
        </View>
      )}
    </View>
  );
}

export function createFormatTool(config: FormatConfig = {}): EditorTool {
  return {
    id: 'format',
    label: 'Format',
    icon: 'format',
    kinds: ['image'],
    Panel: (props) => <FormatPanel {...props} config={config} />,
  };
}

export const formatTool = createFormatTool();

const styles = StyleSheet.create({
  column: { gap: 12 },
  row: { flexDirection: 'row', justifyContent: 'center', gap: 8 },
  chip: { height: 36, paddingHorizontal: 16, borderRadius: 18, justifyContent: 'center' },
  // The arrows point at less and more, so they keep their sides in a right-to-left layout.
  quality: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, direction: 'ltr' },
  qualityText: { minWidth: 110, textAlign: 'center', fontWeight: '600', fontVariant: ['tabular-nums'] },
  step: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
});
