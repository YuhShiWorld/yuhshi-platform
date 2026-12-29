/**
 * Full translation testing (owner, 2026-12-10, LOCKED; Master Blueprint L6, rule "translation-testing").
 *
 * There is no native-speaker review in YuhShi or anywhere in the LynkOmni ecosystem. Every language is
 * system-translated and is shown to people only when every word passes all 11 checks below, with a pass
 * mark of 100%: one failure and the language does not ship. Every wave of the shared CruxOmni language
 * list (claude/cruxomni-languages-and-places.md) must pass it, and every result is kept
 * (packages/i18n/results/<lang>.json).
 *
 * Checks 6 and 7 read the records that the translation tool writes for every word
 * (packages/i18n/records/<lang>.json.gz): the back-translation and its meaning score, and the two
 * independent passes and how well they agree. A word without a record fails them.
 */

export const CHECKS = [
  { id: 1, name: 'Names, placeholders, numbers and markup unchanged' },
  { id: 2, name: 'Nothing left in English' },
  { id: 3, name: 'Nothing added, missing or repeated' },
  { id: 4, name: 'Fits its space' },
  { id: 5, name: 'Glossary for the language' },
  { id: 6, name: 'Back-translation keeps the meaning' },
  { id: 7, name: 'Two independent passes agree' },
  { id: 8, name: 'Plural forms complete' },
  { id: 9, name: 'Spelling, letters and script' },
  { id: 10, name: 'The same YuhShi voice' },
  { id: 11, name: 'Stricter check for crucial texts' },
] as const;

export type CheckId = (typeof CHECKS)[number]['id'];

/** What the translation tool records for every word in every language. */
export interface TranslationRecord {
  /** The English it was made from: when that changes, the word is out of date and has to be made again. */
  en?: string;
  /** The text that went into the pack. */
  text: string;
  /** The text translated back to English, and its meaning score against the source (0 to 1). */
  back: string;
  backScore: number;
  /** Two independent translations, and how well they agree in meaning (0 to 1). */
  passA: string;
  passB: string;
  agree: number;
  /** Crucial texts only: how many independent passes agreed (at least 3). */
  passes?: number;
}

export type Records = Readonly<Record<string, TranslationRecord>>;

/** A language's glossary: terms that must translate one fixed way, and words its voice avoids. */
export interface Glossary {
  /** English term → the one translation used everywhere in this language. */
  terms?: Readonly<Record<string, string>>;
  /** Words or forms this language's YuhShi voice never uses (too formal, slang, blunt). */
  avoid?: readonly string[];
  /** Keys whose text is rightly the same as English in this language (a name, a code). */
  sameAsEnglish?: readonly string[];
}

/** Bars for checks 6, 7 and 11. */
export const BARS = {
  backScore: 0.85,
  agree: 0.8,
  crucialBackScore: 0.95,
  crucialAgree: 0.95,
  crucialPasses: 3,
  plainMax: 40,
} as const;

/** Legal, payment, privacy, safety, consent and age-check words: checked to the stricter bar (check 11). */
export const CRUCIAL = /^(legal|terms|privacy|pay|payment|billing|money|wallet|refund|safety|crisis|report|block|consent|age|gender|now\.safety|photos\.consent)\b/;

/** Each language's script (Unicode script names), from the shared CruxOmni list. */
export const LANGUAGE_SCRIPTS: Readonly<Record<string, readonly string[]>> = {
  am: ['Ethiopic'], ar: ['Arabic'], be: ['Cyrillic'], bg: ['Cyrillic'], bn: ['Bengali'], ckb: ['Arabic'], el: ['Greek'],
  fa: ['Arabic'], he: ['Hebrew'], hi: ['Devanagari'], ja: ['Han', 'Hiragana', 'Katakana'], ko: ['Hangul', 'Han'],
  ps: ['Arabic'], ru: ['Cyrillic'], sd: ['Arabic'], sr: ['Cyrillic'], ta: ['Tamil'], th: ['Thai'], ug: ['Arabic'],
  uk: ['Cyrillic'], ur: ['Arabic'], yi: ['Hebrew'], 'zh-Hans': ['Han'], 'zh-Hant': ['Han'], tg: ['Cyrillic'],
  dv: ['Thaana'], hy: ['Armenian'], mn: ['Cyrillic'], km: ['Khmer'], ka: ['Georgian'], lo: ['Lao'], si: ['Sinhala'],
  mk: ['Cyrillic'], kk: ['Cyrillic'], my: ['Myanmar'], nan: ['Han'], ky: ['Cyrillic'], dz: ['Tibetan'], ne: ['Devanagari'],
  hak: ['Han'], tzm: ['Tifinagh'],
};
const scriptsOf = (lang: string): readonly string[] => LANGUAGE_SCRIPTS[lang] ?? ['Latin'];

/** Search words that keep their English forms on purpose, so people find things by either language. */
// Words kept in their own language on purpose: other words for a screen, and the local phrase a culture note explains
// ("In Cameroon, «the quarter» means…"; RATING improvement 10).
const ENGLISH_ON_PURPOSE = /^(jump\.also\.|culture\.)/;

/** Languages written with the ʻokina, never an apostrophe in its place. */
const OKINA = new Set(['sm', 'to', 'ty', 'haw']);

export interface Failure {
  check: CheckId;
  key: string;
  detail: string;
}

export interface TranslationReport {
  lang: string;
  words: number;
  passed: boolean;
  checks: { id: CheckId; name: string; failures: number }[];
  failures: Failure[];
}

const PLACEHOLDER = /\{(\w+)\}/g;
const MARKUP = /<\/?\w+[^>]*>|\[[^\]]+\]\([^)]+\)/g;
const NAME = /\bG-YuhGo\b|\bYuhShi (?:Course|Tutor)s?\b|\bYuh[A-Z][A-Za-z]*\b/g;
const ENDS = /[.!?؟。！？](?=\s|$)/g;
const toDigits = (s: string) => s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
const sorted = (xs: Iterable<string>) => [...xs].sort();
const all = (s: string, re: RegExp) => [...s.matchAll(re)].map((m) => m[0]);
const graphemes = (s: string) => [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(s)].length;

function scriptRe(scripts: readonly string[]): RegExp {
  return new RegExp(`^(?:${scripts.map((s) => `\\p{Script=${s}}`).join('|')})$`, 'u');
}

/** Run all 11 checks on one language pack against the English source. English itself is the source and passes. */
export function testTranslations(
  lang: string,
  pack: Readonly<Record<string, string>>,
  source: Readonly<Record<string, string>>,
  records: Records = {},
  glossary: Glossary = {},
): TranslationReport {
  const failures: Failure[] = [];
  const fail = (check: CheckId, key: string, detail: string) => failures.push({ check, key, detail });
  const keys = Object.keys(source);
  if (lang === 'en') return report(lang, keys.length, failures);

  const own = scriptRe(scriptsOf(lang));
  const latinLang = scriptsOf(lang).includes('Latin');
  const plural = new Intl.PluralRules(lang);
  const same = new Set(glossary.sameAsEnglish ?? []);

  for (const key of keys) {
    const en = source[key]!;
    const pluralForm = key.match(/^(.*)\.(zero|one|two|few|many|other)$/);
    const text = pack[key];
    if (text === undefined) {
      // A plural form English has but this language doesn't use is fine; check 8 asks for the ones it needs.
      if (!pluralForm) fail(3, key, 'missing');
      continue;
    }
    const crucial = CRUCIAL.test(key);

    // 1. Names, placeholders, numbers and markup unchanged. Plural forms may say the number in words.
    if (!(pluralForm && /^(zero|one|two)$/.test(pluralForm[2]!))) {
      if (sorted(all(text, PLACEHOLDER)).join() !== sorted(all(en, PLACEHOLDER)).join()) fail(1, key, 'placeholders differ');
    }
    const names = (x: string) => sorted(all(x, NAME).map((n) => n.replace(/s$/, '')));
    if (names(text).join() !== names(en).join()) fail(1, key, 'product names differ');
    if (sorted(all(text, MARKUP)).join() !== sorted(all(en, MARKUP)).join()) fail(1, key, 'markup differs');
    // Digits stay digits (the reader's own digits are fine); numbers up to 10 may be written as words.
    const nums = (x: string) => all(toDigits(x.replace(PLACEHOLDER, '')), /\d(?:[\d,.٬٫ \u00a0\u202f]*\d)?/g).flatMap((n) => n.replace(/[,.٬٫ \u00a0\u202f](?=\d{3}(?!\d))/g, '').split(' '));
    const enNums = nums(en);
    const trNums = nums(text);
    for (const n of trNums) if (!enNums.includes(n)) fail(1, key, `number ${n} not in the source`);
    for (const n of enNums) if (!trNums.includes(n) && !(Number(n) <= 10)) fail(1, key, `number ${n} missing`);

    // 2. Nothing left in English.
    const bare = (s: string) => s.replace(PLACEHOLDER, '').replace(NAME, '').replace(MARKUP, '').replace(/\S+@\S+|https?:\/\/\S+|\b[\w.-]+\.(?:com|org)\b/g, '');
    if (latinLang) {
      if (text === en && /[a-z]{3,}.*\s.*[a-z]{3,}/.test(bare(en)) && !same.has(key)) fail(2, key, 'same as English');
    } else {
      // A name the source writes in sentence case ("No drops yet") keeps its capital in other scripts ("Drops").
      const enWords = new Set(all(bare(en), /\p{Script=Latin}+/gu).map((x) => x.toLowerCase()));
      for (const w of all(bare(text), /\p{Script=Latin}+/gu)) {
        if (!enWords.has(w.toLowerCase())) fail(9, key, `Latin letters not from the source: ${w}`);
        else if (/^[a-z]/.test(w) && w.length >= 3 && !same.has(key) && !ENGLISH_ON_PURPOSE.test(key)) fail(2, key, `English word left: ${w}`);
      }
    }

    // 3. Nothing added, missing or repeated.
    if (!text.trim()) fail(3, key, 'empty');
    // Sentences may be joined (the meaning is checked by back-translation, check 6), never added.
    if (all(text, ENDS).length > all(en, ENDS).length) fail(3, key, 'a sentence added');
    const rep = text.match(/(?:^|\s)([\p{L}'’]+)(?:\s+\1){1,}(?=\s|$|\p{P})/iu);
    if (rep && !en.toLowerCase().includes(`${rep[1]!.toLowerCase()} ${rep[1]!.toLowerCase()}`)) fail(3, key, `repeated: ${rep[1]}`);

    // 4. Fits its space.
    const g = graphemes(text);
    const e = graphemes(en);
    if (key.endsWith('.plain') && g > BARS.plainMax) fail(4, key, `plain words longer than ${BARS.plainMax}`);
    if (g > Math.max(e * 2.2, e + 25)) fail(4, key, `too long: ${g} for ${e}`);

    // 5. Glossary for the language.
    for (const [term, fixed] of Object.entries(glossary.terms ?? {})) {
      if (new RegExp(`\\b${term}\\b`, 'i').test(en) && !text.includes(fixed)) fail(5, key, `"${term}" must be "${fixed}"`);
    }

    // 6 and 7. Back-translation and two independent passes, from the tool's records.
    const r = records[key];
    if (r?.en !== undefined && r.en !== en && !pluralForm) fail(6, key, 'the English has changed since');
    if (!r || r.text !== text) {
      fail(6, key, 'no back-translation record for this text');
      fail(7, key, 'no record of two passes for this text');
    } else {
      if (r.backScore < BARS.backScore) fail(6, key, `meaning score ${r.backScore}`);
      if (r.agree < BARS.agree || (text !== r.passA && text !== r.passB)) fail(7, key, `passes agree ${r.agree}`);
      // 11. Crucial texts to the stricter bar.
      if (crucial && (r.backScore < BARS.crucialBackScore || r.agree < BARS.crucialAgree || (r.passes ?? 2) < BARS.crucialPasses)) {
        fail(11, key, `crucial text below the stricter bar (meaning ${r.backScore}, agree ${r.agree}, passes ${r.passes ?? 2})`);
      }
    }
    if (crucial && !r) fail(11, key, 'crucial text without records');

    // 9. Spelling, letters and script.
    if (!latinLang) {
      for (const ch of all(bare(text), /\p{L}/gu)) if (!own.test(ch) && !/\p{Script=Latin}/u.test(ch) && !/\p{Script=Common}|\p{Script=Inherited}/u.test(ch)) { fail(9, key, `letter from another script: ${ch}`); break; }
    } else {
      for (const ch of all(bare(text), /\p{L}/gu)) if (!/\p{Script=Latin}/u.test(ch)) { fail(9, key, `letter from another script: ${ch}`); break; }
    }
    if (OKINA.has(lang) && /\p{L}['’`]\p{L}|(?:^|\s)['’`]\p{L}/u.test(text)) fail(9, key, 'apostrophe in place of the ʻokina');
    if (all(text, /\b\p{Lu}{4,}\b/gu).length > all(en, /\b\p{Lu}{4,}\b/gu).length) fail(9, key, 'forced capitals');

    // 10. The same YuhShi voice.
    if ((text.match(/[!！]/g) ?? []).length > (en.match(/!/g) ?? []).length) fail(10, key, 'more exclamation than the source');
    if (/\p{Extended_Pictographic}/u.test(text) && !/\p{Extended_Pictographic}/u.test(en)) fail(10, key, 'emoji added');
    for (const w of glossary.avoid ?? []) if (text.includes(w)) fail(10, key, `voice avoids "${w}"`);
  }

  // 8. Plural forms complete for the language.
  for (const key of keys) {
    const m = key.match(/^(.*)\.other$/);
    if (!m || !(`${m[1]}.one` in source)) continue;
    for (const cat of plural.resolvedOptions().pluralCategories) if (!(`${m[1]}.${cat}` in pack)) fail(8, `${m[1]}.${cat}`, 'plural form missing');
  }

  return report(lang, keys.length, failures);
}

function report(lang: string, words: number, failures: Failure[]): TranslationReport {
  return {
    lang,
    words,
    passed: failures.length === 0,
    checks: CHECKS.map((c) => ({ id: c.id, name: c.name, failures: failures.filter((f) => f.check === c.id).length })),
    failures,
  };
}
