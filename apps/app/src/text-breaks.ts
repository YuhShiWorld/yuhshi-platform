/**
 * Long names break only at full stops or underscores (rule 13): an invisible break chance after each one that has more
 * letters after it, so "@someone.with.a.long.username" wraps between its parts, never inside one.
 */
export const breakable = (words: string): string => words.replace(/([._])(?=[^\s._])/gu, '$1\u200B');

/**
 * Which way the words read, from their first letter that has a direction (Arabic, Hebrew and the like read right to
 * left), whatever language the app is in: an English card in the Arabic app keeps its question mark at the end.
 */
export const directionOf = (words: string): 'ltr' | 'rtl' => {
  const m = /[\p{L}]/u.exec(words);
  return m && /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/u.test(m[0]) ? 'rtl' : 'ltr';
};

/** Keeps a Latin name, a date or a price in its own direction inside right-to-left words (Unicode isolates). */
export const isolate = (t: string): string => `\u2068${t}\u2069`;
