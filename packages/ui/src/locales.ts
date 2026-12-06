import { defaultStrings, type Strings } from './strings';
import { ar } from './locales/ar';
import { cs } from './locales/cs';
import { da } from './locales/da';
import { de } from './locales/de';
import { el } from './locales/el';
import { es } from './locales/es';
import { fi } from './locales/fi';
import { fr } from './locales/fr';
import { he } from './locales/he';
import { hi } from './locales/hi';
import { hu } from './locales/hu';
import { id } from './locales/id';
import { it } from './locales/it';
import { ja } from './locales/ja';
import { ko } from './locales/ko';
import { nb } from './locales/nb';
import { nl } from './locales/nl';
import { pl } from './locales/pl';
import { pt } from './locales/pt';
import { ro } from './locales/ro';
import { ru } from './locales/ru';
import { sv } from './locales/sv';
import { th } from './locales/th';
import { tr } from './locales/tr';
import { uk } from './locales/uk';
import { vi } from './locales/vi';
import { zhHans } from './locales/zh-Hans';
import { zhHant } from './locales/zh-Hant';

export const locales: Readonly<Record<string, Strings>> = {
  en: defaultStrings,
  ar,
  cs,
  da,
  de,
  el,
  es,
  fi,
  fr,
  he,
  hi,
  hu,
  id,
  it,
  ja,
  ko,
  nb,
  nl,
  pl,
  pt,
  ro,
  ru,
  sv,
  th,
  tr,
  uk,
  vi,
  'zh-Hans': zhHans,
  'zh-Hant': zhHant,
};

const keys = new Map(Object.keys(locales).map((k) => [k.toLowerCase(), k]));

// Exact tag, then the language; Chinese picks its script, Norwegian maps to Bokmål.
export function resolveLocale(tag: string | undefined): string {
  const parts = (tag ?? '').replace(/_/g, '-').toLowerCase().split('-');
  const exact = keys.get(parts.join('-'));
  if (exact) return exact;
  const [lang] = parts;
  if (lang === 'zh') return parts.some((p) => ['hant', 'tw', 'hk', 'mo'].includes(p)) ? 'zh-Hant' : 'zh-Hans';
  if (lang === 'no' || lang === 'nn') return 'nb';
  return keys.get(lang!) ?? 'en';
}

export function deviceLocale(): string {
  try {
    const locale = Intl.DateTimeFormat().resolvedOptions().locale;
    return locale && locale !== 'und' ? locale : 'en';
  } catch {
    return 'en';
  }
}

export function stringsFor(tag?: string): Strings {
  return locales[resolveLocale(tag ?? deviceLocale())]!;
}
