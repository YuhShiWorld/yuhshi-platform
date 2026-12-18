/**
 * One way to search across the YuhShi ecosystem (owner, 2026-12-11: "Search initial matches the exactly search
 * matches ... for the entire search fields across all of YuhShi ecosystem"). Every search field in the app, the staff
 * console and the public site finds things with `findMatches`, so what someone types always matches the start of what
 * they see:
 *
 * 1. Names that start with what was typed come first ("d" finds Denmark, never Comorian, Ndzwani).
 * 2. From two letters, a name with another word that starts with it comes next ("kor" finds South Korea).
 * 3. From two letters, the other words an item is found by (its English or native name, other words for a screen)
 *    when one of their words starts with it, then an exact code ("de" finds Germany by its code).
 *
 * Nothing is ever found by letters from the middle of a word. Case, accents and letters like ø, ł and ß are folded, so
 * "cote" finds Côte d'Ivoire and "orebro" finds Örebro. Inside each step the list keeps its own order (alphabetical
 * for the reader). Rule "search" in `registers/universal.v1.json`.
 */

/** Typed letters from which other words of a name, other names and codes also count (one letter: start of the name only). */
export const SEARCH_WORDS_FROM = 2;

/** Letters that do not come apart into a base letter and a mark. */
const SPECIAL: Record<string, string> = { ø: 'o', ł: 'l', đ: 'd', ð: 'd', ħ: 'h', ı: 'i', ŀ: 'l', ŧ: 't', þ: 'th', æ: 'ae', œ: 'oe', ß: 'ss' };

/** Lower case with accents and marks folded away, the same on every device (no device locale). */
export function foldForSearch(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[øłđðħıŀŧþæœß]/g, (c) => SPECIAL[c] ?? c);
}

/** The words of a name: letters and digits, split at spaces, commas, brackets, hyphens and apostrophes. */
function wordsOf(folded: string): string[] {
  return folded.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

/** What was typed, folded into words, so "south  kor" and "south-kor" both find South Korea. */
function foldQuery(query: string): string {
  const folded = foldForSearch(query.trim());
  return wordsOf(folded).join(' ') || folded;
}

/** Whether a name starts with the typed words (several typed words must each be whole words but the last, in order). */
function nameStarts(name: string, q: string): boolean {
  return name.startsWith(q) || wordsOf(name).join(' ').startsWith(q);
}

/** Whether a word of the name, other than the first, starts the typed words. */
function wordStarts(name: string, q: string): boolean {
  const words = wordsOf(name);
  for (let i = 1; i < words.length; i++) if (words.slice(i).join(' ').startsWith(q)) return true;
  return false;
}

export interface FindBy<T> {
  /** The name people see in the list. */
  name: (item: T) => string;
  /** Other words it is found by from two letters: an English or native name, other words for a screen. */
  also?: (item: T) => ReadonlyArray<string | null | undefined>;
  /** A code found only when typed in full ("DE", "fr"). */
  code?: (item: T) => string | null | undefined;
}

/**
 * The items matching what was typed, best first (see the top of this file). An empty search keeps the whole list.
 */
export function findMatches<T>(items: ReadonlyArray<T>, query: string, by: FindBy<T>): T[] {
  const q = foldQuery(query);
  if (!q) return [...items];
  const first: T[] = [];
  const words: T[] = [];
  const others: T[] = [];
  const more = q.length >= SEARCH_WORDS_FROM;
  for (const item of items) {
    const name = foldForSearch(by.name(item));
    if (nameStarts(name, q)) first.push(item);
    else if (!more) continue;
    else if (wordStarts(name, q)) words.push(item);
    else if ((by.also?.(item) ?? []).some((a) => !!a && (nameStarts(foldForSearch(a), q) || wordStarts(foldForSearch(a), q))) || foldForSearch(by.code?.(item) ?? '') === q) others.push(item);
  }
  return [...first, ...words, ...others];
}

/**
 * Where what was typed matches the start of a word in `text`, as [start, end) in `text`'s own letters, so the matching
 * letters can be shown in bold (menu-order, improvement 2). The same rule as `findMatches`: the start of a word only,
 * case and accents folded; the first word that matches wins. Null when nothing matches.
 */
export function matchedRange(text: string, query: string): [number, number] | null {
  const q = foldForSearch(query.trim());
  if (!q) return null;
  const chars = Array.from(text);
  let offset = 0;
  const starts: number[] = [];
  const at: number[] = [];
  for (let i = 0; i < chars.length; i++) {
    at.push(offset);
    const prev = i > 0 ? chars[i - 1]! : ' ';
    if (!/[\p{L}\p{N}]/u.test(prev) && /[\p{L}\p{N}]/u.test(chars[i]!)) starts.push(i);
    offset += chars[i]!.length;
  }
  at.push(offset);
  for (const s of starts) {
    let folded = '';
    for (let j = s; j < chars.length; j++) {
      folded += foldForSearch(chars[j]!);
      if (folded.length >= q.length) {
        if (folded.startsWith(q)) return [at[s]!, at[j + 1]!];
        break;
      }
    }
  }
  return null;
}
