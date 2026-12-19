import { useEffect, useState } from 'react';
import {
  FlatList,
  Image,
  PermissionsAndroid,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { CameraRoll, type PhotoIdentifier } from '@react-native-camera-roll/camera-roll';

export type GalleryPick = { uri: string; kind: 'video' | 'image' };

async function ensurePermission() {
  if (Platform.OS !== 'android') return true;
  const wanted =
    Number(Platform.Version) >= 33
      ? [PermissionsAndroid.PERMISSIONS.READ_MEDIA_IMAGES, PermissionsAndroid.PERMISSIONS.READ_MEDIA_VIDEO]
      : [PermissionsAndroid.PERMISSIONS.READ_EXTERNAL_STORAGE];
  const result = await PermissionsAndroid.requestMultiple(wanted);
  return wanted.every((p) => result[p] === PermissionsAndroid.RESULTS.GRANTED);
}

// Latest library items, to try the editors on real camera media.
export function Gallery({ onPick, onBack }: { onPick(pick: GalleryPick): void; onBack(): void }) {
  const [items, setItems] = useState<PhotoIdentifier[]>([]);
  const [error, setError] = useState<string>();

  useEffect(() => {
    ensurePermission()
      .then((ok) => {
        if (!ok) throw new Error('Permission denied');
        return CameraRoll.getPhotos({
          first: 40,
          assetType: 'All',
          include: ['playableDuration', 'filename'],
        });
      })
      .then(
        (page) => setItems(page.edges),
        (e: Error) => setError(e.message),
      );
  }, []);

  return (
    <View style={styles.root}>
      <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onBack} style={styles.back}>
        <Text style={styles.backText}>‹ Back</Text>
      </Pressable>
      {error && <Text style={styles.error}>{error}</Text>}
      <FlatList
        data={items}
        numColumns={3}
        keyExtractor={(item) => item.node.image.uri}
        renderItem={({ item, index }) => {
          const kind = item.node.type.startsWith('video') ? 'video' : 'image';
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Gallery item ${index + 1} ${kind} ${item.node.image.filename ?? ''}`}
              onPress={() => onPick({ uri: item.node.image.uri, kind })}
              style={styles.tile}
            >
              <Image source={{ uri: item.node.image.uri }} style={styles.thumb} />
              {kind === 'video' && (
                <Text style={styles.badge}>{Math.round(item.node.image.playableDuration ?? 0)}s</Text>
              )}
            </Pressable>
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000', paddingTop: 56 },
  back: { padding: 16 },
  backText: { color: '#fff', fontSize: 17 },
  error: { color: '#FF453A', padding: 16 },
  tile: { flex: 1 / 3, aspectRatio: 1, padding: 1 },
  thumb: { flex: 1, backgroundColor: '#1C1C1E' },
  badge: { position: 'absolute', right: 6, bottom: 4, color: '#fff', fontSize: 12, fontWeight: '600' },
});
