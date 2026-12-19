import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../text';
import { useHaptics, useMontraTheme, useStrings } from '../theme';
import { pickSpeeds } from './options';
import type { EditorTool, ToolProps } from './types';

export type SpeedConfig = {
  // The rates offered, within 0.25..4; 1 is always included. Default 0.25, 0.5, 1, 1.5, 2, 4.
  speeds?: number[];
};

function SpeedPanel({ editor, speeds }: ToolProps & { speeds: number[] }) {
  const theme = useMontraTheme();
  const strings = useStrings();
  const haptic = useHaptics();
  const current = editor.project.clips[0].speed ?? 1;
  return (
    <View style={styles.row}>
      {speeds.map((s) => {
        const selected = s === current;
        const label = `${s}×`;
        return (
          <Pressable
            key={s}
            accessibilityRole="button"
            accessibilityLabel={`${strings.tools.speed ?? 'Speed'} ${label}`}
            accessibilityState={{ selected }}
            onPress={() => {
              haptic('selection');
              editor.setSpeed(s);
            }}
            style={({ pressed }) => [
              styles.chip,
              {
                borderRadius: theme.radius,
                backgroundColor: selected ? theme.colors.accent : theme.colors.track,
                opacity: pressed ? 0.6 : 1,
              },
            ]}
          >
            <Text
              style={{
                color: selected ? theme.colors.onAccent : theme.colors.text,
                fontSize: theme.fontSize,
                fontWeight: '700',
                fontVariant: ['tabular-nums'],
              }}
            >
              {label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function createSpeedTool(config: SpeedConfig = {}): EditorTool {
  const speeds = pickSpeeds(config.speeds);
  return {
    id: 'speed',
    label: 'Speed',
    icon: 'speed',
    kinds: ['video'],
    Panel: (props) => <SpeedPanel {...props} speeds={speeds} />,
  };
}

export const speedTool = createSpeedTool();

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 6 },
  chip: { flex: 1, height: 40, alignItems: 'center', justifyContent: 'center' },
});
