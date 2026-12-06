import { Pressable, StyleSheet } from 'react-native';
import { Text } from '../text';
import { Icon } from '../icons';
import { useMontraTheme, useStrings } from '../theme';
import type { EditorTool, ToolProps } from './types';

function SoundPanel({ editor, info }: ToolProps) {
  const theme = useMontraTheme();
  const strings = useStrings();
  const muted = editor.project.audio.muted;
  if (!info.hasAudio)
    return (
      <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize, textAlign: 'center' }}>
        {strings.noSound}
      </Text>
    );
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={muted ? strings.unmute : strings.mute}
      accessibilityState={{ checked: !muted }}
      onPress={() => editor.setMuted(!muted)}
      style={({ pressed }) => [
        styles.toggle,
        { backgroundColor: muted ? theme.colors.track : theme.colors.accent, opacity: pressed ? 0.7 : 1 },
      ]}
    >
      <Icon name={muted ? 'mute' : 'sound'} color={muted ? theme.colors.text : theme.colors.onAccent} />
      <Text
        style={{
          color: muted ? theme.colors.text : theme.colors.onAccent,
          fontSize: theme.fontSize + 1,
          fontWeight: '600',
        }}
      >
        {muted ? strings.soundOff : strings.soundOn}
      </Text>
    </Pressable>
  );
}

export const soundTool: EditorTool = {
  id: 'sound',
  label: 'Sound',
  icon: 'sound',
  kinds: ['video'],
  Panel: SoundPanel,
};

const styles = StyleSheet.create({
  toggle: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 48,
    paddingHorizontal: 22,
    borderRadius: 24,
  },
});
