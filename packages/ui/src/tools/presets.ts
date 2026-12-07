import type { Adjust } from '@react-native-montra/core';

export type FilterId = 'original' | 'vivid' | 'mono' | 'warm' | 'cool' | 'fade' | 'drama';

// Filters are named adjust values, so the Adjust tool can fine-tune them and export needs nothing new.
export const filterPresets: { id: FilterId; adjust: Adjust }[] = [
  { id: 'original', adjust: {} },
  { id: 'vivid', adjust: { saturation: 0.35, contrast: 0.12 } },
  { id: 'mono', adjust: { saturation: -1 } },
  { id: 'warm', adjust: { warmth: 0.5, saturation: 0.1 } },
  { id: 'cool', adjust: { warmth: -0.5 } },
  { id: 'fade', adjust: { contrast: -0.3, brightness: 0.08, saturation: -0.25 } },
  { id: 'drama', adjust: { contrast: 0.35, saturation: -0.2, brightness: -0.06 } },
];

const KEYS: (keyof Adjust)[] = ['brightness', 'contrast', 'saturation', 'warmth'];

// The preset the values match, undefined once tuned by hand.
export function presetOf(adjust: Adjust | undefined): FilterId | undefined {
  const same = (a: Adjust) => KEYS.every((k) => Math.abs((a[k] ?? 0) - (adjust?.[k] ?? 0)) < 1e-6);
  return filterPresets.find((p) => same(p.adjust))?.id;
}
