import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import {
  Icon,
  lightTheme,
  type ChromeSlots,
  type ThemeOverrides,
  type ToolButtonSlotProps,
  type TopBarSlotProps,
} from '@react-native-montra/ui';

// What an app with its own design system passes: its font, a light look, its header and its tool buttons.
const ink = '#14213D';
const brand = '#2A9D8F';

export const customTheme: ThemeOverrides = {
  ...lightTheme,
  colors: { ...lightTheme.colors, accent: brand, handle: brand, text: ink, stage: '#E9EEF2' },
  fontFamily: Platform.select({ ios: 'Avenir Next', default: 'serif' }),
  radiusLarge: 24,
};

function Header({ onCancel, onSave, saveLabel, busy, history }: TopBarSlotProps) {
  return (
    <View style={styles.header}>
      <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onCancel} hitSlop={8}>
        <Text style={styles.back}>‹ Back</Text>
      </Pressable>
      <Text style={styles.title}>Edit</Text>
      <View style={styles.right}>
        {history && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Undo"
            disabled={!history.canUndo}
            onPress={history.undo}
            style={{ opacity: history.canUndo ? 1 : 0.3 }}
          >
            <Icon name="undo" color={ink} />
          </Pressable>
        )}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={saveLabel}
          disabled={busy}
          onPress={onSave}
          style={[styles.next, { opacity: busy ? 0.5 : 1 }]}
        >
          <Text style={styles.nextText}>{saveLabel}</Text>
        </Pressable>
      </View>
    </View>
  );
}

function ToolButton({ tool, label, onPress }: ToolButtonSlotProps) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={styles.tool}>
      {typeof tool.icon === 'string' ? (
        <Icon name={tool.icon} color={ink} />
      ) : (
        tool.icon({ color: ink, size: 24 })
      )}
    </Pressable>
  );
}

export const customSlots: ChromeSlots = {
  renderTopBar: Header,
  renderToolButton: ToolButton,
};

const font = Platform.select({ ios: 'Avenir Next', default: 'serif' });
const styles = StyleSheet.create({
  header: {
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
  },
  back: { color: ink, fontSize: 17, fontFamily: font },
  title: { color: ink, fontSize: 17, fontWeight: '700', fontFamily: font },
  right: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  next: {
    backgroundColor: brand,
    borderRadius: 20,
    paddingHorizontal: 18,
    height: 36,
    justifyContent: 'center',
  },
  nextText: { color: '#fff', fontWeight: '700', fontFamily: font },
  tool: {
    width: 52,
    height: 52,
    borderRadius: 26,
    marginHorizontal: 6,
    backgroundColor: '#E9EEF2',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
