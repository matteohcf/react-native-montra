import { engine } from './engine';
import type { Capabilities } from './specs/Engine.nitro';

let cached: Capabilities | undefined;

// Encoder support does not change while the app runs, and querying it is not free.
export function capabilities(): Capabilities {
  cached ??= engine.capabilities();
  return cached;
}
