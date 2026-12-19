import { pickAdjustKeys, pickFilters, pickFormats, pickSpeeds } from '../tools/options';

describe('tool options', () => {
  it('filters keep the given order after Original, which is always offered', () => {
    expect(pickFilters(['mono', 'vivid']).map((p) => p.id)).toEqual(['original', 'mono', 'vivid']);
    expect(pickFilters(['vivid', 'original', 'vivid']).map((p) => p.id)).toEqual(['original', 'vivid']);
    expect(pickFilters(undefined).length).toBe(7);
  });

  it('speeds stay in 0.25..4, sorted, always with 1x', () => {
    expect(pickSpeeds([2, 0.5])).toEqual([0.5, 1, 2]);
    expect(pickSpeeds([8, 0.1, NaN, 1.5, 1.5])).toEqual([1, 1.5]);
    expect(pickSpeeds(undefined)).toEqual([0.25, 0.5, 1, 1.5, 2, 4]);
  });

  it('adjust controls keep the given order; none or unknown fall back to all', () => {
    expect(pickAdjustKeys(['contrast', 'brightness'])).toEqual(['contrast', 'brightness']);
    expect(pickAdjustKeys([])).toEqual(['brightness', 'contrast', 'saturation', 'warmth']);
    expect(pickAdjustKeys(['bogus' as never])).toEqual(['brightness', 'contrast', 'saturation', 'warmth']);
  });

  it('formats are the requested ones the device can write, else all it can', () => {
    expect(pickFormats(['png', 'heic'], ['jpeg', 'png', 'webp'])).toEqual(['png']);
    expect(pickFormats(['heic'], ['jpeg', 'png'])).toEqual(['jpeg', 'png']);
    expect(pickFormats(undefined, ['jpeg', 'png'])).toEqual(['jpeg', 'png']);
  });
});
