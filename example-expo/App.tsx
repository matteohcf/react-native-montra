import { Asset } from 'expo-asset';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { VideoEditor } from '@react-native-montra/ui';
import clip from './assets/clip.mp4';
import photo from './assets/photo.jpg';
import { runSmoke } from './smoke';

async function localUri(module: number): Promise<string> {
  const [asset] = await Asset.loadAsync(module);
  if (!asset.localUri) throw new Error('asset has no local file');
  return asset.localUri;
}

export default function App() {
  const [video, setVideo] = useState<string>();
  const [status, setStatus] = useState('Running smoke…');

  useEffect(() => {
    (async () => {
      const [v, i] = await Promise.all([localUri(clip), localUri(photo)]);
      const line = await runSmoke(v, i);
      console.log(line);
      setStatus(line);
      setVideo(v);
    })().catch((e) => {
      const line = `MONTRA_SMOKE fail SETUP ${String(e)}`;
      console.log(line);
      setStatus(line);
    });
  }, []);

  return (
    <SafeAreaProvider>
      <GestureHandlerRootView style={styles.fill}>
        <View style={styles.status}>
          <Text style={styles.text}>{status}</Text>
        </View>
        {video && (
          <VideoEditor source={video} onDone={(r) => console.log('MONTRA_DONE', r.uri)} style={styles.fill} />
        )}
      </GestureHandlerRootView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: '#000' },
  status: { paddingTop: 60, paddingHorizontal: 16, backgroundColor: '#000' },
  text: { color: '#fff', fontSize: 12 },
});
