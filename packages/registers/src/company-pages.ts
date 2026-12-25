import register from '../../../registers/company-pages.v1.json';
import { postChecks, blocksOf, type Check } from './blog';
import { sentenceCaseProblems } from './case';

/** What YuhShi says about itself on yuhshi.com: open roles and newsroom stories (registers/company-pages.v1.json). */
export const companyPages = register;
export type CompanyKind = 'role' | 'story';
export type Hours = 'full' | 'part' | 'contract';
export const HOURS_WORDS: Record<Hours, string> = { full: 'Full time', part: 'Part time', contract: 'Contract' };
export interface CompanyDraft {
  title: string;
  summary: string;
  words: string;
  /** Roles only. */
  team: string;
  place: string;
  /** Done from home; otherwise `place` is where. */
  remote: boolean;
  /** Where the person can live, as country codes; empty: anywhere. */
  countries: string[];
  hours: Hours;
  pay: string;
  /** The last day to apply, yyyy-mm-dd, or null. */
  closes: string | null;
  /** Stories only: when it may be seen, or null for as soon as it is approved. */
  showAt: string | null;
  /** The YuhBlog post about the same thing, by its address word. */
  post: string | null;
}
export const EMPTY_DRAFT: CompanyDraft = { title: '', summary: '', words: '', team: '', place: '', remote: true, countries: [], hours: 'full', pay: '', closes: null, showAt: null, post: null };

/** The moment a role's last day has ended everywhere in the world (the last time zone is 12 hours behind UTC). */
export const closesAt = (day: string) => Date.parse(`${day}T00:00:00Z`) + 36 * 3_600_000;
export const isClosed = (d: { closes: string | null }, now: Date) => d.closes !== null && now.getTime() >= closesAt(d.closes);

/** What to fix, in plain words; YuhBlog's own checks, and what a role must say. */
export function companyChecks(kind: CompanyKind, d: CompanyDraft, now: Date): Check[] {
  const L = register.limits;
  // A role or a story has no cover picture and no topics of its own.
  const out = postChecks({ title: d.title, summary: d.summary, words: d.words, cover: { id: 'none', alt: 'no picture here' }, topics: ['none'] }).filter((c) => c.id !== 'title-length');
  const title = d.title.trim();
  if (title.length < L.titleMin || title.length > L.titleMax) out.unshift({ id: 'title-length', words: `The title is ${title.length} characters; keep it between ${L.titleMin} and ${L.titleMax}.`, blocks: true });
  if (blocksOf(d.words).some((b) => b.t === 'picture' || b.t === 'video')) out.push({ id: 'pictures', words: 'Pictures and videos belong in YuhBlog. Take them out here and link to the post.', blocks: true });
  if (kind === 'role') {
    if (!d.team.trim()) out.push({ id: 'team', words: 'Say which team it is in.', blocks: true });
    else if (sentenceCaseProblems(d.team).length) out.push({ id: 'team-case', words: 'Write the team in sentence case.', blocks: true });
    if (!d.place.trim()) out.push({ id: 'place', words: 'Say where the work is done.', blocks: true });
    if (d.pay.trim().length < L.payMin) out.push({ id: 'pay', words: 'Say what it pays. Every role does.', blocks: true });
    if (isClosed(d, now)) out.push({ id: 'closes', words: 'The last day to apply has passed.', blocks: true });
  }
  return out;
}
