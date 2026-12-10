import { en, type WordKey } from './packs/en';
import { ar } from './packs/ar';
import type { Pack } from './pack';

export { en, ar };
export * from './translation-testing';
export type { WordKey, Pack };

export type Direction = 'ltr' | 'rtl';

export interface LanguageInfo {
  code: string;
  /** The language's own name, shown in the chooser so everyone can find theirs. */
  autonym: string;
  dir: Direction;
  /**
   * Passed the full translation testing: all 11 checks at 100% (owner, 2026-12-10, LOCKED; Master Blueprint L6;
   * no native-speaker review). Packs that haven't passed show only in preview builds.
   */
  tested: boolean;
}

export const LANGUAGES: readonly LanguageInfo[] = [
  { code: 'en', autonym: 'English', dir: 'ltr', tested: true },
  { code: 'ar', autonym: 'العربية', dir: 'rtl', tested: false },
];

const PACKS: Record<string, Pack> = { en, ar };

export const SOURCE_LANGUAGE = 'en';

/** Languages people can choose. Preview builds also show packs still being tested. */
export function chooseableLanguages(preview: boolean): LanguageInfo[] {
  return LANGUAGES.filter((l) => l.tested || preview);
}

export function languageInfo(code: string): LanguageInfo {
  return LANGUAGES.find((l) => l.code === code) ?? LANGUAGES[0]!;
}

export function directionOf(code: string): Direction {
  return languageInfo(code).dir;
}

/** The best supported language for the device's preferred languages ("ar-EG" → "ar"), else English. */
export function pickLanguage(preferred: readonly string[], preview: boolean): string {
  const ok = new Set(chooseableLanguages(preview).map((l) => l.code));
  for (const tag of preferred) {
    const base = tag.toLowerCase().split(/[-_]/)[0]!;
    if (ok.has(base)) return base;
  }
  return SOURCE_LANGUAGE;
}

export type Vars = Record<string, string | number>;

function fill(text: string, vars: Vars | undefined, lang: string): string {
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (all, name: string) => {
    const v = vars[name];
    if (v === undefined) return all;
    return typeof v === 'number' ? new Intl.NumberFormat(lang).format(v) : v;
  });
}

/** Keys that have plural forms ("sync.waiting" for "sync.waiting.one" / ".other"). */
export type PluralKey = WordKey extends infer K ? (K extends `${infer B}.other` ? B : never) : never;

export interface Words {
  lang: string;
  dir: Direction;
  t(key: WordKey, vars?: Vars): string;
  /** Plural words chosen by the language's own rules (Arabic has six forms). */
  tn(key: PluralKey, count: number, vars?: Vars): string;
  number(n: number, opts?: Intl.NumberFormatOptions): string;
  date(d: Date | string, opts?: Intl.DateTimeFormatOptions): string;
  /** Bytes in the units people know: 512 B, 3.2 KB, 20 MB. */
  size(bytes: number): string;
  /** A country's name in this language (CLDR), falling back to its code. */
  country(code: string): string;
}

export function words(lang: string): Words {
  const code = PACKS[lang] ? lang : SOURCE_LANGUAGE;
  const pack = PACKS[code]!;
  const plurals = new Intl.PluralRules(code);
  const regions = (() => {
    try {
      return new Intl.DisplayNames([code], { type: 'region' });
    } catch {
      return null;
    }
  })();
  const t = (key: WordKey, vars?: Vars) => fill(pack[key] ?? en[key], vars, code);
  const number = (n: number, opts?: Intl.NumberFormatOptions) => new Intl.NumberFormat(code, opts).format(n);
  return {
    lang: code,
    dir: directionOf(code),
    t,
    tn(key, count, vars) {
      const form = plurals.select(count);
      const text = pack[`${key}.${form}`] ?? pack[`${key}.other`] ?? (en as Record<string, string>)[`${key}.other`]!;
      return fill(text, { count, ...vars }, code);
    },
    number,
    date(d, opts = { dateStyle: 'medium' }) {
      return new Intl.DateTimeFormat(code, opts).format(typeof d === 'string' ? new Date(d) : d);
    },
    size(bytes) {
      if (bytes < 1024) return t('size.bytes', { n: bytes });
      if (bytes < 1024 * 1024) return t('size.kb', { n: Math.round((bytes / 1024) * 10) / 10 });
      return fill(pack['size.mb'], { n: number(Math.round((bytes / 1024 / 1024) * 10) / 10) }, code);
    },
    country(c) {
      return regions?.of(c.toUpperCase()) ?? c.toUpperCase();
    },
  };
}
