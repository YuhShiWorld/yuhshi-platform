// Public engagement levels (registers/video.v1.json engagement; owner, 2026-12-11). Every hour each posted video's
// counts are worked out, compared with similar videos (same format, YuhTopic and age), turned into a word for
// YuhLike, YuhComment and YuhDate and a mineral for YuhViews, and kept here. The public only ever gets the ids.
// Only age-checked people count, each once; the creator and anyone blocked either way with them never count.
import type { Db } from '@yuhshi/db';
import { mineralId, mineralLevel, measure, settle, similarKey, wordId, wordLevel, type EngagementStats, type Levels, type Settled, type WordKind } from '@yuhshi/registers/engagement';
import { video } from '@yuhshi/registers/video';
import type { AppContext } from '../server';

type Kept = { like: Settled; comment: Settled; date: Settled; mineral: Settled };
const KIND: Record<'like' | 'comment' | 'date', WordKind> = { like: 'YuhLike', comment: 'YuhComment', date: 'YuhDate' };
const RECENT_DAYS = 30;

// Not the creator, age-checked, and not blocked either way with the creator.
const counts = (who: string) => `${who} <> v.owner_id
  AND EXISTS (SELECT 1 FROM users u WHERE u.id = ${who} AND u.age_checked_at IS NOT NULL)
  AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = v.owner_id AND b.blocked_id = ${who}) OR (b.blocker_id = ${who} AND b.blocked_id = v.owner_id))`;

type Row = {
  id: string;
  format: string;
  /** Glints or Watch, by shape (NEW UPDATE, 2026-12-18). */
  section: string;
  topic: string | null;
  posted_at: string | Date;
  viewers: number;
  blocked_viewers: number;
  recent: number;
  reactors: number;
  talkers: number;
  repliers: number;
  comments: number;
  reported: number;
  levels: Kept | null;
};

/** What the hourly job counts for every posted video. */
async function stats(db: Db, now: Date): Promise<Row[]> {
  return db.query<Row>(
    `SELECT v.id, v.format, v.topic, v.posted_at, v.viewers,
       CASE WHEN v.card IS NULL AND v.width::numeric / NULLIF(v.height, 0) >= $2 THEN 'watch' ELSE 'glints' END AS section,
       (SELECT count(*)::int FROM video_views w WHERE w.video_id = v.id AND w.user_id <> v.owner_id
          AND EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = v.owner_id AND b.blocked_id = w.user_id) OR (b.blocker_id = w.user_id AND b.blocked_id = v.owner_id))) AS blocked_viewers,
       (SELECT count(*)::int FROM video_views w WHERE w.video_id = v.id AND w.at > $1 AND ${counts('w.user_id')}) AS recent,
       (SELECT count(*)::int FROM video_reactions r WHERE r.video_id = v.id AND ${counts('r.user_id')}) AS reactors,
       (SELECT count(DISTINCT c.user_id)::int FROM video_comments c WHERE c.video_id = v.id AND c.status = 'shown' AND ${counts('c.user_id')}) AS talkers,
       (SELECT count(DISTINCT c.user_id)::int FROM video_comments c WHERE c.video_id = v.id AND c.status = 'shown' AND c.parent_id IS NOT NULL AND ${counts('c.user_id')}) AS repliers,
       (SELECT count(*)::int FROM video_comments c WHERE c.video_id = v.id AND c.status = 'shown') AS comments,
       (SELECT count(*)::int FROM video_comments c WHERE c.video_id = v.id AND c.status = 'shown'
          AND EXISTS (SELECT 1 FROM reports p WHERE p.subject_kind = 'comment' AND p.subject_id = c.id)) AS reported,
       e.levels
     FROM video_posts v LEFT JOIN video_engagement e ON e.video_id = v.id
     WHERE v.status = 'posted' AND v.posted_at IS NOT NULL`,
    [new Date(now.getTime() - RECENT_DAYS * 86_400_000).toISOString(), (video as unknown as { sections: { wideFrom: number } }).sections.wideFrom],
  );
}

const asStats = (r: Row): EngagementStats & { section: string } => ({
  format: r.format,
  section: r.section,
  topic: r.topic,
  postedAt: new Date(r.posted_at).toISOString(),
  // Kept even when someone clears their history; people blocked either way since are taken off.
  viewers: Math.max(0, r.viewers - r.blocked_viewers),
  recentViewers: r.recent,
  reactors: r.reactors,
  talkers: r.talkers,
  repliers: r.repliers,
  comments: r.comments,
  reported: r.reported,
});

/** The hourly job: works out and keeps every posted video's levels. Safe to run twice. */
export async function engagementSweep(ctx: AppContext): Promise<{ videos: number }> {
  const now = ctx.now();
  const rows = (await stats(ctx.db, now)).map((r) => ({ row: r, s: asStats(r) }));
  const groups = new Map<string, EngagementStats[]>();
  for (const { s } of rows) {
    const key = similarKey(s, now);
    groups.set(key, [...(groups.get(key) ?? []), s]);
  }
  for (const { row, s } of rows) {
    const similar = groups.get(similarKey(s, now))!;
    const peers = (kind: WordKind | 'YuhViews') => similar.map((p) => measure(kind, p));
    const prev = row.levels;
    const kept: Kept = {
      like: settle(prev?.like ?? null, wordLevel('YuhLike', s, peers('YuhLike'), now), now),
      comment: settle(prev?.comment ?? null, wordLevel('YuhComment', s, peers('YuhComment'), now), now),
      date: settle(prev?.date ?? null, wordLevel('YuhDate', s, peers('YuhDate'), now), now),
      mineral: settle(prev?.mineral ?? null, mineralLevel(s, peers('YuhViews')), now),
    };
    await ctx.db.query(
      'INSERT INTO video_engagement (video_id, levels, at) VALUES ($1, $2, $3) ON CONFLICT (video_id) DO UPDATE SET levels = $2, at = $3',
      [row.id, JSON.stringify(kept), now.toISOString()],
    );
  }
  return { videos: rows.length };
}

const none: Levels = { like: null, comment: null, date: null, mineral: null };

/** The words and mineral each video shows: ids only, never a number. A video not yet worked out shows nothing. */
export async function levelsFor(db: Db, ids: string[]): Promise<Map<string, Levels>> {
  const out = new Map<string, Levels>();
  if (!ids.length) return out;
  for (const r of await db.query<{ video_id: string; levels: Kept }>('SELECT video_id, levels FROM video_engagement WHERE video_id = ANY($1)', [ids])) {
    const k = typeof r.levels === 'string' ? (JSON.parse(r.levels) as Kept) : r.levels;
    out.set(r.video_id, {
      like: wordId(KIND.like, k.like?.level ?? 0),
      comment: wordId(KIND.comment, k.comment?.level ?? 0),
      date: wordId(KIND.date, k.date?.level ?? 0),
      mineral: mineralId(k.mineral?.level ?? 0),
    });
  }
  return out;
}

/** One video's levels, with nothing shown where comments are off. */
export function shownLevels(levels: Levels | undefined, commentsOff: boolean): Levels {
  const l = levels ?? none;
  return commentsOff ? { ...l, comment: null } : l;
}
