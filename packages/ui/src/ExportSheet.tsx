import { Pressable, StyleSheet, View, type ViewProps } from 'react-native';
import { Text } from './text';
import Animated, { FadeIn, FadeOut, SlideInDown, SlideOutDown } from 'react-native-reanimated';
import { useInsets } from './insets';
import { useMontraTheme, useStrings } from './theme';

export type ExportSheetProps = {
  title?: string;
  // 0..1; undefined shows an indeterminate state.
  progress?: number;
  onCancel?: () => void;
};

// Bottom sheet over a dimmed editor while an export runs.
export function ExportSheet({ title, progress, onCancel }: ExportSheetProps) {
  const theme = useMontraTheme();
  const strings = useStrings();
  const insets = useInsets();
  const percent = progress === undefined ? undefined : Math.round(progress * 100);
  return (
    <Animated.View
      entering={FadeIn.duration(150)}
      exiting={FadeOut.duration(150)}
      style={[StyleSheet.absoluteFill, styles.backdrop, { backgroundColor: theme.colors.overlay }]}
    >
      <Animated.View
        entering={SlideInDown.duration(220)}
        exiting={SlideOutDown.duration(180)}
        style={[
          styles.sheet,
          {
            backgroundColor: theme.colors.surface,
            borderTopLeftRadius: theme.radiusLarge * 1.5,
            borderTopRightRadius: theme.radiusLarge * 1.5,
            paddingBottom: insets.bottom + 16,
            paddingLeft: insets.left + 24,
            paddingRight: insets.right + 24,
          },
        ]}
      >
        <View style={styles.row}>
          <Text style={[styles.title, { color: theme.colors.text, fontSize: theme.fontSize + 3 }]}>
            {title ?? strings.exporting}
          </Text>
          {percent !== undefined && (
            <Text
              accessibilityLiveRegion="polite"
              style={[styles.percent, { color: theme.colors.textMuted, fontSize: theme.fontSize + 1 }]}
            >
              {`${percent}%`}
            </Text>
          )}
        </View>
        <View style={[styles.bar, { backgroundColor: theme.colors.track }]}>
          <View style={[styles.fill, { width: `${percent ?? 15}%`, backgroundColor: theme.colors.accent }]} />
        </View>
        {onCancel && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={strings.cancelExport}
            onPress={onCancel}
            style={({ pressed }) => [
              styles.cancel,
              { backgroundColor: theme.colors.track, opacity: pressed ? 0.7 : 1 },
            ]}
          >
            <Text style={{ color: theme.colors.text, fontSize: theme.fontSize + 1, fontWeight: '600' }}>
              {strings.cancel}
            </Text>
          </Pressable>
        )}
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  backdrop: { justifyContent: 'flex-end' },
  sheet: { paddingHorizontal: 24, paddingTop: 24, gap: 18 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  title: { fontWeight: '700' },
  percent: { fontVariant: ['tabular-nums'] },
  bar: { height: 6, borderRadius: 3, overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3 },
  behind: { flex: 1 },
  cancel: { height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
});

// The screen under a sheet: hidden from screen readers while the sheet is up, since touches cannot reach it either.
export function BehindSheet({ hidden, children }: { hidden: boolean; children: ViewProps['children'] }) {
  return (
    <View
      style={styles.behind}
      accessibilityElementsHidden={hidden}
      importantForAccessibility={hidden ? 'no-hide-descendants' : 'auto'}
    >
      {children}
    </View>
  );
}

export function SavingSheet() {
  return <ExportSheet title={useStrings().saving} />;
}
