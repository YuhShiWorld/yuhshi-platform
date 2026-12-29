import names from '../../../registers/names.v1.json';

/**
 * Search finds Yuh names by their plain words (menu-order, LOCKED, improvement 2: "groups" finds YuhKin, "feedback"
 * finds YuhFeedback), from the names register. Given the words a menu item shows, returns the plain word of every Yuh
 * name inside them (not the description, which would find too much), for the search's `also`. Names sort and show exactly as written; only the
 * search learns these words.
 */
type Named = { name: string; plainWord?: string; description?: string };
const ALL: Named[] = [...((names as { names: Named[] }).names ?? [])].filter((n) => n.name && n.plainWord);
const BY = new Map(ALL.map((n) => [n.name.toLowerCase(), n]));
// Two-word names first ("YuhShi Course"), so their second word is not lost.
const YUH = /\bYuhShi (?:Course|Tutor)s?\b|\bYuh[\p{Lu}][\p{L}]*/gu;

export function plainWordsFor(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(YUH)) {
    // "YuhReplies" and "YuhComments" are plurals of names in the register.
    const word = m[0].toLowerCase();
    const n = BY.get(word) ?? BY.get(word.replace(/ies$/, 'y')) ?? BY.get(word.replace(/s$/, ''));
    if (n?.plainWord) out.push(n.plainWord);
  }
  return out;
}
