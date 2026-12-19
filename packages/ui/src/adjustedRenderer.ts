import { isNeutralAdjust, type Adjust } from '@react-native-montra/core';
import { latestOnly } from './latest';

type Options = {
  render(source: string, adjust: Adjust, maxDimension: number): Promise<string>;
  remove(uri: string): Promise<void>;
  // undefined: show the source itself.
  show(uri: string | undefined): void;
};

// Keeps one adjusted render of a source on screen: one render in flight, the newest wins,
// and every render it no longer shows is deleted.
export function createAdjustedRenderer({ render, remove, show }: Options) {
  let current: string | undefined;
  let source: string | undefined;
  let disposed = false;
  const drop = (uri: string | undefined) => {
    if (uri) remove(uri).catch(() => {});
  };
  const run = latestOnly(
    (a: { source: string; adjust: Adjust; max: number }) => render(a.source, a.adjust, a.max),
    (uri) => {
      drop(current);
      current = uri;
      show(uri);
    },
    undefined,
    drop,
  );
  const clear = () => {
    run.stale();
    drop(current);
    current = undefined;
    show(undefined);
  };

  return {
    // always: render even a neutral adjust, for a source the platform viewer shows wrong (see useAdjustedImage).
    update(nextSource: string, adjust: Adjust | undefined, maxDimension: number, always = false) {
      if (disposed) return;
      if (nextSource !== source && current) clear();
      source = nextSource;
      if (isNeutralAdjust(adjust) && !always) {
        if (current) clear();
        else run.stale();
        return;
      }
      run({ source: nextSource, adjust: adjust ?? {}, max: maxDimension });
    },
    dispose() {
      disposed = true;
      run.cancel();
      drop(current);
      current = undefined;
    },
  };
}
