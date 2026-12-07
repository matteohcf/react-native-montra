import { useEffect, useState } from 'react';
import {
  probe,
  thumbnails as loadThumbnails,
  type MontraError,
  type Thumbnail,
} from '@react-native-montra/core';

export type ThumbnailsState = {
  // One slot per requested time, filled as thumbnails arrive.
  thumbnails: (Thumbnail | undefined)[];
  loading: boolean;
  error?: MontraError;
};

type Loaded = ThumbnailsState & { key: string };

// Evenly spaced thumbnails, streamed. Results of a previous uri are never shown, and nothing updates after unmount.
export function useThumbnails(
  uri: string,
  // Samples [startMs, startMs + durationMs); durationMs defaults to the source's length.
  options: { count: number; maxSize: number; durationMs?: number; startMs?: number },
): ThumbnailsState {
  const { count, maxSize, durationMs, startMs = 0 } = options;
  const key = `${uri}|${count}|${maxSize}|${durationMs ?? ''}|${startMs}`;
  const [state, setState] = useState<Loaded>(() => ({
    key,
    thumbnails: Array.from({ length: count }),
    loading: true,
  }));

  useEffect(() => {
    let live = true;
    const fresh = (): Loaded => ({ key, thumbnails: Array.from({ length: count }), loading: true });
    // The first update for a new key starts from an empty strip; `live` drops updates of a superseded key.
    const update = (change: (s: Loaded) => Loaded) =>
      live && setState((s) => change(s.key === key ? s : fresh()));
    (async () => {
      const duration = durationMs ?? (await probe(uri)).durationMs;
      const times = Array.from({ length: count }, (_, i) => Math.round(startMs + (i * duration) / count));
      const slot = new Map(times.map((t, i) => [t, i]));
      await loadThumbnails(uri, { timesMs: times, maxSize }, (thumbnail) =>
        update((s) => {
          const index = slot.get(Math.round(thumbnail.requestedTimeMs));
          if (index === undefined) return s;
          const next = [...s.thumbnails];
          next[index] = thumbnail;
          return { ...s, thumbnails: next };
        }),
      );
      update((s) => ({ ...s, loading: false }));
    })().catch((error: MontraError) => update((s) => ({ ...s, loading: false, error })));
    return () => {
      live = false;
    };
  }, [key, uri, count, maxSize, durationMs, startMs]);

  // Until the effect for a new key has run, report an empty strip rather than the old source's.
  if (state.key !== key) return { thumbnails: Array.from({ length: count }), loading: true };
  return state;
}
