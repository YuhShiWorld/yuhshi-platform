// RATING (owner, 2026-12-17, LOCKED; registers/translation.v1.json): rate this translation, in the Language Bridge.
import translationRegister from '../../../registers/translation.v1.json';
import cultureRegister from '../../../registers/culture-notes.v1.json';

export const translation = translationRegister;
export type TranslationChoice = (typeof translationRegister.choices)[number];
export type TranslationReason = (typeof translationRegister.reasons)[number];

/** Whether to translate a text written in `from` for this reader: never for languages they understand, then their choice for that language, else ask (a tap). */
export function translateChoice(from: string, o: { understood: readonly string[]; reading: string; choices: Record<string, TranslationChoice> }): TranslationChoice {
  const base = (l: string) => l.toLowerCase().split('-')[0]!;
  if (base(from) === base(o.reading) || o.understood.map(base).includes(base(from))) return 'never';
  return o.choices[base(from)] ?? 'ask';
}

export const isLow = (stars: number) => stars <= translationRegister.rating.lowUpTo;

/** The parts of a text kept as written in every translation: @usernames, #tags and Yuh names. */
export function keptAsWritten(text: string): string[] {
  return [...new Set(text.match(/(?:@[a-z0-9._]{2,30}|#[\p{L}\p{N}_]+|\bYuhShi (?:Course|Tutor)s?\b|\bYuh[A-Z][A-Za-z]+\b|\bG-YuhGo\b)/gu) ?? [])];
}

/** A translation lost something that must be kept (a name, tag or Yuh name went missing). */
export function lostKept(original: string, translated: string): string[] {
  return keptAsWritten(original).filter((k) => !translated.includes(k));
}

export const cultureNotes = cultureRegister;

/**
 * Culture notes (RATING, improvement 10): the notes whose phrases are in these words, as whole words with case and
 * accents folded, longest phrase first so "faire la bise" wins over "la bise". Each note once.
 */
export function cultureNotesIn(text: string): { id: string; place: string; phrase: string }[] {
  const fold = (s: string) => s.normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase();
  const t = ` ${fold(text).replace(/[^\p{L}\p{N}']+/gu, ' ')} `;
  const out: { id: string; place: string; phrase: string }[] = [];
  for (const n of cultureRegister.notes) {
    const hit = [...n.phrases].sort((a, b) => b.length - a.length).find((p) => t.includes(` ${fold(p)} `));
    if (hit) out.push({ id: n.id, place: n.place, phrase: hit });
  }
  return out;
}

/**
 * The checks a retranslation must pass before it replaces the old one (RATING, improvement 7: "retranslates and
 * retests it"): not empty, not the same as before, everything kept as written still there (and the writer's own
 * kept words), and a length that fits the original. Returns the failed checks; none means it passes.
 */
export function retranslationChecks(o: { original: string; before: string; after: string; keep?: readonly string[] }): string[] {
  const failed: string[] = [];
  const after = o.after.trim();
  if (!after) failed.push('empty');
  if (after === o.before.trim()) failed.push('unchanged');
  if (lostKept(o.original, after).length || (o.keep ?? []).some((k) => o.original.includes(k) && !after.includes(k))) failed.push('kept-as-written');
  const ratio = after.length / Math.max(1, o.original.trim().length);
  if (o.original.trim().length >= 12 && (ratio < 0.3 || ratio > 3.5)) failed.push('length');
  return failed;
}
