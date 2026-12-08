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
