import type { Adjust, ImageFormat } from '@react-native-montra/core';
import { filterPresets, type FilterId } from './presets';

export const ADJUST_KEYS: (keyof Adjust)[] = ['brightness', 'contrast', 'saturation', 'warmth'];
export const DEFAULT_SPEEDS = [0.25, 0.5, 1, 1.5, 2, 4];

// Original stays first so a filter can always be undone from the panel.
export function pickFilters(ids?: FilterId[]): typeof filterPresets {
  if (!ids) return filterPresets;
  const wanted = new Set<FilterId>(['original', ...ids]);
  const byId = new Map(filterPresets.map((p) => [p.id, p]));
  return [...wanted].flatMap((id) => byId.get(id) ?? []);
}

// 1x is always offered so the speed can be reset; the export only supports 0.25..4.
export function pickSpeeds(speeds?: number[]): number[] {
  if (!speeds) return DEFAULT_SPEEDS;
  const valid = speeds.filter((s) => Number.isFinite(s) && s >= 0.25 && s <= 4);
  return [...new Set([1, ...valid])].sort((a, b) => a - b);
}

export function pickAdjustKeys(keys?: (keyof Adjust)[]): (keyof Adjust)[] {
  const valid = [...new Set(keys ?? [])].filter((k) => ADJUST_KEYS.includes(k));
  return valid.length ? valid : ADJUST_KEYS;
}

export function pickFormats(requested: ImageFormat[] | undefined, available: ImageFormat[]): ImageFormat[] {
  const valid = available.filter((f) => requested?.includes(f));
  return valid.length ? valid : available;
}
