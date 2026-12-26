/**
 * World quilt (registers/quilt.v1.json; Master Blueprint C8): finished missions fill one shared picture. A patch is added
 * only by a tap, holds its maker's colour and the mission's mark, and says who made it only while their video is open to
 * whoever looks. Nothing here counts patches, people or countries for anyone.
 */
import type { FastifyInstance } from 'fastify';
import type { Db } from '@yuhshi/db';
import { spectrumOf } from '@yuhshi/registers/passport';
import { designOf, quilt as R, QUILT_PLACES } from '@yuhshi/registers/quilt';
import { topicKey } from '@yuhshi/registers/topics';
import meet from '../../../../registers/meet.v1.json';
import { requireUser } from '../auth';
import { isAway } from '../kindly';
import { fail, type AppContext } from '../server';
import { notify } from './notifications';
import { maySee } from './posts';
import { blockedEitherWay } from './safety';

type Quilt = { number: number; began_at: string | Date; finished_at: string | Date | null };
type Row = { place: number; user_id: string | null; video_id: string | null; mission: string; hue: number };
type Video = { id: string; owner_id: string; status: 'posted'; visibility: 'everyone'; title: string | null; topic: string | null; country: string | null; name: string | null };
const missionOf = (topic: string | null) => (topic ? meet.missions.list.find((m) => topicKey(m.topic) === topicKey(topic))?.id ?? null : null);

/** The quilt that is being made now; the first one begins with the first look. */
async function current(db: Db, now: Date): Promise<Quilt> {
  const found = async () => (await db.query<Quilt>('SELECT * FROM quilts WHERE finished_at IS NULL ORDER BY number DESC LIMIT 1'))[0];
  const q = await found();
  if (q) return q;
  await db.query('INSERT INTO quilts (number, began_at) SELECT coalesce(max(number), 0) + 1, $1 FROM quilts ON CONFLICT DO NOTHING', [now.toISOString()]);
  return (await found())!;
}

export function quiltModule(ctx: AppContext) {
  return async (app: FastifyInstance) => {
    const patches = (number: number) => ctx.db.query<Row>('SELECT place, user_id, video_id, mission, hue FROM quilt_patches WHERE quilt = $1 ORDER BY place', [number]);
    const video = async (id: string) => (await ctx.db.query<Video>("SELECT v.*, (SELECT name FROM usernames WHERE owner_id = v.owner_id AND status = 'current' LIMIT 1) AS name FROM video_posts v WHERE v.id = $1", [id]))[0];
    /** Who made a patch and with which video, only while that video is open to whoever looks. */
    const made = async (me: string, p: Row) => {
      const v = p.video_id ? await video(p.video_id) : undefined;
      if (!v || !p.user_id || v.status !== 'posted' || v.visibility !== 'everyone' || (await blockedEitherWay(ctx.db, me, p.user_id)) || !(await maySee(ctx.db, me, v))) return null;
      const u = (await ctx.db.query<{ display_name: string | null }>('SELECT display_name FROM users WHERE id = $1', [p.user_id]))[0];
      return { videoId: v.id, title: v.title, country: v.country, name: u?.display_name ?? v.name };
    };
    /** My videos for missions that everyone can watch and that have no patch yet. */
    const canAdd = async (me: string, number: number) => {
      const mine = await ctx.db.query<{ id: string; title: string | null; topic: string | null }>(
        "SELECT id, title, topic FROM video_posts v WHERE owner_id = $1 AND status = 'posted' AND visibility = 'everyone' AND topic IS NOT NULL AND NOT EXISTS (SELECT 1 FROM quilt_patches p WHERE p.video_id = v.id) ORDER BY posted_at DESC LIMIT 200", [me]);
      const done = new Set((await ctx.db.query<{ mission: string }>('SELECT mission FROM quilt_patches WHERE quilt = $1 AND user_id = $2', [number, me])).map((x) => x.mission));
      const out = [];
      for (const v of mine) {
        const mission = missionOf(v.topic);
        if (!mission || done.has(mission)) continue;
        done.add(mission);
        out.push({ videoId: v.id, title: v.title, mission });
      }
      return out;
    };
    const page = async (me: string, number?: number) => {
      const now = await current(ctx.db, ctx.now());
      const q = number ? (await ctx.db.query<Quilt>('SELECT * FROM quilts WHERE number = $1', [number]))[0] : now;
      if (!q) return null;
      const rows = await patches(q.number);
      const newest = [];
      for (const p of await ctx.db.query<Row>('SELECT place, user_id, video_id, mission, hue FROM quilt_patches WHERE quilt = $1 AND user_id <> $2 ORDER BY added_at DESC, place DESC LIMIT 30', [q.number, me])) {
        if (newest.length === 5) break;
        const m = (await isAway(ctx.db, me, p.user_id!)) ? null : await made(me, p);
        if (m) newest.push({ place: p.place, mission: p.mission, ...m });
      }
      return {
        ok: true, number: q.number, design: designOf(q.number), finished: q.finished_at ? new Date(q.finished_at).toISOString() : null,
        patches: rows.map((p) => ({ place: p.place, hue: p.hue, mission: p.mission, ...(p.user_id === me ? { mine: true } : {}) })),
        newest, canAdd: q.finished_at ? [] : await canAdd(me, q.number),
        earlier: (await ctx.db.query<{ number: number }>('SELECT number FROM quilts WHERE finished_at IS NOT NULL ORDER BY number DESC LIMIT $1', [R.earlier])).map((x) => x.number),
        now: now.number,
      };
    };
    app.get<{ Querystring: { of?: string } }>('/v1/quilt', async (req, reply) => {
      const me = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!me) return reply;
      const of = Number(req.query.of);
      const out = await page(me, Number.isInteger(of) && of > 0 ? of : undefined);
      return out ? reply.send(out) : fail(reply, 'notFound', 'There is no such quilt.');
    });
    app.get<{ Params: { number: string; place: string } }>('/v1/quilt/:number/:place', async (req, reply) => {
      const me = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!me) return reply;
      const p = (await patches(Number(req.params.number) || 0)).find((x) => String(x.place) === req.params.place);
      if (!p) return fail(reply, 'notFound', 'There is no patch here.');
      return reply.send({ ok: true, place: p.place, mission: p.mission, mine: p.user_id === me, made: await made(me, p) });
    });
    app.post<{ Body: { videoId?: unknown } }>('/v1/quilt', async (req, reply) => {
      const me = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!me) return reply;
      const now = ctx.now();
      await current(ctx.db, now);
      const v = typeof req.body?.videoId === 'string' ? await video(req.body.videoId) : undefined;
      const mission = v && v.owner_id === me && v.status === 'posted' && v.visibility === 'everyone' ? missionOf(v.topic) : null;
      if (!mission) return fail(reply, 'invalid', 'Choose a video of yours for a mission that everyone can watch.');
      const done = await ctx.db.transaction(async (tx) => {
        // One at a time: the last place can't be given twice.
        const q = (await tx.query<Quilt>('SELECT * FROM quilts WHERE finished_at IS NULL ORDER BY number DESC LIMIT 1 FOR UPDATE'))[0]!;
        const rows = await tx.query<Row>('SELECT place, user_id, video_id, mission, hue FROM quilt_patches WHERE quilt = $1', [q.number]);
        if (rows.some((p) => p.user_id === me && p.mission === mission) || (await tx.query('SELECT 1 FROM quilt_patches WHERE video_id = $1', [v!.id])).length) return false;
        const taken = new Set(rows.map((p) => p.place));
        const free = Array.from({ length: QUILT_PLACES }, (_, i) => i).filter((i) => !taken.has(i));
        await tx.query('INSERT INTO quilt_patches (quilt, place, user_id, video_id, mission, hue, added_at) VALUES ($1, $2, $3, $4, $5, $6, $7)', [q.number, free[0], me, v!.id, mission, spectrumOf(v!.name ?? me), now.toISOString()]);
        if (free.length > 1) return true;
        await tx.query('UPDATE quilts SET finished_at = $2 WHERE number = $1', [q.number, now.toISOString()]);
        await tx.query('INSERT INTO quilts (number, began_at) VALUES ($1, $2)', [q.number + 1, now.toISOString()]);
        for (const userId of new Set([me, ...rows.map((p) => p.user_id).filter((x): x is string => !!x)])) await notify(tx, { userId, kind: 'quilt-finished', subject: String(q.number), now });
        return true;
      });
      if (!done) return fail(reply, 'invalid', 'You already have a patch for this mission in this quilt.');
      return reply.send(await page(me));
    });
    app.post<{ Params: { number: string; place: string } }>('/v1/quilt/:number/:place/out', async (req, reply) => {
      const me = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!me) return reply;
      const number = Number(req.params.number) || 0;
      await ctx.db.query('DELETE FROM quilt_patches WHERE quilt = $1 AND place = $2 AND user_id = $3', [number, Number(req.params.place) || 0, me]);
      return reply.send(await page(me, number));
    });
  };
}
