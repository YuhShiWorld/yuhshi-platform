// Public engagement levels (registers/video.v1.json engagement; owner, 2026-12-11): the public sees words for YuhLike,
// YuhComment and YuhDate and a mineral for YuhViews, never a number; the creator sees their real counts as well.
// Levels describe one video, never its creator. Worked out on the server every hour; the app only shows them.
import videoRegister from '../../../registers/video.v1.json';

const E = videoRegister.engagement;
export const engagement = E;

export type WordKind = 'YuhLike' | 'YuhComment' | 'YuhDate';
export const wordKinds: readonly WordKind[] = ['YuhLike', 'YuhComment', 'YuhDate'];
export type MineralId = (typeof E.minerals.levels)[number]['id'];
export const mineralIds = E.minerals.levels.map((l) => l.id) as MineralId[];
/** 1 to 5; 0 means no word (fewer than 5 people, or not earned). */
export type WordLevel = 0 | 1 | 2 | 3 | 4 | 5;

/** What the hourly job counts for one video. Every number is different people, counted as the register says. */
export type EngagementStats = {
  format: string;
  topic: string | null;
  postedAt: string;
  /** Different people who watched, each once (views). */
  viewers: number;
  /** People whose latest watch was in the last 30 days. */
  recentViewers: number;
  /** Different people who reacted. */
  reactors: number;
  /** Different people with a shown YuhComment or YuhReply. */
  talkers: number;
  /** Of those, people who replied to someone. */
  repliers: number;
  /** Shown comments, and how many of them were reported. */
  comments: number;
  reported: number;
};

const DAY = 86_400_000;
const ageDays = (s: EngagementStats, now: Date) => Math.max(0, (now.getTime() - new Date(s.postedAt).getTime()) / DAY);

/** The word id for a level, or null for 0. */
export function wordId(kind: WordKind, level: number): string | null {
  return level >= 1 ? (E.words[kind].levels[level - 1]?.id ?? null) : null;
}

/** The mineral id for a level (1 = Stone ... 11 = Diamond), or null for 0. */
export function mineralId(level: number): MineralId | null {
  return level >= 1 ? (mineralIds[level - 1] ?? null) : null;
}

/** The value a video is compared on against similar videos. */
export function measure(kind: WordKind | 'YuhViews', s: EngagementStats): number {
  if (kind === 'YuhLike') return s.reactors;
  if (kind === 'YuhComment') return s.talkers;
  if (kind === 'YuhDate') return s.viewers ? s.recentViewers / s.viewers : 0;
  return s.viewers;
}

/** The first test: enough real people (and, for YuhComment and YuhDate, the register's extra conditions). */
export function floorLevel(kind: WordKind, s: EngagementStats, now: Date): WordLevel {
  let level: WordLevel = 0;
  if (kind === 'YuhDate') {
    const age = ageDays(s, now);
    const share = measure('YuhDate', s);
    const L = E.words.YuhDate.levels;
    // Freshly posted only in the first week; after that, people have to be still watching.
    if (age < L[1]!.days) return s.recentViewers >= L[0]!.recent ? 1 : 0;
    for (let i = 1; i < L.length; i++) {
      const l = L[i] as { days: number; recent: number; share?: number };
      if (age >= l.days && s.recentViewers >= l.recent && share >= (l.share ?? 0)) level = (i + 1) as WordLevel;
    }
    return level;
  }
  const n = measure(kind, s);
  E.words[kind].levels.forEach((l, i) => {
    if (n >= l.from) level = (i + 1) as WordLevel;
  });
  if (kind === 'YuhComment') {
    const C = E.words.YuhComment;
    const replying = s.talkers ? s.repliers / s.talkers : 0;
    if (level >= C.backAndForth.fromLevel && replying < C.backAndForth.replyingShare) level = (C.backAndForth.fromLevel - 1) as WordLevel;
    if (s.comments && s.reported / s.comments > C.harmful.over) level = Math.min(level, C.harmful.upToLevel) as WordLevel;
  }
  return level;
}

/** Share of similar videos with a higher value: 0 is the very top. */
function topShare(value: number, peers: readonly number[]): number {
  if (!peers.length) return 1;
  return peers.filter((p) => p > value).length / peers.length;
}

/**
 * The word a video earns: the highest level where both tests pass. `peers` are the measures of similar videos
 * (same format, YuhTopic and age), this one included. With fewer than 50, the numbers alone decide, up to the third.
 */
export function wordLevel(kind: WordKind, s: EngagementStats, peers: readonly number[], now: Date): WordLevel {
  const floor = floorLevel(kind, s, now);
  if (floor <= 1) return floor;
  const S = E.standsOut;
  if (peers.length < S.minSimilar) return Math.min(floor, S.fewerSimilarUpTo) as WordLevel;
  const share = topShare(measure(kind, s), peers);
  let level: WordLevel = 1;
  for (let l = 2; l <= floor; l++) if (share < S.top[String(l) as keyof typeof S.top]) level = l as WordLevel;
  return level;
}

/** The mineral a video earns (1 = Stone ... 11 = Diamond, 0 = none), with the fair chance from Silver up. */
export function mineralLevel(s: EngagementStats, peers: readonly number[]): number {
  const M = E.minerals;
  let level = 0;
  M.levels.forEach((l, i) => {
    if (s.viewers >= l.from) level = i + 1;
  });
  const from = mineralIds.indexOf(M.fairChance.fromLevel as MineralId) + 1;
  if (level >= from && level < M.levels.length && peers.length >= E.standsOut.minSimilar && topShare(s.viewers, peers) < M.fairChance.top) level += 1;
  return level;
}

/** Which similar videos a video is compared with: same format, YuhTopic and age band. */
export function similarKey(s: Pick<EngagementStats, 'format' | 'topic' | 'postedAt'> & { section?: string }, now: Date): string {
  const age = ageDays(s as EngagementStats, now);
  const band = E.standsOut.ageDays.filter((d) => age >= d).length;
  // NEW UPDATE (owner, 2026-12-18): each of Discover's sections (Glints, Watch) measures a video only against videos
  // of the same section, so neither shape outshines the other.
  return `${s.format}|${s.section ?? 'glints'}|${(s.topic ?? '').toLowerCase()}|${band}`;
}

/** One system's shown level and, while it is lower than shown, since when. */
export type Settled = { level: number; belowSince: string | null };

/** Rises at once; falls only after 7 days below, and then to the new level (never flickers). */
export function settle(prev: Settled | null, next: number, now: Date): Settled {
  if (!prev || next >= prev.level) return { level: next, belowSince: null };
  const since = prev.belowSince ? new Date(prev.belowSince) : now;
  if (now.getTime() - since.getTime() >= E.settle.downAfterDays * DAY) return { level: next, belowSince: null };
  return { level: prev.level, belowSince: since.toISOString() };
}

/** What a video's details, tiles and panels show the public: word and mineral ids, never numbers. */
export type Levels = { like: string | null; comment: string | null; date: string | null; mineral: MineralId | null };

/** A word's strength, 1 to 5, from its id, for its style. */
export function wordStrength(kind: WordKind, id: string | null): WordLevel {
  if (!id) return 0;
  return (E.words[kind].levels.findIndex((l) => l.id === id) + 1) as WordLevel;
}
