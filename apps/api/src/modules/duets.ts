/**
 * YuhDuet (registers/duets.v1.json; Master Blueprint L23): someone beside another person's YuhGlint, only with the
 * creator's yes: once to allow YuhDuets on a video, and once for each finished one before anyone else can see it.
 *
 * A YuhDuet is an ordinary post that is kept "only me" until that yes; `duets.wanted` is who its maker chose to show it
 * to. The database itself follows the first video (migration m4_012), so it is hidden the moment that video is deleted,
 * removed or no longer for Everyone, whichever part of YuhShi did it, and ended by a block between the two.
 */
import type { FastifyInstance } from 'fastify';
import { isId, newId } from '@yuhshi/contracts';
import { appendToStream, type Db } from '@yuhshi/db';
import { duets as D } from '@yuhshi/registers/duets';
import { video } from '@yuhshi/registers/video';
import { requireUser } from '../auth';
import { serveStored } from '../large-files';
import { fail, type AppContext } from '../server';
import { notify } from './notifications';
import { applyVideoOp, item, maySee, people, postFor, tellMentioned, type Post } from './posts';
import { blockedEitherWay } from './safety';

const DAY = 86_400_000;
type Row = { video_id: string; of_id: string; maker_id: string; creator_id: string; wanted: Post['visibility']; status: 'waiting' | 'yes' | 'no' | 'gone'; asked_at: string | Date | null; answered_at: string | Date | null; created_at: string | Date };
type First = Pick<Post, 'id' | 'owner_id' | 'country' | 'title' | 'seconds'>;
const iso = (d: string | Date) => new Date(d).toISOString();
const rowFor = async (db: Db, id: string) => (isId(id, 'video') ? (await db.query<Row>('SELECT * FROM duets WHERE video_id = $1', [id]))[0] : undefined);
const adult = async (db: Db, id: string) => (await db.query('SELECT 1 FROM users WHERE id = $1 AND age_checked_at IS NOT NULL', [id])).length > 0;

/** Whether a video could ever have YuhDuets: a YuhGlint with only its creator in it. */
export const canHaveDuets = (v: Post & { duet_of?: string | null }): boolean => D.formats.includes(v.format) && !v.card && !v.source && !v.duet_of;

/** The first video, if this person may make a YuhDuet with it now; otherwise why not, in plain words. */
async function firstFor(db: Db, userId: string, id: unknown): Promise<First | { problem: string }> {
  const v = typeof id === 'string' ? ((await postFor(db, id)) as (Post & { duets?: boolean; duet_of?: string | null }) | null) : null;
  if (!v || v.owner_id === userId || !(await maySee(db, userId, v))) return { problem: 'This video isn’t available any more.' };
  if (!v.duets || !canHaveDuets(v) || v.visibility !== 'everyone' || !(await adult(db, v.owner_id))) return { problem: 'Its creator isn’t open to YuhDuets with this video.' };
  if (!(await adult(db, userId))) return { problem: 'Finish the age check first. YuhDuets are for adults.' };
  const waiting = (await db.query<{ n: number }>("SELECT count(*)::int AS n FROM duets WHERE maker_id = $1 AND creator_id = $2 AND status = 'waiting'", [userId, v.owner_id]))[0]!.n;
  if (waiting >= D.waitingForOneCreator) return { problem: 'You already have YuhDuets waiting for this creator. Wait for an answer first.' };
  return v;
}

/** For posting: null for an ordinary video, the first video for a YuhDuet, or why it can't be posted. */
export async function duetFor(db: Db, userId: string, format: string, payload: Record<string, unknown>): Promise<First | { problem: string } | null> {
  if (payload.duetOf === undefined || payload.duetOf === null) return null;
  if (!D.formats.includes(format)) return { problem: 'A YuhDuet is a YuhGlint.' };
  return firstFor(db, userId, payload.duetOf);
}

/** Right after a video is kept: a YuhDuet waits for the creator's yes; any other can be opened to YuhDuets by its creator. */
export async function keepDuet(db: Db, id: string, userId: string, first: First | null, payload: Record<string, unknown>, now: Date): Promise<void> {
  if (!first) {
    if (payload.duets === true) await setOpen(db, userId, id, true);
    return;
  }
  const v = (await postFor(db, id))!;
  await db.query("INSERT INTO duets (video_id, of_id, maker_id, creator_id, wanted, status, created_at) VALUES ($1, $2, $3, $4, $5, 'waiting', $6)", [id, first.id, userId, first.owner_id, v.visibility, now.toISOString()]);
  // Its label is YuhDuet with both countries' flags, the first video's first, like a video cut from a call.
  const countries = [first.country, v.country].filter((c): c is string => Boolean(c));
  await db.query("UPDATE video_posts SET visibility = 'only-me', duet_of = $2, source = $3 WHERE id = $1", [id, first.id, JSON.stringify({ kind: 'yuhduet', countries, dropCode: null })]);
}

/** Opens a video to YuhDuets, or closes it. What is already up or waiting stays. False when this video can't have them. */
async function setOpen(db: Db, userId: string, id: string, on: boolean): Promise<string | null> {
  const v = await postFor(db, id);
  if (!v || v.owner_id !== userId || v.status === 'deleted') return 'This video isn’t available.';
  if (on && !canHaveDuets(v)) return 'YuhDuets are made with YuhGlints that show only you.';
  if (on && !(await adult(db, userId))) return 'Finish the age check first. YuhDuets are for adults.';
  await db.query('UPDATE video_posts SET duets = $2 WHERE id = $1', [id, on]);
  return null;
}

export type DuetWith = { id: string; username: string | null; displayName: string | null };
/** Whose video came first, for each first video. */
export async function firstsOf(db: Db, ids: string[]): Promise<Map<string, DuetWith>> {
  if (!ids.length) return new Map();
  const rows = await db.query<{ id: string; username: string | null; name: string | null }>("SELECT v.id, n.name AS username, u.display_name AS name FROM video_posts v JOIN users u ON u.id = v.owner_id LEFT JOIN usernames n ON n.owner_id = u.id AND n.status = 'current' WHERE v.id = ANY($1)", [ids]);
  return new Map(rows.map((r) => [r.id, { id: r.id, username: r.username, displayName: r.name }]));
}

/** Whether someone may see a YuhDuet as far as the person in the first video goes: never across a block or their Except… */
export async function duetShownTo(db: Db, viewerId: string, firstId: string): Promise<boolean> {
  const first = await postFor(db, firstId);
  return Boolean(first && (await maySee(db, viewerId, first)));
}
/** The same, inside a list: `v` is the video, `$2` the viewer. */
export const DUET_SHOWN = `(v.duet_of IS NULL OR EXISTS (SELECT 1 FROM video_posts o WHERE o.id = v.duet_of AND NOT ($2 = ANY(o.except_ids))
  AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = $2 AND b.blocked_id = o.owner_id) OR (b.blocker_id = o.owner_id AND b.blocked_id = $2))))`;

/** Its maker changes who sees it: kept, and refused while the creator hasn't said yes or the first video isn't for Everyone. */
export async function duetAudience(db: Db, v: Post & { duet_of?: string | null }, wanted: Post['visibility']): Promise<string | null> {
  if (!v.duet_of) return null;
  const d = await rowFor(db, v.id);
  if (d?.status !== 'yes') return 'This YuhDuet waits for the other creator’s yes.';
  const first = await postFor(db, d.of_id);
  if (wanted !== 'only-me' && !(first?.status === 'posted' && first.visibility === 'everyone')) return 'The first video isn’t open to everyone now, so this YuhDuet can’t be either.';
  await db.query('UPDATE duets SET wanted = $2 WHERE video_id = $1', [v.id, wanted]);
  return null;
}

/** Before the yes a YuhDuet can't leave YuhShi either: no saving, no sharing out. */
export async function duetWaits(db: Db, v: Post & { duet_of?: string | null }): Promise<boolean> {
  return Boolean(v.duet_of) && (await rowFor(db, v.id))?.status !== 'yes';
}

/** Deletes the post and its files, as if its maker had. */
async function takeDown(ctx: AppContext, tx: Db, d: Row, now: Date): Promise<void> {
  const r = await applyVideoOp(ctx, tx, d.maker_id, { type: 'video.deleted', subject: d.video_id, payload: {}, opId: newId('operation', now.getTime()) });
  if ('payload' in r) await appendToStream(tx, d.video_id, { id: newId('event', now.getTime()), type: 'video.deleted', occurredAt: now.toISOString(), actor: { kind: 'server', id: 'duets' }, subject: d.video_id, payload: {} });
}

/** Every minute: tells the creator once a YuhDuet has passed its checks, and ends what is over. */
export async function sweepDuets(ctx: AppContext): Promise<{ told: number; ended: number }> {
  const now = ctx.now();
  const ago = (days: number) => new Date(now.getTime() - days * DAY).toISOString();
  const ready = await ctx.db.query<Row>("SELECT d.* FROM duets d JOIN video_posts v ON v.id = d.video_id WHERE d.status = 'waiting' AND d.asked_at IS NULL AND v.status = 'posted' ORDER BY d.created_at LIMIT 100");
  for (const d of ready) await ctx.db.transaction(async (tx) => {
    await tx.query('UPDATE duets SET asked_at = $2 WHERE video_id = $1', [d.video_id, now.toISOString()]);
    await notify(tx, { userId: d.creator_id, kind: 'duet-asked', subject: d.video_id, actorId: d.maker_id, now });
  });
  await ctx.db.query("UPDATE duets d SET status = 'no', answered_at = $2 WHERE status = 'waiting' AND asked_at < $1", [ago(D.keepAskedDays), now.toISOString()]);
  await ctx.db.query("UPDATE duets d SET status = 'gone', answered_at = COALESCE(answered_at, $1) WHERE status IN ('waiting', 'yes') AND NOT EXISTS (SELECT 1 FROM video_posts v WHERE v.id = d.video_id AND v.status <> 'deleted')", [now.toISOString()]);
  const over = await ctx.db.query<Row>("SELECT d.* FROM duets d JOIN video_posts v ON v.id = d.video_id WHERE d.status IN ('no', 'gone') AND v.status NOT IN ('deleted', 'escalated') LIMIT 100");
  for (const d of over) await ctx.db.transaction((tx) => takeDown(ctx, tx, d, now));
  await ctx.db.query("DELETE FROM duets WHERE status IN ('no', 'gone') AND answered_at < $1", [ago(D.keepAnswerDays)]);
  return { told: ready.length, ended: over.length };
}

export function duetsModule(ctx: AppContext) {
  const db = ctx.db;
  return async (app: FastifyInstance) => {
    type P = { Params: { id: string } };

    /** Before the camera opens: the first video, if this person may make a YuhDuet with it. */
    app.get<P>('/v1/videos/:id/duet', async (req, reply) => {
      const userId = await requireUser(db, ctx.now(), req, reply);
      if (!userId) return reply;
      const v = await firstFor(db, userId, req.params.id);
      if ('problem' in v) return fail(reply, 'forbidden', v.problem);
      const full = (await postFor(db, v.id))!;
      return reply.send({ ok: true, video: { id: v.id, title: v.title, seconds: Number(v.seconds), aspect: full.width / full.height, bytes: full.copies.main.bytes, creator: (await people(db, [v.owner_id], ctx.now())).get(v.owner_id) ?? null } });
    });

    app.post<P & { Body: { on?: unknown } }>('/v1/me/videos/:id/duets', async (req, reply) => {
      const userId = await requireUser(db, ctx.now(), req, reply);
      if (!userId) return reply;
      if (typeof req.body?.on !== 'boolean') return fail(reply, 'invalid', 'Choose on or off.', { field: 'on' });
      const wrong = await setOpen(db, userId, req.params.id, req.body.on);
      return wrong ? fail(reply, 'forbidden', wrong) : reply.send({ ok: true });
    });

    /** What waits for your yes, the ones you said yes to, and your own. Nobody else ever sees these lists. */
    app.get('/v1/duets', async (req, reply) => {
      const userId = await requireUser(db, ctx.now(), req, reply);
      if (!userId) return reply;
      const rows = await db.query<Row & { first_title: string | null }>(
        `SELECT d.*, o.title AS first_title FROM duets d LEFT JOIN video_posts o ON o.id = d.of_id
          WHERE (d.maker_id = $1 AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = d.maker_id AND b.blocked_id = d.creator_id) OR (b.blocker_id = d.creator_id AND b.blocked_id = d.maker_id)))
             OR (d.creator_id = $1 AND d.status IN ('waiting', 'yes') AND d.asked_at IS NOT NULL) ORDER BY d.created_at DESC LIMIT 200`,
        [userId],
      );
      const posts = new Map((await db.query<Post>('SELECT * FROM video_posts WHERE id = ANY($1)', [rows.map((r) => r.video_id)])).map((v) => [v.id, v]));
      const who = await people(db, [...new Set(rows.map((r) => (r.maker_id === userId ? r.creator_id : r.maker_id)))], ctx.now());
      return reply.send({
        ok: true,
        duets: rows.map((r) => {
          const yours = r.maker_id === userId;
          const v = posts.get(r.video_id);
          const shows = v?.status === 'posted' ? item(v, undefined) : null;
          return {
            id: r.video_id, yours, title: v?.title ?? null, firstTitle: r.first_title, with: who.get(yours ? r.creator_id : r.maker_id) ?? null, at: iso(r.created_at),
            // Its maker sees it is being checked, waiting, up, not shared, or no longer there; never why.
            state: r.status === 'waiting' ? (v?.status === 'posted' ? 'waiting' : 'checking') : r.status,
            // What the player needs, while there is something to watch.
            video: shows?.copies ? { seconds: shows.seconds, aspect: shows.aspect, copies: shows.copies, still: shows.still !== null, captionTracks: shows.captions, loudness: shows.loudness } : null,
          };
        }),
      });
    });

    /** Watching it before the yes: only the two people in it. */
    const watch = async (userId: string, id: string): Promise<Post | null> => {
      const d = await rowFor(db, id);
      if (!d || !['waiting', 'yes'].includes(d.status) || (d.maker_id !== userId && (d.creator_id !== userId || !d.asked_at))) return null;
      const v = await postFor(db, d.video_id);
      return v?.status === 'posted' ? v : null;
    };
    for (const what of ['file', 'still'] as const)
      app.get<P & { Querystring: { copy?: string } }>(`/v1/duets/:id/${what}`, async (req, reply) => {
        const userId = await requireUser(db, ctx.now(), req, reply);
        if (!userId) return reply;
        const v = await watch(userId, req.params.id);
        const c = what === 'still' ? v?.copies.still : req.query.copy === 'small' && v?.copies.small ? v.copies.small : v?.copies.main;
        return (c ? await serveStored(req, reply, ctx.files, c.key, 'type' in c ? c.type : 'image/jpeg') : null) ?? fail(reply, 'notFound', 'There is nothing here.');
      });

    /** The creator's answer, and taking it down later: a no at any time deletes it. */
    app.post<P & { Body: { yes?: unknown } }>('/v1/duets/:id/answer', async (req, reply) => {
      const userId = await requireUser(db, ctx.now(), req, reply);
      if (!userId) return reply;
      if (typeof req.body?.yes !== 'boolean') return fail(reply, 'invalid', 'Choose yes or no.', { field: 'yes' });
      const yes = req.body.yes;
      const now = ctx.now();
      const wrong = await db.transaction(async (tx): Promise<string | null> => {
        const d = isId(req.params.id, 'video') ? (await tx.query<Row>('SELECT * FROM duets WHERE video_id = $1 FOR UPDATE', [req.params.id]))[0] : undefined;
        const v = d ? await postFor(tx, d.video_id) : null;
        if (!d || !v || d.creator_id !== userId || !d.asked_at || !['waiting', 'yes'].includes(d.status) || v.status === 'deleted') return 'This YuhDuet isn’t there any more.';
        if (yes && d.status === 'yes') return null;
        const first = await postFor(tx, d.of_id);
        if (yes && !(first?.status === 'posted' && first.visibility === 'everyone')) return 'Your first video isn’t open to everyone now. Open it first, or say no.';
        if (yes && (await blockedEitherWay(tx, userId, d.maker_id))) return 'This YuhDuet isn’t there any more.';
        await tx.query('UPDATE duets SET status = $2, answered_at = $3 WHERE video_id = $1', [d.video_id, yes ? 'yes' : 'no', now.toISOString()]);
        if (yes) {
          // A new account's first public videos are looked at by a person, exactly as if it were posted now.
          const seen = (await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM video_posts WHERE owner_id = $1 AND reviewed_by IS NOT NULL AND posted_at IS NOT NULL AND visibility = 'everyone'", [d.maker_id]))[0]!.n;
          const look = d.wanted === 'everyone' && !v.reviewed_by && seen < video.publishing.firstPublicReviewedByPerson;
          await tx.query('UPDATE video_posts SET visibility = $2, status = $3, posted_at = $4 WHERE id = $1', [v.id, d.wanted, look && v.status === 'posted' ? 'review' : v.status, look ? null : now.toISOString()]);
          // It is new to everyone from now: the people named in its words hear of it now, not while it waited.
          if (!look && v.status === 'posted') await tellMentioned(tx, { ...v, visibility: d.wanted }, [v.title, v.description], now);
        } else await takeDown(ctx, tx, d, now);
        await notify(tx, { userId: d.maker_id, kind: 'duet-answered', subject: d.video_id, actorId: d.creator_id, now });
        return null;
      });
      return wrong ? fail(reply, 'notFound', wrong) : reply.send({ ok: true });
    });
  };
}
