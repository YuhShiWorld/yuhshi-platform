import placesForCase from '../../../registers/places.v1.json';
import languagesForCase from '../../../registers/languages.v1.json';
import namesForCase from '../../../registers/names.v1.json';
/**
 * Title Case (owner, 2026-12-08: "World Exchange Day, use this format for special words including the menus,
 * plain descriptions of Yuh... names and similar phrases"). Every important word starts with a capital;
 * small joining words stay small unless they come first or last ("Sign In"). Names with their own capitals keep them
 * (YuhShi, YuhMPay, AI, API). Sentences, hints, messages and button actions keep sentence case.
 */
export const SMALL_WORDS = ['a', 'an', 'and', 'as', 'at', 'by', 'for', 'in', 'of', 'on', 'or', 'the', 'to', 'with'] as const;
const small = new Set<string>(SMALL_WORDS);

/** The words of a label that break Title Case, or [] when it is right. */
export function titleCaseProblems(label: string): string[] {
  const problems: string[] = [];
  const words = label.split(/\s+/);
  words.forEach((raw, i) => {
    const word = raw.replace(/^[^\p{L}\p{N}]+/u, '');
    const first = word.charAt(0);
    if (!first || !/\p{L}/u.test(first)) return;
    const isSmall = small.has(word.toLowerCase().replace(/[^\p{L}]+$/u, ''));
    if (i > 0 && i < words.length - 1 && isSmall) {
      if (first !== first.toLowerCase()) problems.push(raw);
    } else if (first !== first.toUpperCase()) problems.push(raw);
  });
  return problems;
}

/** Writes a label in Title Case, keeping words that already carry capitals (YuhShi, API). */
export function toTitleCase(label: string): string {
  const words = label.split(' ');
  return words
    .map((w, i) => {
      if (i > 0 && i < words.length - 1 && small.has(w.toLowerCase())) return w.toLowerCase();
      return w.charAt(0).toUpperCase() + w.slice(1);
    })
    .join(' ');
}

/**
 * Sentence case (owner, 2026-12-18, replacing Title Case of 2026-12-08: "It has been established as a rule text format
 * is Sentence case through out YuhShi ecosystem"): every title, menu, row, tab, button and label starts with a capital
 * and every other word is small, except names. Names keep their capitals: Yuh names and YuhShi, the names of places,
 * languages, days and months, other companies' products (Google, iPhone), the named day World Exchange Day, words in
 * capitals (API, PIN, QR) and words with a capital inside (iPhone, YuhMPay).
 */
const KEPT_NAMES = [
  'YuhShi', 'YuhShi Day', 'YuhShi Courses', 'YuhShi Tutors', 'World Exchange Day', 'Gift Pass', 'Gift Circle', 'Gift Circles', 'Google', 'Google Cloud', 'Google Play', 'Apple', 'App Store', 'Microsoft', 'Android', 'iPhone', 'iPad', 'Mac', 'Windows',
  'Safari', 'Chrome', 'Firefox', 'Edge', 'Samsung', 'KLIPY', 'Epidemic Sound', 'Pixabay', 'Wi-Fi', 'Bluetooth', 'Bing', 'English', 'Arabic', 'French',
  'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday', 'January', 'February', 'March', 'April', 'May', 'June', 'July',
  'August', 'September', 'October', 'November', 'December', 'Orbit Mark', 'Continue with YuhShi', 'Kind Words', 'Language Bridge', 'CruxOmni Group', 'M-Pesa', 'Watch later', 'Community Guidelines', 'Privacy Policy', 'Terms of Service', 'Cookie Policy', 'I',
  'Americas',
];
// Places, languages and every registered name keep their capitals in sentence case.
let extraNames: string[] = [
  ...(namesForCase as { names: { name: string }[] }).names.map((n) => n.name),
  ...(placesForCase as { places: { name: string }[] }).places.map((p) => p.name),
  ...(languagesForCase as { languages: { name: string }[] }).languages.map((l) => l.name),
];
/** More names to keep (the places and languages registers add theirs), longest first so "South Africa" wins over "South". */
export function keepNames(names: readonly string[]): void {
  extraNames = [...new Set([...extraNames, ...names])];
}
const isNameWord = (w: string) => /^(Yuh|G-Yuh|a YuhShi)/.test(w) || /^[\p{Lu}\d][\p{Lu}\d&+-]+$/u.test(w) || /^\p{L}+\p{Lu}/u.test(w);

/** Where the kept names sit in a label, as [start, end) ranges. */
function nameRanges(label: string): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (const n of [...KEPT_NAMES, ...extraNames].sort((a, b) => b.length - a.length)) {
    let at = label.indexOf(n);
    while (at >= 0) {
      const before = at === 0 || !/[\p{L}\p{N}]/u.test(label[at - 1]!);
      const after = at + n.length >= label.length || !/[\p{L}\p{N}]/u.test(label[at + n.length]!);
      if (before && after && !out.some(([s, e]) => at < e && at + n.length > s)) out.push([at, at + n.length]);
      at = label.indexOf(n, at + 1);
    }
  }
  return out;
}

/** Plan words that are part of a name after a Yuh name: YuhPass Plus, YuhShi Lite. */
const PLAN_WORDS = new Set(['Plus', 'Pro', 'Max', 'Fam', 'Life', 'Lite', 'Support']);

/**
 * Writes a label in sentence case: names kept, a word after a full stop kept, and every other capitalised word made
 * small. It never adds a capital (a piece of a sentence such as "from {count} people" stays as it is).
 */
export function toSentenceCase(label: string): string {
  // Names, and placeholders such as {name}, are never changed.
  const kept = [...nameRanges(label), ...[...label.matchAll(/\{[^}]*\}/g)].map((m) => [m.index!, m.index! + m[0].length] as [number, number])];
  let first = true;
  let prev = '';
  return label.replace(/[\p{L}][\p{L}\p{M}'’]*/gu, (word, at: number) => {
    const isFirst = first;
    first = false;
    const before = label.slice(0, at);
    const afterStop = /[.?!]\s+$/.test(before) || /^\s*$/.test(before);
    const afterYuh = /^(Yuh|G-Yuh)/.test(prev);
    prev = word;
    if (isFirst || afterStop || word.length === 1) return word;
    if (kept.some(([s, e]) => at >= s && at < e) || isNameWord(word) || (afterYuh && PLAN_WORDS.has(word))) return word;
    return /^\p{Lu}[\p{Ll}\p{M}'’]*$/u.test(word) ? word.charAt(0).toLowerCase() + word.slice(1) : word;
  });
}

/** The words of a label that break sentence case, or [] when it is right. */
export function sentenceCaseProblems(label: string): string[] {
  const right = toSentenceCase(label);
  if (right === label) return [];
  const a = label.split(/\s+/);
  const b = right.split(/\s+/);
  return a.filter((w, i) => w !== b[i]);
}

/**
 * Sentence case from words typed in any case ("STREET food", "street Food" → "Street food"): everything made small,
 * then names given back their own capitals (places, languages, Yuh names) and the first letter made a capital. Used
 * for YuhTopics, which people type.
 */
export function sentenceFromAnyCase(text: string): string {
  let out = text.toLocaleLowerCase();
  for (const n of [...KEPT_NAMES, ...extraNames].filter((x) => x.length > 1).sort((a, b) => b.length - a.length)) {
    const low = n.toLocaleLowerCase();
    let at = out.indexOf(low);
    while (at >= 0) {
      const before = at === 0 || !/[\p{L}\p{N}]/u.test(out[at - 1]!);
      const after = at + low.length >= out.length || !/[\p{L}\p{N}]/u.test(out[at + low.length]!);
      if (before && after) out = out.slice(0, at) + n + out.slice(at + low.length);
      at = out.indexOf(low, at + low.length);
    }
  }
  return out.replace(/^(\P{L}*)(\p{L})/u, (_m, lead: string, c: string) => lead + c.toLocaleUpperCase());
}
