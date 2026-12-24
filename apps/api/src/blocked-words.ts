/**
 * The words no username may hold and no random code may spell (Username Framework 2; registers/addresses.v1.json).
 * The words come only from published lists with an open licence (blocked-words.v1.json, built by
 * scripts/build-blocked-words.py), English and Arabic first. They stay on the server: the app never holds them.
 */
import data from './blocked-words.v1.json';

const inside = data.inside;
const whole = new Set(data.whole);
const review = new Set(Object.keys(data.review));
const safe = data.safe;

/** Digits people write in place of letters. */
const DIGITS: Record<string, string> = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b', 9: 'g' };
const asLetters = (s: string) => s.replace(/[0-9]/g, (d) => DIGITS[d] ?? '');
/** fuuuck reads as fuck; two of a letter stay two, as in "cook". */
const squeezed = (s: string) => s.replace(/([a-z])\1{2,}/g, '$1');

const holds = (s: string) => {
  let rest = s;
  for (const w of safe) rest = rest.split(w).join('.');
  return inside.some((w) => rest.includes(w));
};
/** The parts between full stops and underscores, each also without the numbers round it (word99), and the whole. */
const partsOf = (name: string) => [...name.split(/[._]+/), name.replace(/[._]/g, '')].flatMap((p) => [p, p.replace(/^\d+|\d+$/g, '')]).filter(Boolean);

/**
 * `notAllowed`: an offensive word. `review`: a person looks first, because it is also somebody's real name, or because
 * it reads as an offensive word only with numbers in place of letters. Null: fine.
 */
export function wordVerdict(username: string): 'notAllowed' | 'review' | null {
  const name = username.toLowerCase();
  const bare = name.replace(/[._]/g, '');
  const parts = partsOf(name);
  if (holds(bare) || holds(squeezed(bare)) || parts.some((p) => whole.has(p) || whole.has(squeezed(p)))) return 'notAllowed';
  if (parts.some((p) => review.has(p))) return 'review';
  const read = squeezed(asLetters(bare));
  if (/\d/.test(bare) && (holds(read) || name.split(/[._]+/).some((p) => /\d.*[a-z]/.test(p) && whole.has(asLetters(p))))) return 'review';
  return null;
}

/** Whether a random code would spell one of the words, also with numbers read as letters. */
export function codeSpells(code: string): boolean {
  const read = code.replace(/[0-9]/g, (d) => ({ 6: 'g', 2: 'z' })[d] ?? DIGITS[d] ?? d);
  return data.codes.some((w) => code.includes(w) || read.includes(w));
}
