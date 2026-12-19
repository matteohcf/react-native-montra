import { useEffect, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { cache, createImageProject, frameAt, processImage, type Adjust } from '@react-native-montra/core';
import { Text } from '../text';
import { useMontraTheme, useStrings } from '../theme';
import { useAdjustedImage } from '../useAdjustedImage';
import type { Strings } from '../strings';
import { pickFilters } from './options';
import { presetOf, type FilterId } from './presets';
import type { EditorTool, ToolProps } from './types';

export type FiltersConfig = {
  // The filters offered, in this order; Original is always first. Default all.
  filters?: FilterId[];
};

const NAME: Record<FilterId, keyof Strings> = {
  original: 'filterOriginal',
  vivid: 'filterVivid',
  mono: 'filterMono',
  warm: 'filterWarm',
  cool: 'filterCool',
  fade: 'filterFade',
  drama: 'filterDrama',
};

const TILE = 64;

// A small frame of the media, rendered once, that every tile tints.
function useBase(uri: string, kind: 'video' | 'image', timeMs: number): string | undefined {
  const [base, setBase] = useState<string>();
  useEffect(() => {
    let live = true;
    let made: string | undefined;
    const size = TILE * 3;
    const job =
      kind === 'video'
        ? frameAt(uri, timeMs, { maxSize: size }).then((f) => f.uri)
        : processImage({
            ...createImageProject({ uri }),
            output: { maxDimension: size, format: 'jpeg' },
          }).then((r) => (made = r.uri));
    job.then((u) => live && setBase(u)).catch(() => {});
    return () => {
      live = false;
      job
        .then(() => {
          if (made) cache.remove(made).catch(() => {});
        })
        .catch(() => {});
    };
  }, [uri, kind, timeMs]);
  return base;
}

function TintedBase({ base, adjust }: { base: string; adjust: Adjust }) {
  const theme = useMontraTheme();
  const shown = useAdjustedImage(base, adjust, TILE * 3);
  return <Image source={{ uri: shown }} style={[styles.image, { borderRadius: theme.radius - 2 }]} />;
}

// Pressable and labelled even before (or without) its preview, so a filter can always be applied.
function Tile({
  base,
  adjust,
  label,
  selected,
  onPress,
}: {
  base?: string;
  adjust: Adjust;
  label: string;
  selected: boolean;
  onPress(): void;
}) {
  const theme = useMontraTheme();
  const color = selected ? theme.colors.accent : theme.colors.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [styles.tile, { opacity: pressed ? 0.6 : 1 }]}
    >
      <View
        style={[
          styles.thumb,
          { borderRadius: theme.radius, borderColor: selected ? theme.colors.accent : 'transparent' },
        ]}
      >
        {base ? (
          <TintedBase base={base} adjust={adjust} />
        ) : (
          <View
            style={[styles.image, { borderRadius: theme.radius - 2, backgroundColor: theme.colors.track }]}
          />
        )}
      </View>
      <Text numberOfLines={1} style={{ fontSize: theme.fontSize - 3, fontWeight: '600', color }}>
        {label}
      </Text>
    </Pressable>
  );
}

function FiltersPanel({
  editor,
  info,
  uri,
  presets,
}: ToolProps & { presets: ReturnType<typeof pickFilters> }) {
  const strings = useStrings();
  const clip = editor.project.clips[0];
  // The frame where the clip starts when the panel opens; later trims don't re-render the tiles.
  const [timeMs] = useState(clip.trim?.startMs ?? 0);
  const base = useBase(uri, info.kind, timeMs);
  const current = presetOf(clip.adjust);
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
      {presets.map((p) => (
        <Tile
          key={p.id}
          base={base}
          adjust={p.adjust}
          label={strings[NAME[p.id]] as string}
          selected={current === p.id}
          onPress={() => editor.setAdjust(p.adjust)}
        />
      ))}
    </ScrollView>
  );
}

export function createFiltersTool(config: FiltersConfig = {}): EditorTool {
  const presets = pickFilters(config.filters);
  return {
    id: 'filters',
    label: 'Filters',
    icon: 'filters',
    kinds: ['video', 'image'],
    Panel: (props) => <FiltersPanel {...props} presets={presets} />,
  };
}

export const filtersTool = createFiltersTool();

const styles = StyleSheet.create({
  row: { gap: 10, paddingHorizontal: 4 },
  tile: { width: TILE + 6, alignItems: 'center', gap: 6 },
  thumb: { width: TILE + 6, height: TILE + 6, borderWidth: 2, padding: 1 },
  image: { flex: 1 },
});
