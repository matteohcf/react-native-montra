import { createContext, useCallback, useContext, useMemo, type ReactNode } from 'react';
import { deviceLocale, locales, resolveLocale } from './locales';
import { mergeStrings, type StringOverrides, type Strings } from './strings';

export type Haptic = 'selection' | 'impact' | 'limit';

export type MontraTheme = {
  colors: {
    accent: string;
    handle: string;
    // Covers what is outside the trim or the crop.
    overlay: string;
    background: string;
    surface: string;
    text: string;
    textMuted: string;
    // Text and icons drawn on the accent color.
    onAccent: string;
    danger: string;
    // Background of the timeline and of inactive controls.
    track: string;
    // Behind the photo or video, where the media does not fill the stage.
    stage: string;
    // The two squares under media that can be transparent.
    checker: string;
    checkerAlt: string;
  };
  radius: number;
  // Preview, sheets and panels.
  radiusLarge: number;
  handleWidth: number;
  spacing: number;
  fontSize: number;
  // The most a system text size setting may enlarge Montra's text (maxFontSizeMultiplier); 0 removes the cap.
  maxFontScale: number;
  // Applied to every text; undefined keeps the system font.
  fontFamily?: string;
  // Montra imports no haptics library: apps pass one in (react-native-haptic-feedback, expo-haptics).
  haptics?: (kind: Haptic) => void;
  // The built-in language in use, a key of `locales`.
  locale: string;
  strings: Strings;
};

const initialLocale = resolveLocale(deviceLocale());

export const defaultTheme: MontraTheme = {
  colors: {
    accent: '#FFD60A',
    handle: '#FFD60A',
    overlay: 'rgba(0,0,0,0.6)',
    background: '#000000',
    surface: '#1C1C1E',
    text: '#FFFFFF',
    textMuted: '#8E8E93',
    onAccent: '#000000',
    danger: '#FF453A',
    track: '#2C2C2E',
    stage: '#000000',
    checker: '#3A3A3C',
    checkerAlt: '#5A5A5E',
  },
  radius: 8,
  radiusLarge: 14,
  handleWidth: 16,
  spacing: 12,
  fontSize: 14,
  maxFontScale: 1.3,
  locale: initialLocale,
  strings: locales[initialLocale]!,
};

// A light look, as overrides on defaultTheme: pass it as `theme`, or spread it and change a few tokens.
export const lightTheme: ThemeOverrides = {
  colors: {
    accent: '#007AFF',
    handle: '#007AFF',
    overlay: 'rgba(0,0,0,0.5)',
    background: '#FFFFFF',
    surface: '#F2F2F7',
    text: '#000000',
    textMuted: '#6C6C70',
    onAccent: '#FFFFFF',
    danger: '#FF3B30',
    track: '#E5E5EA',
    stage: '#F2F2F7',
    checker: '#FFFFFF',
    checkerAlt: '#E5E5EA',
  },
};

export type ThemeOverrides = Partial<Omit<MontraTheme, 'colors' | 'strings' | 'locale'>> & {
  colors?: Partial<MontraTheme['colors']>;
  // A BCP 47 tag ('it', 'pt-BR') or 'auto' for the device language. `strings` apply on top.
  locale?: string;
  strings?: StringOverrides;
};

const ThemeContext = createContext<MontraTheme>(defaultTheme);

// Overrides merge onto the parent theme, so nested providers can change a single token.
export function MontraThemeProvider({ theme, children }: { theme: ThemeOverrides; children: ReactNode }) {
  const parent = useContext(ThemeContext);
  const value = useMemo(() => mergeTheme(parent, theme), [parent, theme]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useMontraTheme(): MontraTheme {
  return useContext(ThemeContext);
}

export function mergeTheme(base: MontraTheme, overrides: ThemeOverrides = {}): MontraTheme {
  const locale =
    overrides.locale === undefined
      ? base.locale
      : resolveLocale(overrides.locale === 'auto' ? deviceLocale() : overrides.locale);
  return {
    ...base,
    ...overrides,
    colors: { ...base.colors, ...overrides.colors },
    locale,
    strings: mergeStrings(
      overrides.locale === undefined ? base.strings : locales[locale]!,
      overrides.strings,
    ),
  };
}

export function useHaptics(): (kind: Haptic) => void {
  const { haptics } = useMontraTheme();
  return useCallback((kind: Haptic) => haptics?.(kind), [haptics]);
}

export function useStrings(): Strings {
  return useMontraTheme().strings;
}
