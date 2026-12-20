import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../text';
import { formatTime } from '../trim';
import { Icon } from '../icons';
import { useMontraTheme, useStrings } from '../theme';
import { moveTrimHandle } from '../trim';
import type { EditorTool, ToolProps } from './types';

function Nudge({
  label,
  icon,
  onPress,
}: {
  label: string;
  icon: 'chevronLeft' | 'chevronRight';
  onPress: () => void;
}) {
  const theme = useMontraTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={4}
      style={({ pressed }) => [
        styles.nudge,
        { backgroundColor: theme.colors.track, opacity: pressed ? 0.6 : 1 },
      ]}
    >
      <Icon name={icon} size={20} color={theme.colors.text} />
    </Pressable>
  );
}

function TrimPanel({ editor, info, player }: ToolProps) {
  const strings = useStrings();
  const theme = useMontraTheme();
  const durationMs = info.durationMs;
  const trim = editor.project.clips[0].trim ?? { startMs: 0, endMs: durationMs };
  const frameMs = 1000 / (info.fps > 0 ? info.fps : 30);
  const speed = editor.project.clips[0].speed ?? 1;
  const minMs = Math.min((editor.constraints?.minDurationMs ?? 1000) * speed, durationMs);
  const max = editor.constraints?.maxDurationMs;
  const maxMs = max === undefined ? undefined : Math.min(max * speed, durationMs);
  const nudge = (handle: 'start' | 'end', frames: number) => {
    // Repeated taps can arrive before a re-render; nudge from the latest project.
    const latest = editor.getProject().clips[0].trim ?? { startMs: 0, endMs: durationMs };
    // Pixels equal milliseconds when width = duration.
    const next = moveTrimHandle(latest, handle, frames * frameMs, {
      durationMs,
      width: durationMs,
      minMs,
      maxMs,
    });
    editor.setTrim(next.startMs, next.endMs);
    player?.setPaused(true);
    player?.seek(handle === 'start' ? next.startMs : next.endMs, { exact: true });
  };
  const edge = (handle: 'start' | 'end', label: string, ms: number) => (
    <View style={styles.edge}>
      <Text style={[styles.caption, { color: theme.colors.textMuted, fontSize: theme.fontSize - 2 }]}>
        {label}
      </Text>
      <View style={styles.edgeRow}>
        <Nudge label={strings.frameEarlier(label)} icon="chevronLeft" onPress={() => nudge(handle, -1)} />
        <Text style={[styles.value, { color: theme.colors.text, fontSize: theme.fontSize + 1 }]}>
          {formatTime(ms, true)}
        </Text>
        <Nudge label={strings.frameLater(label)} icon="chevronRight" onPress={() => nudge(handle, 1)} />
      </View>
    </View>
  );
  return (
    <View style={styles.row}>
      {edge('start', strings.start, trim.startMs)}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={strings.playSelection}
        onPress={() => {
          player?.seek(trim.startMs, { exact: true });
          player?.setPaused(false);
        }}
        style={({ pressed }) => [
          styles.play,
          { backgroundColor: theme.colors.accent, opacity: pressed ? 0.7 : 1 },
        ]}
      >
        <Icon name="play" size={20} color={theme.colors.onAccent} />
      </Pressable>
      {edge('end', strings.end, trim.endMs)}
    </View>
  );
}

export const trimTool: EditorTool = {
  id: 'trim',
  label: 'Trim',
  icon: 'trim',
  kinds: ['video'],
  Panel: TrimPanel,
};

const styles = StyleSheet.create({
  // Start, end and the frame arrows sit where they are on the timeline, which runs left to right.
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', direction: 'ltr' },
  edge: { alignItems: 'center', gap: 6 },
  edgeRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  caption: { fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.5 },
  value: { minWidth: 52, textAlign: 'center', fontWeight: '600', fontVariant: ['tabular-nums'] },
  nudge: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  play: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    paddingLeft: 3,
  },
});
