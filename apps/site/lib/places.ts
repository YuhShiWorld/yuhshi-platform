import cultureNotes from '../../../registers/culture-notes.v1.json';
import languagesRegister from '../../../registers/languages.v1.json';
import placesRegister from '../../../registers/places.v1.json';
import openRegister from '../../../registers/countries.v1.json';

/** yuhshi.com/countries (registers/world.v1.json atlas): a page for each of the 248 countries and territories, all alike. */
export type Place = (typeof placesRegister.places)[number];
export const PLACES: Place[] = placesRegister.places;

/** The address word: the English name in plain letters ("Côte d’Ivoire" is cote-divoire). It never changes with the reader's language. */
export const placeSlug = (p: Place): string =>
  p.name.replace(/ SAR China$/, '').normalize('NFKD').replace(/[\u0300-\u036f’'.()]/g, '').replace(/&/g, ' and ').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const bySlug = new Map(PLACES.map((p) => [placeSlug(p), p]));
const byCode = new Map(PLACES.map((p) => [p.code, p]));
/** The place of an address, also by its two-letter code (yuhshi.com/countries/gh). */
export const placeAt = (word: string): Place | null => bySlug.get(word.toLowerCase()) ?? byCode.get(word.toUpperCase()) ?? null;
export const placePath = (code: string): string => `/countries/${placeSlug(byCode.get(code)!)}`;

const namer = (lang: string, type: 'region' | 'language' | 'currency') => new Intl.DisplayNames([lang], { type, fallback: 'none' });
export const placeName = (p: Place, lang: string): string => (lang === 'en' ? p.name.replace(/ SAR China$/, '') : (namer(lang, 'region').of(p.code) ?? p.name));

const LANGUAGES = new Map(languagesRegister.languages.map((l) => [l.code, l]));
export type Spoken = { code: string; name: string; native: string | null; direction: 'ltr' | 'rtl'; hello: string | null };
/** The languages of the place's own pack, with how a morning starts in the ones whose greetings YuhShi keeps. */
export function spoken(p: Place, lang: string): Spoken[] {
  const names = namer(lang, 'language');
  const greet = cultureNotes.greetings.byLanguage as Record<string, string[]>;
  return [...new Set([...p.languages, ...p.regionalLanguages])].map((code) => {
    const l = LANGUAGES.get(code);
    const name = names.of(code) ?? l?.name ?? code;
    return { code, name, native: l && l.native !== name ? l.native : null, direction: l?.direction === 'rtl' ? 'rtl' : 'ltr', hello: greet[code]?.[0] ?? null };
  });
}
export const money = (p: Place, lang: string): string[] => p.currencies.map((c) => `${namer(lang, 'currency').of(c) ?? c} (${c})`);
export const isOpen = (code: string): boolean => (openRegister.countries as Record<string, { status: string }>)[code]?.status === 'open';

/** A–Z in the reader's language, letter by letter; no place is ahead of another. */
export function placesByLetter(lang: string): Array<{ letter: string; places: Array<{ name: string; path: string }> }> {
  const sort = new Intl.Collator(lang, { sensitivity: 'base' });
  const out: Array<{ letter: string; places: Array<{ name: string; path: string }> }> = [];
  for (const x of PLACES.map((p) => ({ name: placeName(p, lang), path: placePath(p.code) })).sort((a, b) => sort.compare(a.name, b.name))) {
    const letter = x.name.normalize('NFKD')[0]!.toUpperCase();
    if (out.at(-1)?.letter !== letter) out.push({ letter, places: [] });
    out.at(-1)!.places.push(x);
  }
  return out;
}
