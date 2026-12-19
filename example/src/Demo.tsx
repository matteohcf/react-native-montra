import { useEffect, useState, type ReactElement } from 'react';
import { Alert, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { ImageResult } from '@react-native-montra/core';
import {
  CarouselEditor,
  ImageCropper,
  ImageEditor,
  lightTheme,
  MontraThemeProvider,
  VideoEditor,
  type CarouselItemResult,
  type VideoEditorResult,
} from '@react-native-montra/ui';
import { customSlots, customTheme } from './CustomUI';
import { ensureFixture } from './fixtures';
import { Gallery, type GalleryPick } from './Gallery';

type Result = {
  title: string;
  width: number;
  height: number;
  fileSize: number;
  durationMs?: number;
  preview?: string;
};
type Done = (value: ImageResult | VideoEditorResult | CarouselItemResult[]) => void;
type Recipe = {
  title: string;
  subtitle: string;
  fixture: string;
  // More sources after `fixture`, for multi-item recipes.
  more?: string[];
  render(uri: string, done: Done, cancel: () => void, more: string[]): ReactElement;
};

// One screen per recipe in docs/guides/recipes.md. Fixtures come from the fixture server that
// scripts/native-test.sh starts: `node scripts/fixture-server.mjs fixtures/generated 8099`.
export const RECIPES = {
  video: {
    title: 'Video editor',
    subtitle: 'Every tool, default theme',
    fixture: 'h264_1080p30_10s.mp4',
    render: (uri, done, cancel) => <VideoEditor source={uri} onDone={done} onCancel={cancel} />,
  },
  post: {
    title: 'Post video',
    subtitle: 'Max 30 s, social ratios, Italian',
    fixture: 'h264_360p_10min.mp4',
    render: (uri, done, cancel) => (
      <VideoEditor
        source={uri}
        maxDurationMs={30_000}
        crop={{
          aspectRatios: [{ value: undefined }, { label: '4:5', value: 4 / 5 }, { label: '1:1', value: 1 }],
        }}
        exportOptions={{ maxDimension: 1920, videoBitrate: 4_500_000 }}
        theme={{ locale: 'it' }}
        onDone={done}
        onCancel={cancel}
      />
    ),
  },
  story: {
    title: 'Story clip',
    subtitle: '9:16 locked, max 60 s, under 15 MB',
    fixture: 'h264_1080p30_10s.mp4',
    render: (uri, done, cancel) => (
      <VideoEditor
        source={uri}
        maxDurationMs={60_000}
        crop={{ aspect: 9 / 16 }}
        exportOptions={{ maxDimension: 1920, maxFileSize: 15_000_000 }}
        onDone={done}
        onCancel={cancel}
      />
    ),
  },
  avatar: {
    title: 'Profile photo',
    subtitle: 'Circle, 1024 px JPEG',
    fixture: 'img_quadrants_1200x800.jpg',
    render: (uri, done, cancel) => (
      <ImageCropper
        source={uri}
        shape="circle"
        output={{ maxDimension: 1024, format: 'jpeg', quality: 0.85 }}
        onDone={done}
        onCancel={cancel}
      />
    ),
  },
  logo: {
    title: 'Club logo',
    subtitle: 'Square 400 px, keeps transparency, light theme',
    fixture: 'img_alpha_400x400.png',
    render: (uri, done, cancel) => (
      <ImageCropper
        source={uri}
        output={{ size: { width: 400, height: 400 }, format: 'auto' }}
        theme={lightTheme}
        onDone={done}
        onCancel={cancel}
      />
    ),
  },
  banner: {
    title: 'Banner',
    subtitle: '1500 × 500',
    fixture: 'img_quadrants_1200x800.jpg',
    render: (uri, done, cancel) => (
      <ImageCropper
        source={uri}
        output={{ size: { width: 1500, height: 500 } }}
        onDone={done}
        onCancel={cancel}
      />
    ),
  },
  document: {
    title: 'Document photo',
    subtitle: 'Free crop, 2000 px',
    fixture: 'img_quadrants_exif6.jpg',
    render: (uri, done, cancel) => (
      <ImageCropper source={uri} output={{ maxDimension: 2000 }} onDone={done} onCancel={cancel} />
    ),
  },
  image: {
    title: 'Photo editor',
    subtitle: 'Crop, rotate, format',
    fixture: 'img_quadrants_1200x800.jpg',
    render: (uri, done, cancel) => <ImageEditor source={uri} onDone={done} onCancel={cancel} />,
  },
  custom: {
    title: 'Custom UI',
    subtitle: 'Own header, font, light look, round tools',
    fixture: 'h264_1080p30_10s.mp4',
    render: (uri, done, cancel) => (
      <VideoEditor
        source={uri}
        theme={customTheme}
        slots={customSlots}
        saveLabel="Next"
        onDone={done}
        onCancel={cancel}
      />
    ),
  },
  carousel: {
    title: 'Post carousel',
    subtitle: 'Photos and videos in one post, 4:5',
    fixture: 'h264_1080p30_10s.mp4',
    more: ['img_quadrants_1200x800.jpg', 'quadrants_1280x720_3s.mp4', 'img_alpha_400x400.png'],
    render: (uri, done, cancel, more) => (
      <CarouselEditor
        sources={[uri, ...more]}
        crop={{ aspect: 4 / 5 }}
        video={{ maxDurationMs: 30_000, exportOptions: { maxDimension: 1080 } }}
        image={{ output: { maxDimension: 1080 } }}
        onDone={done}
        onCancel={cancel}
      />
    ),
  },
} satisfies Record<string, Recipe>;

export type DemoRoute = 'home' | keyof typeof RECIPES;

// MONTRA_DEMO: the example app's screens. Harness tests mount it directly with an initial route.
const LANGUAGES = ['auto', 'it', 'ar', 'ja'] as const;
const RTL = ['ar', 'he'];

export function Demo({ initialRoute = 'home' }: { initialRoute?: DemoRoute }) {
  const [language, setLanguage] = useState<(typeof LANGUAGES)[number]>('auto');
  const [route, setRoute] = useState<{ name: DemoRoute; uri?: string; more?: string[] }>({
    name: initialRoute,
  });
  const [result, setResult] = useState<Result | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [gallery, setGallery] = useState<{ pick?: GalleryPick }>();
  const recipe: Recipe | undefined = route.name === 'home' ? undefined : RECIPES[route.name];

  useEffect(() => {
    if (!recipe || route.uri) return;
    const name = route.name;
    let live = true;
    Promise.all([recipe.fixture, ...(recipe.more ?? [])].map(ensureFixture)).then(
      ([uri, ...more]) => live && setRoute({ name, uri, more }),
      (e: Error) => live && setError(`Fixture server not reachable: ${e.message}`),
    );
    return () => {
      live = false;
    };
  }, [recipe, route]);

  const home = () => setRoute({ name: 'home' });

  if (gallery) {
    const pick = gallery.pick;
    if (!pick)
      return <Gallery onPick={(p) => setGallery({ pick: p })} onBack={() => setGallery(undefined)} />;
    const back = () => setGallery({});
    const done = (value: ImageResult | VideoEditorResult) => {
      setResult({
        title: `Gallery ${pick.kind}`,
        width: value.width,
        height: value.height,
        fileSize: value.fileSize,
        durationMs: 'durationMs' in value ? value.durationMs : undefined,
        preview: 'format' in value ? value.uri : value.cover?.uri,
      });
      setGallery(undefined);
    };
    return (
      <View style={[styles.editor, { direction: RTL.includes(language) ? 'rtl' : undefined }]}>
        <MontraThemeProvider theme={{ locale: language }}>
          {pick.kind === 'video' ? (
            <VideoEditor
              source={pick.uri}
              onDone={done}
              onCancel={back}
              onError={(e) => Alert.alert('Editor error', e.message)}
            />
          ) : (
            <ImageEditor
              source={pick.uri}
              onDone={done}
              onCancel={back}
              onError={(e) => Alert.alert('Editor error', e.message)}
            />
          )}
        </MontraThemeProvider>
      </View>
    );
  }

  if (recipe && route.uri)
    return (
      <View style={[styles.editor, { direction: RTL.includes(language) ? 'rtl' : undefined }]}>
        <MontraThemeProvider theme={{ locale: language }}>
          {recipe.render(
            route.uri,
            (output) => {
              const value = Array.isArray(output) ? output[0]! : output;
              const cover = 'cover' in value ? value.cover?.uri : undefined;
              setResult({
                title: Array.isArray(output) ? `${recipe.title} (${output.length} items)` : recipe.title,
                width: value.width,
                height: value.height,
                fileSize: value.fileSize,
                durationMs: 'durationMs' in value ? value.durationMs : undefined,
                preview: 'format' in value ? value.uri : cover,
              });
              home();
            },
            home,
            route.more ?? [],
          )}
        </MontraThemeProvider>
      </View>
    );

  return (
    <ScrollView style={styles.home} contentContainerStyle={styles.content}>
      <Text style={styles.title}>Montra</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Language"
        onPress={() => setLanguage(LANGUAGES[(LANGUAGES.indexOf(language) + 1) % LANGUAGES.length]!)}
        style={({ pressed }) => [styles.button, { opacity: pressed ? 0.7 : 1 }]}
      >
        <Text style={styles.buttonText}>Language: {language}</Text>
        <Text style={styles.subtitle}>Tap to switch: auto (device), it, ar (right to left), ja</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Gallery"
        onPress={() => {
          setError(undefined);
          setGallery({});
        }}
        style={({ pressed }) => [styles.button, { opacity: pressed ? 0.7 : 1 }]}
      >
        <Text style={styles.buttonText}>Gallery</Text>
        <Text style={styles.subtitle}>Latest library photos and videos, every tool</Text>
      </Pressable>
      {(Object.keys(RECIPES) as (keyof typeof RECIPES)[]).map((name) => (
        <Pressable
          key={name}
          accessibilityRole="button"
          accessibilityLabel={RECIPES[name].title}
          onPress={() => {
            setError(undefined);
            setRoute({ name });
          }}
          style={({ pressed }) => [styles.button, { opacity: pressed ? 0.7 : 1 }]}
        >
          <Text style={styles.buttonText}>{RECIPES[name].title}</Text>
          <Text style={styles.subtitle}>{RECIPES[name].subtitle}</Text>
        </Pressable>
      ))}
      {error && <Text style={styles.error}>{error}</Text>}
      {result && (
        <View style={styles.result}>
          <Text style={styles.text}>
            {result.title} · {result.width}×{result.height} · {Math.round(result.fileSize / 1024)} KB
            {result.durationMs !== undefined && ` · ${(result.durationMs / 1000).toFixed(2)} s`}
          </Text>
          {result.preview && (
            <Image source={{ uri: result.preview }} style={styles.preview} resizeMode="contain" />
          )}
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  home: { flex: 1, backgroundColor: '#000' },
  editor: { flex: 1 },
  // Android draws edge to edge: keep the last result above the navigation bar.
  content: { padding: 24, paddingTop: 72, paddingBottom: 96, gap: 12 },
  title: { color: '#fff', fontSize: 32, fontWeight: '700', marginBottom: 12 },
  button: {
    backgroundColor: '#1C1C1E',
    borderRadius: 14,
    paddingHorizontal: 18,
    paddingVertical: 14,
    gap: 2,
  },
  buttonText: { color: '#fff', fontSize: 17, fontWeight: '600' },
  subtitle: { color: '#8E8E93', fontSize: 13 },
  error: { color: '#FF453A' },
  result: { gap: 8, marginTop: 8 },
  text: { color: '#8E8E93' },
  // Mid gray, so a transparent logo shows its alpha.
  preview: { height: 200, backgroundColor: '#3A3A3C', borderRadius: 12 },
});
