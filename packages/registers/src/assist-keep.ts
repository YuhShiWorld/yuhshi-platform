// "Notify me only when Ama goes live", said to YuhAssist (Keep up settings, improvement 9; build session M1): found on
// the phone from the names of the people kept up with and the pack's own words. It only fills in the choice to check.
import { standsIn } from './arabic';
import { foldForSearch } from './find';
import type { KeepUpPreset } from './keepup';

const wordsOf = (text: string) => foldForSearch(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean).join(' ');
const listOf = (text: string) => text.split(',').map(wordsOf).filter(Boolean);
const stands = (text: string, phrase: string) => ` ${text} `.includes(` ${phrase} `);
/** Looked for in this order: "no alerts" before "alerts", "only live" before "everything". */
export const KEEP_WORDS = ['nothing', 'live-only', 'weekly', 'daily', 'quiet', 'yarns', 'videos', 'everything'] as const satisfies readonly KeepUpPreset[];

/** Who and what is meant, or null when it isn't about somebody's alerts. `preset` is null when only a person is clear. */
export function keepRequest<T>(question: string, people: readonly T[], names: (p: T) => readonly (string | null | undefined)[], t: (key: string) => string): { person: T; preset: KeepUpPreset | null } | null {
  const text = wordsOf(question);
  if (!listOf(t('assist.keepWords.about')).some((p) => standsIn(text, p))) return null;
  // The longest name that stands in the words wins; a first name counts only when one person has it.
  const all = people.flatMap((person) => names(person).filter((n): n is string => !!n).flatMap((n) => {
    const full = wordsOf(n);
    const first = full.split(' ')[0]!;
    return first !== full && first.length > 1 ? [{ person, name: full, own: true }, { person, name: first, own: false }] : [{ person, name: full, own: true }];
  })).filter((x) => x.name && stands(text, x.name)).sort((a, b) => Number(b.own) - Number(a.own) || b.name.length - a.name.length);
  const best = all[0];
  if (!best || all.some((x) => x.name === best.name && x.own === best.own && x.person !== best.person)) return null;
  // The name itself is not a request: someone called "Live" doesn't mean only Live.
  const rest = ` ${text} `.replace(` ${best.name} `, ' ').trim();
  return { person: best.person, preset: KEEP_WORDS.find((k) => listOf(t(`assist.keepWords.${k}`)).some((p) => standsIn(rest, p))) ?? null };
}
