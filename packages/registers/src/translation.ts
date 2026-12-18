// RATING (owner, 2026-12-17, LOCKED; registers/translation.v1.json): rate this translation, in the Language Bridge.
import translationRegister from '../../../registers/translation.v1.json';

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
  return [...new Set(text.match(/(?:@[a-z0-9._]{2,30}|#[\p{L}\p{N}_]+|\bYuh[A-Z][A-Za-z]+\b|\bG-YuhGo\b)/gu) ?? [])];
}

/** A translation lost something that must be kept (a name, tag or Yuh name went missing). */
export function lostKept(original: string, translated: string): string[] {
  return keptAsWritten(original).filter((k) => !translated.includes(k));
}
