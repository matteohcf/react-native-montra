import { isNeutralAdjust } from '@react-native-montra/core';
import { filterPresets, presetOf } from '../tools/presets';

describe('filterPresets', () => {
  it('starts with the neutral original, ids unique, values in -1..1', () => {
    expect(filterPresets[0]).toEqual({ id: 'original', adjust: {} });
    expect(new Set(filterPresets.map((p) => p.id)).size).toBe(filterPresets.length);
    for (const p of filterPresets)
      for (const v of Object.values(p.adjust)) expect(Math.abs(v)).toBeLessThanOrEqual(1);
    expect(filterPresets.slice(1).every((p) => !isNeutralAdjust(p.adjust))).toBe(true);
  });

  it('presetOf finds the preset matching the current values, undefined when hand-tuned', () => {
    expect(presetOf(undefined)).toBe('original');
    expect(presetOf({ saturation: -1 })).toBe('mono');
    expect(presetOf({ saturation: -1, brightness: 0.01 })).toBeUndefined();
  });
});
