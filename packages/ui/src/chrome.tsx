import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Text } from './text';
import { useInsets } from './insets';
import {
  fromNative,
  probe,
  type MediaInfo,
  type MediaSource,
  type MontraError,
} from '@react-native-montra/core';
import { IconButton } from './EditorShell';
import { useMontraTheme, useStrings } from './theme';

// Pieces shared by VideoEditor and ImageEditor.

function useSourceInfo(source: string | MediaSource): {
  uri: string;
  info: MediaInfo | undefined;
  error: MontraError | undefined;
} {
  const uri = typeof source === 'string' ? source : source.uri;
  const given = typeof source === 'string' ? undefined : source.info;
  const [probed, setProbed] = useState<{ uri: string; info?: MediaInfo; error?: MontraError }>();
  useEffect(() => {
    if (given) return;
    let live = true;
    probe(uri).then(
      (info) => live && setProbed({ uri, info }),
      (e) => live && setProbed({ uri, error: fromNative(e) }),
    );
    return () => {
      live = false;
    };
  }, [uri, given]);
  const current = probed?.uri === uri ? probed : undefined;
  return { uri, info: given ?? current?.info, error: given ? undefined : current?.error };
}

// Probes the source and renders `children` once it is the expected kind; until then a loading or error screen.
export function SourceGate({
  source,
  kind,
  onCancel,
  onError,
  style,
  children,
}: {
  source: string | MediaSource;
  kind: 'video' | 'image';
  onCancel?: () => void;
  // The probe failed: missing, unreadable or unsupported file.
  onError?: (error: MontraError) => void;
  style?: StyleProp<ViewStyle>;
  children: (uri: string, info: MediaInfo) => ReactNode;
}) {
  const strings = useStrings();
  const { uri, info, error } = useSourceInfo(source);
  useEffect(() => {
    if (error) onError?.(error);
    // Once per failure; a new onError identity must not report it again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [error]);
  if (info?.kind === kind) return <>{children(uri, info)}</>;
  const text = error
    ? strings.openError
    : info
      ? kind === 'video'
        ? strings.notVideo
        : strings.notImage
      : undefined;
  return <StatusScreen text={text} onCancel={onCancel} style={style} />;
}

// Loading spinner, or a message when `text` is set, under a bar with the cancel button.
export function StatusScreen({
  text,
  onCancel,
  style,
}: {
  text?: string;
  onCancel?: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  const theme = useMontraTheme();
  const strings = useStrings();
  const insets = useInsets();
  return (
    <View
      style={[
        styles.screen,
        { backgroundColor: theme.colors.background, paddingTop: insets.top, paddingBottom: insets.bottom },
        style,
      ]}
    >
      <View style={[styles.bar, { paddingHorizontal: theme.spacing }]}>
        {onCancel && <IconButton icon="close" label={strings.cancel} onPress={onCancel} />}
      </View>
      <View style={styles.message}>
        {text === undefined ? (
          <ActivityIndicator color={theme.colors.textMuted} accessibilityLabel={strings.loading} />
        ) : (
          <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize, textAlign: 'center' }}>
            {text}
          </Text>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  bar: { height: 52, flexDirection: 'row', alignItems: 'center' },
  message: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
});
