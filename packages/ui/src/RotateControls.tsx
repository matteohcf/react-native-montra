import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Text } from './text';
import { Icon, type IconName } from './icons';
import { useMontraTheme, useStrings } from './theme';
import type { Strings } from './strings';
import type { Editor } from './useEditor';

export type RotateAction = 'ccw' | 'cw' | 'flipH' | 'flipV';

export type RotateControlsProps = {
  editor: Editor;
  style?: StyleProp<ViewStyle>;
  renderButton?: (slot: { action: RotateAction; label: string; onPress: () => void }) => ReactNode;
};

const BUTTONS: { action: RotateAction; label: keyof Strings; short: keyof Strings; icon: IconName }[] = [
  { action: 'ccw', label: 'rotateCcw', short: 'rotateCcwShort', icon: 'rotateLeft' },
  { action: 'cw', label: 'rotateCw', short: 'rotateCwShort', icon: 'rotate' },
  { action: 'flipH', label: 'flipH', short: 'flipHShort', icon: 'flipH' },
  { action: 'flipV', label: 'flipV', short: 'flipVShort', icon: 'flipV' },
];

export function RotateControls({ editor, style, renderButton }: RotateControlsProps) {
  const theme = useMontraTheme();
  const strings = useStrings();
  const run = (action: RotateAction) => {
    if (action === 'ccw' || action === 'cw') editor.rotate(action);
    else editor.flip(action === 'flipH' ? 'h' : 'v');
  };
  return (
    <View style={[styles.row, style]}>
      {BUTTONS.map(({ action, label, short, icon }) =>
        renderButton ? (
          <View key={action}>
            {renderButton({ action, label: strings[label] as string, onPress: () => run(action) })}
          </View>
        ) : (
          <Pressable
            key={action}
            accessibilityRole="button"
            accessibilityLabel={strings[label] as string}
            onPress={() => run(action)}
            style={({ pressed }) => [
              styles.button,
              {
                backgroundColor: theme.colors.track,
                borderRadius: theme.radiusLarge,
                opacity: pressed ? 0.6 : 1,
              },
            ]}
          >
            <Icon name={icon} color={theme.colors.text} />
            <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize - 2, fontWeight: '500' }}>
              {strings[short] as string}
            </Text>
          </Pressable>
        ),
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  button: { width: 72, height: 64, alignItems: 'center', justifyContent: 'center', gap: 6 },
});
