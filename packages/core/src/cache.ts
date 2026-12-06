import { engine } from './engine';
import { fromNative, MontraError } from './errors';
import type { CacheConfig, CacheScope, CacheSize } from './specs/Engine.nitro';

const DAY_MS = 24 * 3600 * 1000;
let config: CacheConfig = { maxBytes: 100 * 1024 * 1024, maxAgeMs: 7 * DAY_MS, exportsMaxAgeMs: 0 };

const native = async <T>(call: () => Promise<T>): Promise<T> => {
  try {
    return await call();
  } catch (e) {
    throw fromNative(e);
  }
};

export const cache = {
  size(): Promise<CacheSize> {
    return native(() => engine.cacheSize());
  },

  clear(scope: CacheScope = 'all'): Promise<void> {
    return native(() => engine.clearCache(scope));
  },

  // Deletes one file Montra wrote (an export, a thumbnail); URIs outside the cache are refused.
  remove(uri: string): Promise<void> {
    return native(() => engine.removeFile(uri));
  },

  // Merges with the defaults (100 MB, 7 days, exports kept) and earlier calls, then applies the limits now.
  async configure(options: Partial<CacheConfig>): Promise<void> {
    const { maxBytes, maxAgeMs, exportsMaxAgeMs } = options;
    for (const [name, value] of Object.entries({ maxBytes, maxAgeMs })) {
      if (value !== undefined && !(Number.isFinite(value) && value > 0))
        throw new MontraError('INVALID_ARGUMENT', `${name} must be a finite number > 0`);
    }
    if (exportsMaxAgeMs !== undefined && !(Number.isFinite(exportsMaxAgeMs) && exportsMaxAgeMs >= 0))
      throw new MontraError('INVALID_ARGUMENT', 'exportsMaxAgeMs must be a finite number >= 0');
    const next = {
      ...config,
      ...Object.fromEntries(Object.entries(options).filter(([, v]) => v !== undefined)),
    };
    await native(() => engine.configureCache(next));
    config = next;
  },
};
