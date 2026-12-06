const mockConfigureCache = jest.fn(async () => {});
jest.mock('../engine', () => ({ engine: { configureCache: mockConfigureCache } }));

import { cache } from '../cache';
import { MontraError } from '../errors';

describe('cache.configure', () => {
  beforeEach(() => mockConfigureCache.mockClear());

  it('rejects invalid values', async () => {
    for (const bad of [0, -1, Number.NaN, Infinity]) {
      await expect(cache.configure({ maxBytes: bad })).rejects.toBeInstanceOf(MontraError);
      await expect(cache.configure({ maxAgeMs: bad })).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
    }
    await expect(cache.configure({ exportsMaxAgeMs: -1 })).rejects.toMatchObject({
      code: 'INVALID_ARGUMENT',
    });
    expect(mockConfigureCache).not.toHaveBeenCalled();
  });

  it('merges with defaults and earlier calls', async () => {
    await cache.configure({ maxBytes: 5_000_000 });
    expect(mockConfigureCache).toHaveBeenLastCalledWith({
      maxBytes: 5_000_000,
      maxAgeMs: 7 * 24 * 3600 * 1000,
      exportsMaxAgeMs: 0,
    });
    await cache.configure({ exportsMaxAgeMs: 60_000 });
    expect(mockConfigureCache).toHaveBeenLastCalledWith({
      maxBytes: 5_000_000,
      maxAgeMs: 7 * 24 * 3600 * 1000,
      exportsMaxAgeMs: 60_000,
    });
  });
});

describe('cache.remove', () => {
  it('forwards to native and maps errors', async () => {
    const engine = jest.requireMock('../engine').engine;
    engine.removeFile = jest.fn(async () => {});
    await cache.remove('file:///x/exports/a.jpg');
    expect(engine.removeFile).toHaveBeenCalledWith('file:///x/exports/a.jpg');
    engine.removeFile = jest.fn(async () => {
      throw new Error('montra/INVALID_ARGUMENT: outside the cache');
    });
    await expect(cache.remove('file:///etc/hosts')).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
  });
});
