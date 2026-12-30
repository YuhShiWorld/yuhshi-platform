import { en, type WordKey } from './packs/en';
import type { Pack } from './pack';
import { MADE } from './made-list';
import { isPseudo, pseudoPack, type PseudoCode } from './pseudo';
import { places } from '@yuhshi/registers';
import languagesRegister from '../../../registers/languages.v1.json';

export { en };
export * from './translation-testing';
export { isPseudo, PSEUDO, pseudoText } from './pseudo';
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

const madeInfo = (code: string, tested: boolean): LanguageInfo => {
  const l = languagesRegister.languages.find((x) => x.code === code);
  return { code, autonym: l?.native ?? code, dir: l?.direction === 'rtl' ? 'rtl' : 'ltr', tested };
};
export const LANGUAGES: readonly LanguageInfo[] = [
  { code: 'en', autonym: 'English', dir: 'ltr', tested: true },
  ...(MADE.some((l) => l.code === 'ar') ? [] : [{ code: 'ar', autonym: 'العربية', dir: 'rtl' as const, tested: false }]),
  ...MADE.map((l) => madeInfo(l.code, l.tested)),
];

/**
 * Only English comes with the app: with all 122 languages inside, the first download would be over 100 MB. Every other
 * language is a file of its own, taken when someone reads in it (`loadLanguage`); the translation tool lists the ones it made
 * in made-list.ts. On a server the ones written here are there from the start (`all.ts`, which is what `@yuhshi/i18n` means
 * outside a browser and the phone apps), and `loadLanguages` brings the rest before it answers anyone.
 */
const PACKS: Record<string, Pack> = { en };
/** A language the tool has made counts before one written into the code. */
const LOADERS: Record<string, () => Promise<Pack>> = {
  ar: () => import('./packs/ar').then((m) => m.ar),
  ...Object.fromEntries(MADE.map((l) => [l.code, l.load as () => Promise<Pack>])),
};
/** Every language with a pack, for the tests that keep the lists equal. */
export const PACK_CODES: readonly string[] = ['en', ...Object.keys(LOADERS)];

export function addPack(code: string, pack: Pack): void {
  PACKS[code] = pack;
}

/** Makes a pretend language of the screen checks (pseudo.ts), ready to be used like any other. */
export const makePseudo = (code: PseudoCode): void => addPack(code, pseudoPack(code));

/** Whether this language's words are here now, so `words()` speaks it and not English. */
export const hasLanguage = (code: string): boolean => code in PACKS;

const coming = new Map<string, Promise<boolean>>();
/** Takes a language's words, once; false when they can't be reached now (no internet), and nothing has changed then. */
export function loadLanguage(code: string): Promise<boolean> {
  if (hasLanguage(code)) return Promise.resolve(true);
  const load = LOADERS[code];
  if (!load) return Promise.resolve(false);
  const now = coming.get(code);
  if (now) return now;
  const p = load().then((pack) => (addPack(code, pack), true), () => false).finally(() => coming.delete(code));
  coming.set(code, p);
  return p;
}
/** Every language at once, for the server, which writes to people in all of them. */
export async function loadLanguages(): Promise<void> {
  const missing = (await Promise.all(Object.keys(LOADERS).map(async (code) => ((await loadLanguage(code)) ? null : code)))).filter(Boolean);
  if (missing.length) throw new Error(`These languages couldn't be read: ${missing.join(', ')}`);
}

export const SOURCE_LANGUAGE = 'en';

/** Languages people can choose. Preview builds also show packs still being tested. */
export function chooseableLanguages(preview: boolean): LanguageInfo[] {
  return LANGUAGES.filter((l) => l.tested || preview);
}

export function languageInfo(code: string): LanguageInfo {
  // A pretend language of the screen checks (pseudo.ts); never in the list people choose from.
  if (isPseudo(code)) return { code, autonym: code, dir: code === 'ar-XB' ? 'rtl' : 'ltr', tested: false };
  return LANGUAGES.find((l) => l.code === code) ?? LANGUAGES[0]!;
}

export function directionOf(code: string): Direction {
  return languageInfo(code).dir;
}

/** The best supported language for the device's preferred languages ("ar-EG" → "ar"), else English. */
export function pickLanguage(preferred: readonly string[], preview: boolean): string {
  const ok = new Set(chooseableLanguages(preview).map((l) => l.code));
  for (const tag of preferred) {
    const parts = tag.toLowerCase().split(/[-_]/);
    const base = parts[0]!;
    // Chinese is written two ways, and Norwegian and Filipino go by two names.
    const one = base === 'zh' ? (parts.some((p) => ['hant', 'tw', 'hk', 'mo'].includes(p)) ? 'zh-Hant' : 'zh-Hans') : base === 'no' ? 'nb' : base === 'tl' ? 'fil' : base;
    if (ok.has(one)) return one;
  }
  return SOURCE_LANGUAGE;
}

export type Vars = Record<string, string | number>;

/**
 * Words every text may use without passing them: {places} is how many countries and territories the shared CruxOmni list
 * holds (248 since Kosovo joined, owner 2026-12-15), read from the register so no word pack ever types the number.
 */
const STANDING: Vars = { places: places.length };

function fill(text: string, given: Vars | undefined, lang: string): string {
  if (!text.includes('{')) return text;
  const vars: Vars = { ...STANDING, ...given };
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
  /**
   * How long ago, short as comments show it ("Just now", "5m", "7h", "3d", "2w", then the date), in this language and
   * on this device's own clock and time zone (owner, 2026-12-11: "The time of commenting should be mentioned based on
   * the geo location"). `spoken` is the same in full words for screen readers ("7 hours ago").
   */
  ago(at: Date | string, now?: Date): { short: string; spoken: string };
  /** The exact date and time on this device's own clock and time zone ("11 Dec 2026, 01:03"). */
  when(at: Date | string): string;
  /** Bytes in the units people know: 512 B, 3.2 KB, 20 MB. */
  size(bytes: number): string;
  /** A country's name in this language (CLDR), falling back to its code. */
  country(code: string): string;
}

/**
 * `calendar` is the other calendar shown in brackets after a whole date (registers/calendars.v1.json), by the name `Intl`
 * knows it by; null for the usual date alone.
 */
export function words(lang: string, calendar: string | null = null): Words {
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
  // The same day in the person's other calendar. Only for whole dates written out; a device that doesn't know the calendar
  // shows the usual date alone rather than a wrong one.
  const beside = (d: Date, opts: Intl.DateTimeFormatOptions): string => {
    if (!calendar || !(opts.dateStyle ? opts.dateStyle === 'long' || opts.dateStyle === 'full' : opts.month === 'long' && opts.day)) return '';
    try {
      const f = new Intl.DateTimeFormat(code, { calendar, day: 'numeric', month: 'long', year: 'numeric', ...(opts.timeZone ? { timeZone: opts.timeZone } : {}) });
      return f.resolvedOptions().calendar === calendar ? ` (${f.format(d)})` : '';
    } catch {
      return '';
    }
  };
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
      const at = typeof d === 'string' ? new Date(d) : d;
      return new Intl.DateTimeFormat(code, opts).format(at) + beside(at, opts);
    },
    ago(at, now = new Date()) {
      const then = typeof at === 'string' ? new Date(at) : at;
      const seconds = Math.max(0, Math.round((now.getTime() - then.getTime()) / 1000));
      const steps: Array<[Intl.RelativeTimeFormatUnit & ('minute' | 'hour' | 'day' | 'week'), number, number]> = [
        ['minute', 60, 3600],
        ['hour', 3600, 86400],
        ['day', 86400, 7 * 86400],
        ['week', 7 * 86400, 5 * 7 * 86400],
      ];
      if (seconds < 60) return { short: t('time.justNow'), spoken: t('time.justNow') };
      for (const [unit, size, below] of steps) {
        if (seconds >= below) continue;
        const n = Math.floor(seconds / size);
        return {
          short: new Intl.NumberFormat(code, { style: 'unit', unit, unitDisplay: 'narrow' }).format(n),
          spoken: new Intl.RelativeTimeFormat(code, { numeric: 'always', style: 'long' }).format(-n, unit),
        };
      }
      const sameYear = then.getFullYear() === now.getFullYear();
      const day = new Intl.DateTimeFormat(code, { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) }).format(then);
      return { short: day, spoken: new Intl.DateTimeFormat(code, { dateStyle: 'long' }).format(then) };
    },
    when(at) {
      const d = typeof at === 'string' ? new Date(at) : at;
      return new Intl.DateTimeFormat(code, { dateStyle: 'medium', timeStyle: 'short' }).format(d) + beside(d, { dateStyle: 'long' });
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
