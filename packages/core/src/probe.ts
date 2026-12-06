import { engine } from './engine';
import { fromNative } from './errors';
import type { MediaInfo } from './specs/Engine.nitro';

export type ProbeOptions = {
  // Allow downloading iCloud-only assets. Off by default: a probe should never start a large download silently.
  allowNetwork?: boolean;
};

export async function probe(uri: string, options: ProbeOptions = {}): Promise<MediaInfo> {
  try {
    return await engine.probe(uri, options.allowNetwork ?? false);
  } catch (e) {
    throw fromNative(e);
  }
}
