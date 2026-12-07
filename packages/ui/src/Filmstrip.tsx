import { useEffect, type ReactNode } from 'react';
import { Image, PixelRatio, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import type { Thumbnail } from '@react-native-montra/core';
import { useMontraTheme } from './theme';
import { useThumbnails } from './useThumbnails';

export type FilmstripProps = {
  uri: string;
  count: number;
  height: number;
  // Skips a probe when known.
  durationMs?: number;
  // First sampled time; with durationMs, the strip shows a window of the source.
  startMs?: number;
  style?: StyleProp<ViewStyle>;
  renderThumbnail?: (thumbnail: Thumbnail | undefined, index: number) => ReactNode;
  // Number of thumbnails loaded so far.
  onLoad?: (loaded: number) => void;
};

export function Filmstrip({
  uri,
  count,
  height,
  durationMs,
  startMs,
  style,
  renderThumbnail,
  onLoad,
}: FilmstripProps) {
  const theme = useMontraTheme();
  const maxSize = Math.round(height * PixelRatio.get() * 1.8);
  const { thumbnails } = useThumbnails(uri, { count, maxSize, durationMs, startMs });
  const loaded = thumbnails.filter(Boolean).length;

  useEffect(() => {
    onLoad?.(loaded);
  }, [loaded, onLoad]);

  return (
    <View style={[styles.row, { height, backgroundColor: theme.colors.surface }, style]} pointerEvents="none">
      {thumbnails.map((thumbnail, index) => (
        <View key={index} style={styles.cell}>
          {renderThumbnail
            ? renderThumbnail(thumbnail, index)
            : thumbnail && (
                <Image source={{ uri: thumbnail.uri }} style={StyleSheet.absoluteFill} resizeMode="cover" />
              )}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  // Time runs left to right in every layout direction.
  row: { flexDirection: 'row', direction: 'ltr', overflow: 'hidden' },
  cell: { flex: 1, overflow: 'hidden' },
});
