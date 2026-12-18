/**
 * Every list of places or languages in the app (owner, 2026-12-10: "All 122 languages and 247 countries and territories
 * should be listed where applicable even if not yet built as they will be built subsequently"). Both come from the
 * shared CruxOmni registers; readiness is said on each item, never by hiding it.
 */
import { chooseableLanguages, type Words } from '@yuhshi/i18n';
import { countryPack, languages, places } from '@yuhshi/registers';
import type { ChoiceOption } from '@yuhshi/ui';

/** A language's name in the reader's language (CLDR), or the register's English name where CLDR has none. */
export function languageLabel(code: string, ui: string): string {
  const english = languages.find((l) => l.code === code)?.name ?? code;
  try {
    const name = new Intl.DisplayNames([ui], { type: 'language', fallback: 'none' }).of(code);
    return name && name.toLowerCase() !== code.toLowerCase() ? name : english;
  } catch {
    return english;
  }
}

/** All 248 places, in the reader's alphabetical order, with "Not open yet" or "Not available by law" where so. */
export function placeOptions(w: Words, lang: string): ChoiceOption<string>[] {
  const collator = new Intl.Collator(lang);
  return places
    .map((p) => {
      const status = countryPack(p.code).status;
      return {
        value: p.code,
        label: w.country(p.code),
        keywords: p.name,
        ...(status === 'notOpenYet' ? { status: w.t('country.notOpenYet') } : status === 'unavailableByLaw' ? { status: w.t('country.unavailableByLaw') } : {}),
      };
    })
    .sort((a, b) => collator.compare(a.label, b.label));
}

/**
 * All 122 languages (121 codes; Norwegian "no" is served by Bokmål), named in the reader's language, minus any the screen
 * rules out (such as the person's own). Chooseable at once: content, matching and learning languages.
 */
export function languageOptions(lang: string, exclude: readonly string[] = []): ChoiceOption<string>[] {
  const collator = new Intl.Collator(lang);
  const out = new Set(exclude.map((c) => c.split('-')[0]!));
  return languages
    .filter((l) => !exclude.includes(l.code) && !out.has(l.code.split('-')[0]!))
    .map((l) => ({ value: l.code, label: languageLabel(l.code, lang), keywords: `${l.name} ${l.native}` }))
    .sort((a, b) => collator.compare(a.label, b.label));
}

/**
 * The app's own language: all 122 listed in their own names; those whose interface pack has not passed translation
 * testing yet say "Coming soon" and cannot be picked; a draft still in testing says so (preview builds).
 */
export function appLanguageOptions(w: Words, preview: boolean): ChoiceOption<string>[] {
  const packs = new Map(chooseableLanguages(true).map((l) => [l.code, l]));
  const open = new Set(chooseableLanguages(preview).map((l) => l.code));
  const rows = languages.map((l): ChoiceOption<string> & { keywords: string } => {
    const pack = packs.get(l.code);
    const ready = open.has(l.code);
    return {
      value: l.code,
      label: pack?.autonym ?? l.native,
      lang: l.code,
      keywords: `${l.name} ${languageLabel(l.code, w.lang)}`,
      ...(ready ? (pack && !pack.tested ? { status: w.t('language.testing') } : {}) : { status: w.t('language.comingSoon'), disabled: true }),
    };
  });
  // All 122 A–Z by the names shown (rule "menu-order", owner 2026-12-18); the chooser puts your own first.
  const collator = new Intl.Collator(w.lang, { numeric: true, sensitivity: 'base' });
  return rows.sort((a, b) => collator.compare(a.label, b.label));
}
