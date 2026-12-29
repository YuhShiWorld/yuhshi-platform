import register from '../../../registers/exhibitions.v1.json';
import type { Check } from './checks';

/** The rules of an exhibition (registers/exhibitions.v1.json): works from portfolios, put together by one person. */
export const exhibitions = register;
export type ExhibitionReason = 'misleading' | 'contact' | 'not-theirs' | 'unkind' | 'unclear';
export type Answer = 'waiting' | 'yes' | 'no';
export type ShowDraft = { title: string; about: string; opens: string; closes: string | null; works: ReadonlyArray<{ answer: Answer; label: string }> };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const size = (s: string) => [...s.trim()].length;
const after = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
export const isDay = (d: unknown): d is string => typeof d === 'string' && DAY.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().startsWith(d);
/** The last day it may open, and the last day it may stay open. */
export const lastOpening = (today: string) => after(today, register.days.aheadMax);
export const lastClosing = (opens: string) => after(opens, register.days.openMax);

/** What a visitor finds on a day (UTC): not open yet, open, or over. */
export const standing = (x: { opens: string; closes: string | null }, today: string): 'coming' | 'open' | 'over' => (today < x.opens ? 'coming' : x.closes && today > x.closes ? 'over' : 'open');

/** What has to be right before it is sent to YuhShi (rule "before-sending"); the ids are the boxes. */
export function showChecks(d: ShowDraft, today: string): Check[] {
  const R = register;
  const out: Check[] = [];
  if (size(d.title) < R.words.titleMin) out.push({ id: 'title', field: 'title', level: 'error', words: 'It has no name yet.', fix: 'Give the exhibition a name.' });
  if (size(d.about) < R.words.aboutMin) out.push({ id: 'about', field: 'about', level: 'error', words: 'Visitors don’t know yet what it is about.', fix: `Say in at least ${R.words.aboutMin} characters what brings these works together.` });
  if (d.closes && d.closes < d.opens) out.push({ id: 'closes', field: 'closes', level: 'error', words: 'It closes before it opens.', fix: 'Choose a later last day.' });
  else if (d.closes && d.closes < today) out.push({ id: 'closes', field: 'closes', level: 'error', words: 'Its last day is over.', fix: 'Choose a later last day, or none.' });
  const yes = d.works.filter((x) => x.answer === 'yes').length;
  if (yes < R.works.min) out.push({ id: 'works', field: 'works', level: 'error', words: `An exhibition needs at least ${R.works.min} works that may hang.`, fix: 'Add works, or wait for their makers to say yes.' });
  else if (d.works.some((x) => x.answer === 'waiting')) out.push({ id: 'waiting', field: 'works', level: 'attention', words: 'Someone hasn’t answered yet, so their work isn’t in it.', fix: 'Send it now without that work, or wait for their answer.' });
  return out;
}
export const showPath = (id: string): string => register.onSite.address.replace('{id}', id);
