import { deviceLocale, resolveLocale } from '../locales';
import { defaultTheme, lightTheme, mergeTheme } from '../theme';

describe('theme', () => {
  it('checkerboard follows the theme: dark by default, light in lightTheme', () => {
    expect([defaultTheme.colors.checker, defaultTheme.colors.checkerAlt]).toEqual(['#3A3A3C', '#5A5A5E']);
    const light = mergeTheme(defaultTheme, lightTheme);
    expect([light.colors.checker, light.colors.checkerAlt]).toEqual(['#FFFFFF', '#E5E5EA']);
  });

  it('defines the 2.0 tokens', () => {
    expect(defaultTheme.colors.onAccent).toBeDefined();
    expect(defaultTheme.colors.track).toBeDefined();
    expect(defaultTheme.colors.danger).toBeDefined();
    expect(defaultTheme.radiusLarge).toBeGreaterThan(defaultTheme.radius);
  });

  it('mergeTheme keeps haptics and single color overrides', () => {
    const haptics = jest.fn();
    const merged = mergeTheme(defaultTheme, { haptics, colors: { accent: '#0A84FF' } });
    expect(merged.haptics).toBe(haptics);
    expect(merged.colors.accent).toBe('#0A84FF');
    expect(merged.colors.onAccent).toBe(defaultTheme.colors.onAccent);
  });

  it('caps text growth so the controls keep their layout, and an app can change the cap', () => {
    expect(defaultTheme.maxFontScale).toBe(1.3);
    expect(mergeTheme(defaultTheme, { maxFontScale: 2 }).maxFontScale).toBe(2);
  });

  it('theme: locale picks a pack', () => {
    const it_ = mergeTheme(defaultTheme, { locale: 'it' });
    expect(it_.locale).toBe('it');
    expect(it_.strings.save).toBe('Salva');
  });

  it('theme: strings override the auto locale', () => {
    const device = mergeTheme(defaultTheme, { locale: 'de-DE' });
    const app = mergeTheme(device, { strings: { save: 'X' } });
    expect(app.strings.save).toBe('X');
    expect(app.strings.cancel).toBe('Abbrechen');
  });

  it('theme: locale and strings together', () => {
    const t = mergeTheme(defaultTheme, { locale: 'fr', strings: { tools: { trim: 'Couper' } } });
    expect(t.strings.tools.trim).toBe('Couper');
    expect(t.strings.tools.crop).toBe(mergeTheme(defaultTheme, { locale: 'fr' }).strings.tools.crop);
  });

  it('theme: unknown locale is English', () => {
    const t = mergeTheme(defaultTheme, { locale: 'xx-YY' });
    expect(t.locale).toBe('en');
    expect(t.strings.save).toBe('Save');
  });

  it('theme: default follows the device', () => {
    expect(defaultTheme.locale).toBe(resolveLocale(deviceLocale()));
  });
});
