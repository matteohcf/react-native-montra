import { deviceLocale, locales, resolveLocale, stringsFor } from '../locales';
import { defaultStrings } from '../strings';

const TAGS = [
  'en',
  'it',
  'es',
  'fr',
  'de',
  'pt',
  'nl',
  'pl',
  'tr',
  'ja',
  'ko',
  'zh-Hans',
  'zh-Hant',
  'ar',
  'he',
  'hi',
  'ru',
  'uk',
  'sv',
  'da',
  'nb',
  'fi',
  'cs',
  'el',
  'ro',
  'hu',
  'id',
  'th',
  'vi',
];

describe('locales', () => {
  it('ships every built-in language', () => {
    expect(Object.keys(locales).sort()).toEqual([...TAGS].sort());
  });

  it.each([
    ['it-IT', 'it'],
    ['pt-BR', 'pt'],
    ['es-419', 'es'],
    ['zh-Hant-TW', 'zh-Hant'],
    ['zh-TW', 'zh-Hant'],
    ['zh-HK', 'zh-Hant'],
    ['zh-MO', 'zh-Hant'],
    ['zh-CN', 'zh-Hans'],
    ['zh-Hans-SG', 'zh-Hans'],
    ['zh', 'zh-Hans'],
    ['nn', 'nb'],
    ['no', 'nb'],
    ['nb-NO', 'nb'],
    ['IT_it', 'it'],
    ['ZH-hant', 'zh-Hant'],
    ['xx-YY', 'en'],
    ['', 'en'],
    [undefined, 'en'],
  ])('resolveLocale(%p) is %p', (tag, expected) => {
    expect(resolveLocale(tag)).toBe(expected);
  });

  it('every pack is complete', () => {
    for (const [tag, pack] of Object.entries(locales)) {
      for (const [key, value] of Object.entries(defaultStrings)) {
        const translated = (pack as Record<string, unknown>)[key];
        expect([tag, key, typeof translated]).toEqual([tag, key, typeof value]);
        if (typeof value === 'function') {
          const arg = key === 'qualityValue' ? 50 : 'X';
          const out = (translated as (a: unknown) => string)(arg);
          expect([tag, key, out.includes(String(arg)) && out.trim().length > String(arg).length]).toEqual([
            tag,
            key,
            true,
          ]);
        } else if (typeof value === 'string') {
          expect([tag, key, (translated as string).trim().length > 0]).toEqual([tag, key, true]);
        }
      }
      for (const tool of Object.keys(defaultStrings.tools)) {
        expect([tag, tool, !!pack.tools[tool]]).toEqual([tag, tool, true]);
      }
    }
  });

  it('the top bar buttons have distinct labels, so a screen reader tells them apart', () => {
    for (const tag of TAGS) {
      const s = stringsFor(tag);
      const labels = [s.cancel, s.undo, s.redo, s.save];
      expect({ tag, labels: new Set(labels).size }).toEqual({ tag, labels: labels.length });
    }
  });

  it('stringsFor picks a pack', () => {
    expect(stringsFor('it').save).toBe('Salva');
    expect(stringsFor('xx').save).toBe('Save');
  });

  describe('deviceLocale', () => {
    const original = Intl.DateTimeFormat;
    afterEach(() => {
      Intl.DateTimeFormat = original;
    });
    const fake = (impl: () => unknown) => {
      Intl.DateTimeFormat = impl as unknown as typeof Intl.DateTimeFormat;
    };

    it('reads the device locale', () => {
      fake(() => ({ resolvedOptions: () => ({ locale: 'de-AT' }) }));
      expect(deviceLocale()).toBe('de-AT');
    });

    it('falls back when Intl throws', () => {
      fake(() => {
        throw new Error('no Intl');
      });
      expect(deviceLocale()).toBe('en');
    });

    it('falls back on und', () => {
      fake(() => ({ resolvedOptions: () => ({ locale: 'und' }) }));
      expect(deviceLocale()).toBe('en');
    });
  });
});
