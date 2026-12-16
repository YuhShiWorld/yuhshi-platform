import meetRegister from '../../../registers/meet.v1.json';

/**
 * YuhMeet, YuhInterests, YuhMissions and YuhSpotlight (MVP2, owner 2026-12-16; registers/meet.v1.json). The app and
 * the server read the rules, interests and missions here.
 */
export const meet = meetRegister;
export type InterestId = (typeof meetRegister.interests)[number]['id'];
export type Mission = (typeof meetRegister.missions.list)[number];

export const INTEREST_IDS: readonly string[] = meetRegister.interests.map((i) => i.id);

/** The YuhTopics an interest plays: its own topics, compared the way YuhTopics are (any case and spacing). */
export function topicsOf(interest: string): string[] {
  return meetRegister.interests.find((i) => i.id === interest)?.topics ?? [];
}

/** Only known interests, each once, at most the register's limit: what the server keeps for a person. */
export function cleanInterests(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  const out: string[] = [];
  for (const x of list) if (typeof x === 'string' && INTEREST_IDS.includes(x) && !out.includes(x)) out.push(x);
  return out.slice(0, meetRegister.meet.interestsMax);
}

/**
 * The order YuhMeet shows people in: more shared interests first, then a fresh order each day (a stable hash of the
 * day and the person), never popularity, counts or ranks.
 */
export function meetOrder<T extends { userId: string; interests: string[] }>(people: T[], mine: string[], day: string): T[] {
  const hash = (s: string) => {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    return h >>> 0;
  };
  const shared = (p: T) => p.interests.filter((i) => mine.includes(i)).length;
  return [...people].sort((a, b) => shared(b) - shared(a) || hash(day + a.userId) - hash(day + b.userId));
}
