import { useEffect, useRef, useState } from 'react';
import { cache, createImageProject, processImage, type Adjust } from '@react-native-montra/core';
import { createAdjustedRenderer } from './adjustedRenderer';

async function render(source: string, adjust: Adjust, maxDimension: number) {
  const project = createImageProject({ uri: source });
  project.clips[0].adjust = adjust;
  project.output = { maxDimension, format: 'auto' };
  return (await processImage(project)).uri;
}

// The source with only `adjust` applied, rendered by the export path itself so preview and output agree.
// Shows the source until the first render lands; renders it stops showing are deleted.
export function useAdjustedImage(uri: string, adjust: Adjust | undefined, maxDimension: number): string {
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
    renderer.current?.update(uri, adjust, max);
  }, [uri, adjust, max]);
  return shown ?? uri;
}
