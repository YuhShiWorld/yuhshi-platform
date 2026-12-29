/**
 * Pretend languages for the screen checks (language system brief, section 9, stage L2): a long one with accents and
 * joined-up words, a tall one with marks stacked above and below, and one written right to left. They are made
 * from the English words on the spot, nobody can choose them, and only a preview build ever makes one. A screen that
 * holds in all three is ready for a language before that language is written.
 */
import { en } from './packs/en';
import { keepPack } from './made';

/** The codes for pretend languages that `Intl` accepts (CLDR's own two, and one of the same kind). */
export const PSEUDO = { 'en-XA': 'long', 'en-XB': 'tall', 'ar-XB': 'rtl' } as const;
export type PseudoCode = keyof typeof PSEUDO;
export const isPseudo = (code: string | null | undefined): code is PseudoCode => !!code && Object.hasOwn(PSEUDO, code);

const ACCENTS: Record<string, string> = { a: 'á', c: 'ç', d: 'ð', e: 'ë', g: 'ğ', i: 'ï', l: 'ł', n: 'ñ', o: 'ö', r: 'ř', s: 'š', t: 'ť', u: 'ü', y: 'ý', z: 'ž', A: 'Å', E: 'É', I: 'Î', O: 'Ø', S: 'Š', U: 'Û' };
const RIGHT = 'ابتثجحخدذرزسشصضطظعغفقكلمنهوي';
/** Never changed, as in every real language: {placeholders}, addresses, @names, #tags and anything with a Yuh name in it. */
const KEPT = /(\{\w+\}|https?:\S+|[\w.-]+@[\w.-]+|[@#][\w.]*\w|\S*Yuh\S*|[\w.]*yuhshi\.com\S*|<[^>]+>)/;
/** How much longer: 40%, and at least four letters more for a short label, as "Undo" becomes "Rückgängig". */
const longer = (letters: number) => Math.max(letters + 4, Math.ceil(letters * 1.4));

function stretch(word: string): string {
  const letters = [...word];
  const at = Math.max(1, letters.findIndex((c, i) => i > 0 && 'aeiouy'.includes(c)));
  const more = 'eronesti';
  let need = longer(letters.length) - letters.length;
  const add: string[] = [];
  while (need-- > 0) add.push(more[add.length % more.length]!);
  return [...letters.slice(0, at + 1), ...add, ...letters.slice(at + 1)].join('');
}
/** Two plain neighbours written as one word, the way German and Finnish do. */
function joined(text: string): string {
  let done = false;
  return text.split(' ').length < 4 ? text : text.replace(/\b([a-z]{4,9}) ([a-z]{4,9})\b/g, (all, a: string, b: string) => (done ? all : ((done = true), a + b)));
}
function plain(text: string, how: (typeof PSEUDO)[PseudoCode]): string {
  // Arabic and Hebrew say things in about the same room as English: only the direction and the letters change.
  if (how === 'rtl') return text.replace(/[A-Za-z]/g, (c) => RIGHT[(c.toLowerCase().charCodeAt(0) - 97) % RIGHT.length]!);
  if (how === 'tall') return text.replace(/[aeiouAEIOU]/g, (c) => `${c}\u0323\u0302\u0309`);
  // Only the longest word of each few grows, so a sentence is 40% longer and a label is never shorter than a real one.
  const total = text.match(/[A-Za-z]/g)?.length ?? 0;
  let left = longer(total) - total;
  const out = joined(text).replace(/[A-Za-z]{3,}/g, (word) => {
    if (left <= 0) return word;
    const s = stretch(word);
    left -= s.length - word.length;
    return s;
  });
  return out.replace(/[A-Za-z]/g, (c) => ACCENTS[c] ?? c);
}
export function pseudoText(text: string, code: PseudoCode): string {
  return text.split(KEPT).map((part, i) => (i % 2 ? part : plain(part, PSEUDO[code]))).join('');
}
/** Makes the pretend language, ready to be used like any other.. The filters keep their names. */
export function makePseudo(code: PseudoCode): void {
  keepPack(code, Object.fromEntries(Object.entries(en).map(([k, v]) => [k, k.startsWith('editor.filter.') ? v : pseudoText(v, code)])));
}
