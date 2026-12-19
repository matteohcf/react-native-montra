import { useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { cache, createImageProject, processImage, type Adjust } from '@react-native-montra/core';
import { createAdjustedRenderer } from './adjustedRenderer';

async function render(source: string, adjust: Adjust, maxDimension: number) {
  const project = createImageProject({ uri: source });
  project.clips[0].adjust = adjust;
  project.output = { maxDimension, format: 'auto' };
  return (await processImage(project)).uri;
}

// Android's Image ignores EXIF orientation outside these (a camera DNG shows sideways), so other images go through
// the export path even unadjusted.
export function viewerOrients(mimeType: string | undefined): boolean {
  return Platform.OS !== 'android' || /^image\/(jpeg|png|webp|gif|heic|heif)$/.test(mimeType ?? 'image/jpeg');
}

// The source with only `adjust` applied, rendered by the export path itself so preview and output agree.
// Shows the source until the first render lands; renders it stops showing are deleted.
// With `always`, nothing is shown until that render lands.
export function useAdjustedImage(
  uri: string,
  adjust: Adjust | undefined,
  maxDimension: number,
  always = false,
): string | undefined {
  const [shown, setShown] = useState<string | undefined>();
  const renderer = useRef<ReturnType<typeof createAdjustedRenderer> | undefined>(undefined);
  // Created per mount, so a StrictMode remount gets a live renderer.
  useEffect(() => {
    const r = createAdjustedRenderer({ render, remove: cache.remove, show: setShown });
    renderer.current = r;
    return () => {
      r.dispose();
      renderer.current = undefined;
      setShown(undefined);
    };
  }, []);
  const max = Math.max(1, Math.round(maxDimension));
  useEffect(() => {
    renderer.current?.update(uri, adjust, max, always);
  }, [uri, adjust, max, always]);
  return shown ?? (always ? undefined : uri);
}
