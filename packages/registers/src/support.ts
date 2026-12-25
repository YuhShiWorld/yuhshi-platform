// YuhSupport, the Help centre and live help (registers/support.v1.json; build session M1).
import register from '../../../registers/support.v1.json';
import { assist, assistFind, phraseScore, type AssistFact, type AssistWords } from './assist';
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

// ---------- Which service and which area a ticket is about (registers/support.v1.json routing; owner, 2026-12-25) ----------
export type SupportItemKind = 'order' | 'payment' | 'event' | 'session';
export type SupportArea = { id: string; team?: string; item?: string };
export type SupportService = { id: string; topic: string; team: string; screens: string[]; areas: SupportArea[] };
/** What a ticket is about: "yuhmarket" and "refund". */
export type About = { service: string; area: string };
const R = support.routing;
export const supportServices = R.services as SupportService[];
const service = (id: string) => supportServices.find((s) => s.id === id);
/** The areas of a service: its own, then the ones every service has. */
export function areasOf(serviceId: string): SupportArea[] {
  const s = service(serviceId);
  return s ? [...s.areas, ...R.everyService.filter((id) => !s.areas.some((a) => a.id === id)).map((id) => ({ id }))] : [];
}
export const isAbout = (s: unknown, a: unknown): boolean => typeof s === 'string' && typeof a === 'string' && areasOf(s).some((x) => x.id === a);
export const aboutKey = (a: About) => `${a.service}/${a.area}`;
export function aboutOf(key: unknown): About | null {
  const [s, a, more] = typeof key === 'string' ? key.split('/') : [];
  return more === undefined && isAbout(s, a) ? { service: s!, area: a! } : null;
}
/** The kind of thing of their own the person can add in this area, if any. */
export function itemKind(a: About): SupportItemKind | null {
  return (areasOf(a.service).find((x) => x.id === a.area)?.item as SupportItemKind | undefined) ?? null;
}
/** Teams a lead chooses helpers for never have a backup: their leads are it. */
export const mayBackUp = (team: string) => support.assigning.teams.includes(team) && team !== 'safety' && !support.assigning.sensitive.includes(team);
/** Where a ticket goes: its topic, team and backup, as they start or as a lead set them (`set`). Danger always goes to safety. */
export function routeOf(a: About, urgent = false, set?: { team: string; backup: string | null } | null): { topic: string; team: string; backup: string | null; fast: boolean } {
  const s = service(a.service);
  const team = set?.team ?? areasOf(a.service).find((x) => x.id === a.area)?.team ?? s?.team ?? 'any';
  const backup = set ? set.backup : ((R.backup.teams as Record<string, string>)[team] ?? null);
  return { topic: s?.topic ?? 'other', team: urgent ? 'safety' : team, backup: urgent || !mayBackUp(team) || backup === team ? null : backup, fast: R.fast.areas.includes(a.area) };
}
/** The service a YuhFeedback service (and so a screen) belongs to. */
export const serviceFor = (feedbackService: string): string | null => supportServices.find((s) => s.screens.includes(feedbackService))?.id ?? null;

/**
 * What YuhAssist thinks a ticket is about, on the person's phone: a Yuh name they wrote, then an area's own words, then
 * the answers it found. Only ever offered. With a service already chosen it only looks for the area.
 */
export function aboutGuess(text: string, w: AssistWords, also?: AssistWords, chosen?: string | null): { service: string; area: string | null } | null {
  if (!text.trim()) return null;
  const look = (words: AssistWords) => {
    if (assistFind(text, words)[0]?.id === 'safety') return 'danger' as const;
    const named = chosen ?? supportServices.map((s) => ({ s, n: phraseScore(text, words(`support.serviceWords.${s.id}`)) })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n)[0]?.s.id ?? null;
    const scored = (named ? supportServices.filter((s) => s.id === named) : supportServices)
      .flatMap((s) => areasOf(s.id).filter((a) => named || !R.everyService.includes(a.id)).map((a) => ({ service: s.id, area: a.id, n: phraseScore(text, words(`support.areaWords.${a.id}`)) })))
      .filter((x) => x.n > 0)
      .sort((a, b) => b.n - a.n || Number(R.assist.weak.includes(a.area)) - Number(R.assist.weak.includes(b.area)));
    const best = scored[0];
    if (named) return { service: named, area: best?.area ?? null };
    // The same area in several services goes to its home, if it has one.
    const home = best && ((R.assist.homes as Record<string, string>)[best.area] ?? (supportServices.filter((s) => s.areas.some((a) => a.id === best.area)).length === 1 ? best.service : null));
    if (best && home) return { service: home, area: best.area };
    for (const f of assistFind(text, words)) {
      const a = aboutOf((R.assist.facts as Record<string, string>)[f.id]);
      if (a) return a;
    }
    return null;
  };
  const own = look(w);
  const found = own ?? (also ? look(also) : null);
  if (found === 'danger') return null;
  // The service is known in their language, what about it only in English.
  return found && !found.area && also ? (aboutGuess(text, also, undefined, found.service) ?? found) : found;
}
