// Wings: a quick reaction to a turn in a YuhShi (registers/turn-wings.v1.json; Master Blueprint L23).
import register from '../../../registers/turn-wings.v1.json';

export const turnWings = register;
export type WingKind = 'thanks' | 'well-done' | 'beautiful' | 'more';
export type Wing = { kind: WingKind; lang: string; form: number };
export const WING_KINDS = register.kinds.map((k) => k.id) as WingKind[];
const PHRASES = register.phrases as Record<string, Record<WingKind, string[]>>;

const base = (lang: string) => lang.split('-')[0]!.toLowerCase();
/** The phrase as its speaker says it; null when it isn't one of YuhShi's. */
export const wingPhrase = (w: { kind: unknown; lang: unknown; form: unknown }): string | null =>
  typeof w.lang === 'string' && Object.hasOwn(PHRASES, w.lang) && WING_KINDS.includes(w.kind as WingKind) && Number.isInteger(w.form) ? (PHRASES[w.lang]![w.kind as WingKind][w.form as number] ?? null) : null;

/** The languages a person can answer in: the ones they speak, then the app's, then English when neither is listed. */
export function wingLanguages(speaks: readonly string[], app: string): string[] {
  const has = [...speaks, app].map(base).filter((l) => Object.hasOwn(PHRASES, l));
  return has.length ? [...new Set(has)] : ['en'];
}
/** Every wing in one language, each form on its own. */
export const wingsIn = (lang: string): Array<Wing & { phrase: string }> => WING_KINDS.flatMap((kind) => (PHRASES[lang]?.[kind] ?? []).map((phrase, form) => ({ kind, lang, form, phrase })));
