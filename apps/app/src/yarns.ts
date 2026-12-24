/**
 * The YuhYarn player's decisions (owner, 2026-12-23; registers/video.v1.json `yarns`), kept apart from its screen so
 * they are tested on their own: who comes first, where a person's YuhYarns start, how long a text card stays, what a
 * tap means, how many are loaded ahead. Also the small bus other screens use to open the player: every YuhYarn opens
 * there and nowhere else (rule "yarn-player").
 */
import { video } from '@yuhshi/registers/video';

const Y = (video as unknown as { yarns: YarnRules }).yarns;
type YarnRules = {
  timing: { textSeconds: { min: number; max: number; wordsPerSecond: number; largeTextFrom: number; largeTextFactor: number; slowerLanguages: { factor: number; languages: string[] } } };
  gestures: { backShare: number; holdMs: number };
  seek: { nudgeSeconds: number };
  preload: { wifi: number; mobile: number; dataSaver: number };
  offline: { max: number };
  nextPerson: { upNextSeconds: number; trail: { max: number } };
};
export const YARN_RULES = Y;

/** A YuhYarn as the player needs it (the viewer's Item, with whether you have watched it). */
export type YarnLike = { id?: string; creator?: { userId: string } | null; postedAt?: string | null; seen?: boolean };
export type YarnPerson<T extends YarnLike> = { userId: string; items: T[]; seen: boolean; newest: string; oldestNew: string };

/**
 * People in the order of the strip and the player: by time only, never ranked. People with an unwatched YuhYarn
 * first, by their oldest unwatched one, oldest to newest; then people whose YuhYarns are all watched, oldest to
 * newest. Each person's own YuhYarns run oldest to newest.
 */
export function yarnOrder<T extends YarnLike>(items: readonly T[]): YarnPerson<T>[] {
  const by = new Map<string, T[]>();
  for (const it of items) {
    const id = it.creator?.userId;
    if (!id) continue;
    by.set(id, [...(by.get(id) ?? []), it]);
  }
  const people = [...by.entries()].map(([userId, list]) => {
    const sorted = [...list].sort((a, b) => (a.postedAt ?? '').localeCompare(b.postedAt ?? ''));
    const fresh = sorted.filter((y) => !y.seen);
    return { userId, items: sorted, seen: fresh.length === 0, newest: sorted[sorted.length - 1]?.postedAt ?? '', oldestNew: fresh[0]?.postedAt ?? '' };
  });
  return people.sort((a, b) => Number(a.seen) - Number(b.seen) || (a.seen ? a.newest.localeCompare(b.newest) : a.oldestNew.localeCompare(b.oldestNew)) || a.userId.localeCompare(b.userId));
}

/** Where a person's YuhYarns start: their first unwatched one, or the first when all are watched. */
export function firstUnwatched(items: readonly YarnLike[]): number {
  const k = items.findIndex((y) => !y.seen);
  return k < 0 ? 0 : k;
}

/** How long a text YuhYarn stays, in seconds: longer for long text, large text and slower-reading languages. */
export function textSeconds(words: string, lang: string | null | undefined, fontScale = 1): number {
  const T = Y.timing.textSeconds;
  const spaced = words.trim().split(/\s+/).filter(Boolean).length;
  // Languages written without spaces count by characters (about two to a word).
  const count = Math.max(spaced, /[\u3040-\u30ff\u3400-\u9fff\u0e00-\u0e7f\u1780-\u17ff\u1000-\u109f]/.test(words) ? Math.ceil(words.replace(/\s/g, '').length / 2) : 0);
  let s = count / T.wordsPerSecond;
  if (fontScale >= T.largeTextFrom) s *= T.largeTextFactor;
  if (lang && T.slowerLanguages.languages.includes(lang.split('-')[0]!)) s *= T.slowerLanguages.factor;
  return Math.max(T.min, Math.min(T.max, Math.round(s)));
}

/** A tap on the picture: the start 35% goes back, the rest goes on (mirrored in right to left). */
export function tapZone(x: number, width: number, rtl: boolean): 'back' | 'next' {
  const share = width > 0 ? x / width : 1;
  const fromStart = rtl ? 1 - share : share;
  return fromStart < Y.gestures.backShare ? 'back' : 'next';
}

/** How many of the next YuhYarns are loaded ahead: 2 on Wi-Fi, 1 on mobile data, none with Data Saver or Lite. */
export function yarnsAhead(o: { metered: boolean; saver: boolean; lite: boolean }): number {
  if (o.saver || o.lite) return Y.preload.dataSaver;
  return o.metered ? Y.preload.mobile : Y.preload.wifi;
}

/** Where the player moves on a step: within the person, to the next or previous person, or to the end. */
export type YarnPlace = { person: number; at: number };
export function yarnStep<T extends YarnLike>(people: readonly YarnPerson<T>[], place: YarnPlace, way: 1 | -1): YarnPlace | 'end' | 'start' {
  const here = people[place.person];
  if (!here) return 'end';
  const at = place.at + way;
  if (at >= 0 && at < here.items.length) return { person: place.person, at };
  const person = place.person + way;
  if (person < 0) return 'start';
  if (person >= people.length) return 'end';
  return { person, at: way > 0 ? firstUnwatched(people[person]!.items) : people[person]!.items.length - 1 };
}

/**
 * Moving on to the next person (owner, 2026-12-24: "YuhYarn moves to the next available person once watched";
 * registers/video.v1.json `yarns.nextPerson`). The round starts at the person opened and goes on in the
 * strip's order, then comes round to the people before them. A round started on someone with new YuhYarns goes only
 * to people with new ones; one started on someone already watched goes through everyone. Paused, blocked and Live
 * people are skipped (a Keep up who is Live is never opened by itself).
 */
export function roundFrom(count: number, start: number): number[] {
  const s = Math.max(0, Math.min(count - 1, start));
  return [...Array(count).keys()].map((k) => (s + k) % count);
}
export function nextInRound<T extends YarnLike>(people: readonly YarnPerson<T>[], round: readonly number[], current: number, o: { all: boolean; skip?: (userId: string) => boolean }): number | null {
  const k = round.indexOf(current);
  for (const p of round.slice(k + 1)) {
    const who = people[p];
    if (!who || o.skip?.(who.userId)) continue;
    if (o.all || who.items.some((y) => !y.seen)) return p;
  }
  return null;
}
/** The person before this one in the round (back from someone's first YuhYarn). */
export function previousInRound(round: readonly number[], current: number): number | null {
  const k = round.indexOf(current);
  return k > 0 ? round[k - 1]! : null;
}
/** Later: that person goes after everyone else in this round; nobody is told and it is not kept. */
export function laterInRound(round: readonly number[], person: number): number[] {
  return [...round.filter((p) => p !== person), person];
}
/** Up next shows for the last seconds of a person's last YuhYarn. */
export function upNextNow(secondsLeft: number, last: boolean): boolean {
  return last && secondsLeft > 0 && secondsLeft <= Y.nextPerson.upNextSeconds;
}
/** The flags of today's round, each place once, in the order reached (kept on the device until midnight). */
export type YarnTrail = { day: string; places: string[] };
export function dayOf(now: Date): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}
export function readTrail(raw: string | null | undefined, now: Date): YarnTrail {
  try {
    const t = raw ? (JSON.parse(raw) as YarnTrail) : null;
    if (t && t.day === dayOf(now) && Array.isArray(t.places)) return { day: t.day, places: t.places.filter((c) => typeof c === 'string').slice(0, Y.nextPerson.trail.max) };
  } catch {
    // a broken trail starts again
  }
  return { day: dayOf(now), places: [] };
}
export function addToTrail(t: YarnTrail, country: string | null | undefined, now: Date): YarnTrail {
  const today = t.day === dayOf(now) ? t : { day: dayOf(now), places: [] };
  if (!country || today.places.includes(country) || today.places.length >= Y.nextPerson.trail.max) return today;
  return { day: today.day, places: [...today.places, country] };
}

/** How long ago, short ("2h"), for the header; the exact time shows on a tap. */
export function shortAgo(postedAt: string | null | undefined, now: Date): string {
  const t = postedAt ? new Date(postedAt).getTime() : NaN;
  if (!Number.isFinite(t)) return '';
  const m = Math.max(0, Math.round((now.getTime() - t) / 60_000));
  if (m < 60) return `${Math.max(1, m)}m`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h}h` : `${Math.round(h / 24)}d`;
}

/** What opens the player: everyone's YuhYarns from your Keep ups, one person's, one YuhYarn (a link or notice) or a collection. */
/** `at`: the moment to start `one` at, in seconds (a reply in YuhChat opens the YuhYarn where it was answered). */
/** `from`: start the round of everyone you keep up with at this person (rule "yarn-player": every place that opens a person). */
export type YarnRequest = { user?: string; from?: string; one?: string; collection?: string; at?: number };
type Listener = (r: YarnRequest) => void;
let listener: Listener | null = null;
let waiting: YarnRequest | null = null;
export function openYarns(r: YarnRequest = {}): void {
  if (listener) listener(r);
  else waiting = r;
}
export function onYarnRequest(l: Listener): () => void {
  listener = l;
  if (waiting) {
    const r = waiting;
    waiting = null;
    l(r);
  }
  return () => {
    if (listener === l) listener = null;
  };
}
/** The query for a request. */
export function yarnQuery(r: YarnRequest): string {
  // `from` asks for everyone's YuhYarns; the player starts at that person.
  const q = r.collection ? `collection=${encodeURIComponent(r.collection)}` : r.one ? `one=${encodeURIComponent(r.one)}` : r.user ? `user=${encodeURIComponent(r.user)}` : '';
  return `/v1/yarns${q ? `?${q}` : ''}`;
}
