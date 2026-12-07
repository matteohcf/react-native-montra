import { useCallback, useRef, useState, useSyncExternalStore } from 'react';
import type { MediaPreviewHandle } from '@react-native-montra/core';

// The playback position, kept outside React state so time updates re-render only the components that read it.
export type PlaybackTime = {
  get(): number;
  subscribe(listener: () => void): () => void;
};

export type PreviewSync = {
  previewRef: React.RefObject<MediaPreviewHandle | null>;
  time: PlaybackTime;
  onTimeUpdate: (timeMs: number) => void;
  // Coalesces: while a seek runs, only the latest request is kept and issued next.
  seek: (timeMs: number, options?: { exact?: boolean }) => void;
};

export function usePlaybackTime(time: PlaybackTime): number {
  return useSyncExternalStore(time.subscribe, time.get);
}

function createPlaybackTime(): PlaybackTime & { set(timeMs: number): void } {
  let value = 0;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set: (timeMs) => {
      if (timeMs === value) return;
      value = timeMs;
      listeners.forEach((l) => l());
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

// Connects a <MediaPreview> to scrubbing controls: fast seeks while dragging, an exact one at the end.
export function usePreviewSync(): PreviewSync {
  const previewRef = useRef<MediaPreviewHandle | null>(null);
  const [time] = useState(createPlaybackTime);
  const pending = useRef<{ timeMs: number; exact: boolean } | undefined>(undefined);
  const busy = useRef(false);

  const pump = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    while (pending.current) {
      const next = pending.current;
      pending.current = undefined;
      time.set(next.timeMs);
      await previewRef.current?.seek(next.timeMs, { exact: next.exact }).catch(() => {});
    }
    busy.current = false;
  }, [time]);

  const seek = useCallback(
    (timeMs: number, options?: { exact?: boolean }) => {
      pending.current = { timeMs, exact: options?.exact ?? false };
      void pump();
    },
    [pump],
  );

  return { previewRef, time, onTimeUpdate: time.set, seek };
}
