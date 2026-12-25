/**
 * HOME (owner, 2026-12-19, LOCKED; claude/patches/build-brief-2026-12-19-home.md): what YuhHome decides, kept apart
 * from drawing it so it is tested on its own. Who counts as new, the order of the page, the topic chips and what each
 * asks the server, the part of the day, the phrase of the day and the clocks of YuhWorld today.
 */
import { parts } from '@yuhshi/tokens';

/** The topic chips under the logo: For you, the YuhTopics they ask for, and Your country. */
import simple from '../../../registers/simple.v1.json';
import { yarnOrder, type YarnLike } from './yarns';

export type ChipId = 'for-you' | 'food' | 'music' | 'travel' | 'languages' | 'sport' | 'fashion' | 'faith' | 'country';
export const CHIPS: readonly ChipId[] = ['for-you', 'food', 'music', 'travel', 'languages', 'sport', 'fashion', 'faith', 'country'];

/** The YuhTopics and hashtags each chip finds (the server matches them without case, spaces or #). */
export const CHIP_TOPICS: Record<Exclude<ChipId, 'for-you' | 'country'>, readonly string[]> = {
  food: ['Food', 'Street food', 'What we eat', 'Cooking'],
  music: ['Music', 'Traditional music', 'Dance'],
  travel: ['Travel', 'Hometown', 'My neighbourhood'],
  languages: ['Language', 'Languages', 'Teach me a word'],
  sport: ['Sport', 'Sports', 'Football'],
  fashion: ['Fashion', 'Style'],
  faith: ['Faith', 'Prayer', 'Worship'],
};

/** What a video row asks for under a chip: the query after `/v1/videos/sets?` (format glints, by shape or call). */
export function rowQuery(row: 'drops' | 'glints' | 'vista', chip: ChipId, country: string | null): string {
  const base = row === 'drops' ? 'format=glints&source=any' : `format=glints&shape=${row === 'vista' ? 'wide' : 'vertical'}`;
  if (chip === 'country' && country) return `${base}&kind=country&country=${country}`;
  if (chip !== 'for-you' && chip !== 'country') return `${base}&kind=topic&topics=${encodeURIComponent(CHIP_TOPICS[chip].join(','))}`;
  return `${base}&kind=fresh`;
}

/**
 * Someone new (owner, 2026-12-19 01:32): in their first 7 days, or keeping up with fewer than 5. Meet someone now sits
 * at the top for them, under YuhYarns. Never for teen accounts; an account whose start is unknown is not new.
 */
export function isNewPerson(o: { joinedAt: string | null | undefined; keepUps: number | null; now: Date; teen: boolean }): boolean {
  if (o.teen) return false;
  const joined = o.joinedAt ? Date.parse(o.joinedAt) : NaN;
  const recent = Number.isFinite(joined) && o.now.getTime() - joined < parts.home.newDays * 86_400_000;
  const few = o.keepUps !== null && o.keepUps < parts.home.newKeepUps;
  return recent || few;
}

/** The blocks of YuhHome, top to bottom (brief section 4). Widgets and empty rows are left out where they draw. */
export type Block = 'yarns' | 'meet-top' | 'turn' | 'live' | 'finish' | 'world' | 'drops' | 'glints' | 'vista' | 'save' | 'learn' | 'market' | 'meet-end' | 'end';
/** Simple mode (registers/simple.v1.json) leaves some out until Show everything is tapped. */
export function blocksFor(o: { newPerson: boolean; offline: boolean; simple?: boolean }): Block[] {
  const all = allBlocks(o);
  return o.simple ? all.filter((b) => !simple.home.leavesOut.includes(b)) : all;
}
function allBlocks(o: { newPerson: boolean; offline: boolean }): Block[] {
  // Offline: what is on the phone comes first, and what needs a connection is left out.
  if (o.offline) return ['yarns', 'save', 'finish', 'glints', 'vista', 'learn', 'end'];
  return ['yarns', ...(o.newPerson ? (['meet-top'] as const) : []), 'turn', 'live', 'finish', 'world', 'drops', 'glints', 'vista', 'save', 'learn', ...(o.newPerson ? [] : (['market', 'meet-end'] as const)), 'end'];
}

/** Morning, afternoon, evening or night on this device's own clock. */
export type DayPart = 'morning' | 'afternoon' | 'evening' | 'night';
export function dayPart(hour: number): DayPart {
  if (hour >= 5 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 17) return 'afternoon';
  if (hour >= 17 && hour < 22) return 'evening';
  return 'night';
}

/** A place's time now in its own time zone ("19:42" and the hour), or null where the device can't say. */
export function timeIn(zone: string, now: Date, lang: string): { time: string; hour: number } | null {
  try {
    const time = new Intl.DateTimeFormat(lang, { hour: '2-digit', minute: '2-digit', timeZone: zone }).format(now);
    const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: zone }).format(now));
    return Number.isFinite(hour) ? { time, hour } : null;
  } catch {
    return null;
  }
}

/** The clocks of YuhWorld today: your own place first, then places from the page, each once, at most `parts.home.clocks`. */
export function clockPlaces(own: string | null, others: ReadonlyArray<string | null | undefined>): string[] {
  const out: string[] = [];
  for (const c of [own, ...others]) {
    if (c && /^[A-Z]{2}$/.test(c) && !out.includes(c)) out.push(c);
    if (out.length >= parts.home.clocks) break;
  }
  return out;
}

/** The phrase of the day: one culture note a day, the same for everyone on that date, in turn. */
export function phraseOfTheDay<T>(notes: readonly T[], now: Date): T | null {
  if (!notes.length) return null;
  const day = Math.floor(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) / 86_400_000);
  return notes[day % notes.length] ?? null;
}

/** Minutes until an event starts, or null once it has (YuhLive's "In 20 min" for the next hour only). */
export function minutesUntil(startsAt: string, now: Date): number | null {
  const m = Math.ceil((Date.parse(startsAt) - now.getTime()) / 60_000);
  return Number.isFinite(m) && m > 0 ? m : null;
}
export const SOON_MINUTES = 60;

/** The newest video stopped partway in the last day (Finish watching), from the device's own resume record. */
export function finishCandidate(positions: Record<string, { s: number; at: number }>, now: number): { id: string; s: number } | null {
  let best: { id: string; s: number; at: number } | null = null;
  for (const [id, p] of Object.entries(positions)) if (now - p.at < 86_400_000 && (!best || p.at > best.at)) best = { id, ...p };
  return best ? { id: best.id, s: best.s } : null;
}

/** What "See fewer from this YuhTopic" hides: the topic's words without case or spaces, as the server keeps them. */
export function topicTarget(topic: string): string | null {
  const key = topic.toLowerCase().replace(/\s+/g, '');
  return key && key.length <= 40 && /^[\p{L}\p{N}#_-]+$/u.test(key) ? `topic:${key}` : null;
}

/** The new-videos pill: true when a row's newest videos are not the ones on screen. */
export function hasNewer(shown: readonly string[], fresh: readonly string[]): boolean {
  return fresh.length > 0 && fresh.slice(0, 3).some((id) => !shown.includes(id));
}

/**
 * The YuhYarns rows (YuhHome and YuhVids): one card per person with a YuhYarn up now, each showing their newest
 * YuhYarn. People with one you haven't watched come first (a Fusion ring), then those you have (a grey ring), each
 * newest first. Someone without one is left out, so a tap never opens an empty set (owner, 2026-12-19).
 */
export function yarnPeople<T extends { creator?: { userId: string } | null; postedAt?: string | null; seen?: boolean }>(items: readonly T[]): Array<T & { seen: boolean }> {
  const newest = new Map<string, T>();
  const fresh = new Set<string>();
  for (const it of items) {
    const id = it.creator?.userId;
    if (!id) continue;
    if (!it.seen) fresh.add(id);
    const was = newest.get(id);
    if (!was || (it.postedAt ?? '') > (was.postedAt ?? '')) newest.set(id, it);
  }
  // By time only, never ranked (owner, 2026-12-23): people with an unwatched YuhYarn first, by their oldest unwatched
  // one, oldest to newest; then the watched, oldest to newest. The player uses the same order (`yarnOrder`).
  const order = yarnOrder(items as readonly YarnLike[]);
  const place = new Map(order.map((p, k) => [p.userId, k]));
  return [...newest.values()]
    .map((it) => ({ ...it, seen: !fresh.has(it.creator!.userId) }))
    .sort((a, b) => (place.get(a.creator!.userId) ?? 0) - (place.get(b.creator!.userId) ?? 0));
}

/** Where both YuhYarns rows ask: the YuhYarns up now from the people you keep up with. */
export const YARNS_NOW = '/v1/videos/sets?kind=keep-up&format=yarns';

/**
 * A greeting in a language you speak besides the app's own (the agreed YuhHome design: "Good evening, Ama · Ẹ kú alẹ́
 * in Yoruba"): the first of your languages with everyday greetings in the culture notes register, or null.
 */
export function greetingIn(greetings: { parts: readonly string[]; byLanguage: Readonly<Record<string, readonly string[]>> }, languages: readonly string[] | undefined, appLang: string, part: DayPart): { lang: string; words: string } | null {
  const at = greetings.parts.indexOf(part);
  for (const l of languages ?? []) {
    const code = l.split('-')[0]!;
    if (code === appLang.split('-')[0]) continue;
    const words = greetings.byLanguage[code]?.[at];
    if (words) return { lang: code, words };
  }
  return null;
}
