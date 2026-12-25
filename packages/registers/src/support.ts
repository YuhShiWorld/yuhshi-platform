// YuhSupport, the Help centre and live help (registers/support.v1.json; build session M1).
import register from '../../../registers/support.v1.json';
import { assist, assistFind, type AssistFact, type AssistWords } from './assist';
import { findMatches } from './find';

export const support = register;
export type SupportTopic = string;
export const isTopic = (x: unknown): x is SupportTopic => typeof x === 'string' && support.topics.includes(x);
export type CaseState = 'open' | 'answered' | 'closed';

const facts = new Map(assist.facts.map((f) => [f.id, f]));
/** The Help centre's answers, in their groups. */
export const helpGroups: Array<{ id: string; facts: AssistFact[] }> = support.helpCentre.groups.map((g) => ({ id: g.id, facts: g.facts.map((id) => facts.get(id)!) }));

/** What the Help centre finds: titles by the one search rule, then answers that fit a question. */
export function helpFind(query: string, w: AssistWords): AssistFact[] {
  const here = helpGroups.flatMap((g) => g.facts);
  const titles = findMatches(here, query, { name: (f) => w(`assist.q.${f.id}`) });
  return [...new Set([...titles, ...assistFind(query, w).filter((f) => here.includes(f))])];
}

const DAY = 86_400_000;
/** A closed case the person can still reopen (`desk.reopenDays`); a joined case never. */
export function canReopen(c: { state: CaseState; closedAt: string | Date | null; merged?: boolean }, now: Date): boolean {
  if (c.merged || c.state !== 'closed') return false;
  return !c.closedAt || now.getTime() - new Date(c.closedAt).getTime() <= support.desk.reopenDays * DAY;
}

/** The answers YuhAssist found for what someone wrote, without the ones about danger or about support itself. */
export function assistAnswers(words: string, w: AssistWords, max = 2, also?: AssistWords): AssistFact[] {
  if (!words.trim()) return [];
  // People often mix languages: with nothing found in their own, the English words are tried too (`also`).
  const own = assistFind(words, w);
  const found = own.length || !also ? own : assistFind(words, also);
  if (found[0]?.id === 'safety') return [];
  return found.filter((f) => f.id !== 'safety' && !support.helpCentre.notHere.includes(f.id)).slice(0, max);
}

/** The topic YuhAssist thinks fits; only ever offered, never chosen for the person. */
export function topicGuess(words: string, w: AssistWords, also?: AssistWords): SupportTopic | null {
  const topics = support.assist.topics as Record<string, string>;
  for (const f of assistAnswers(words, w, 3, also)) if (topics[f.id] && isTopic(topics[f.id])) return topics[f.id]!;
  return null;
}

/**
 * Saved replies for the desk: the answers of the YuhAssist register (the Help centre's words), those that fit the
 * person's words first, then A–Z by question (rule 42). `fits` marks the ones YuhAssist found.
 */
export function savedReplies(words: string, w: AssistWords, collate: (a: string, b: string) => number = (a, b) => a.localeCompare(b)): Array<{ id: string; fits: boolean }> {
  const fit = assistAnswers(words, w, 3).map((f) => f.id);
  const rest = helpGroups.flatMap((g) => g.facts).filter((f) => !fit.includes(f.id) && f.id !== 'safety').sort((a, b) => collate(w(`assist.q.${a.id}`), w(`assist.q.${b.id}`)));
  return [...fit.map((id) => ({ id, fits: true })), ...rest.map((f) => ({ id: f.id, fits: false }))];
}

/** The team a chat goes to first: danger to safety, "Something else" to anyone (no team of its own). */
export function teamFor(topic: string, urgent: boolean): string {
  return urgent ? 'safety' : support.assigning.teams.includes(topic) ? topic : 'any';
}
/** The team YuhAssist would pass this chat to, from what the person wrote; only ever offered to a helper. */
export function teamGuess(factId: string | null): string | null {
  const topic = factId ? (support.assist.topics as Record<string, string>)[factId] : undefined;
  return topic && support.assigning.teams.includes(topic) ? topic : null;
}

export type SupportLine = { id: string; kind: string; name: string | null; to: string | null; team: string | null; at: string };
/** Lines in a row fold once there are `changes.foldFrom` of them; the newest `foldKeeps` always show. */
export function foldLines<T>(lines: T[], open: boolean): { hidden: number; shown: T[] } {
  const C = support.changes;
  return open || lines.length < C.foldFrom ? { hidden: 0, shown: lines } : { hidden: lines.length - C.foldKeeps, shown: lines.slice(-C.foldKeeps) };
}
/** A change in words, in the reader's language. A helper without a name yet is "YuhSupport". */
export function supportLine(e: { kind: string; name: string | null; to: string | null; team: string | null }, t: (key: string, vars?: object) => string): string {
  const team = e.team && support.assigning.teams.includes(e.team) ? t(`support.teamName.${e.team}`) : null;
  const key = !team && (e.kind === 'moved' || e.kind === 'passing') ? `${e.kind}Plain` : e.kind;
  return t(`support.line.${key}`, { name: e.name ?? 'YuhSupport', to: e.to ?? 'YuhSupport', team: team ?? '' });
}
