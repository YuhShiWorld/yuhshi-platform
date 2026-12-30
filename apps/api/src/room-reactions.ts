/**
 * Reactions in a YuhEvent, a YuhSpace room, a live class and a YuhExplore session (registers/calls.v1.json reactions).
 * People who only listen send nothing through the room itself, so a reaction comes here and goes out with what the room
 * already asks for every couple of seconds (modules/live-moments.ts). Only each person's newest is held, for a few
 * seconds; nothing is ever counted, and nobody is told how many there were.
 */
import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { calls } from '@yuhshi/registers/calls';
import { fail, type AppContext } from './server';
import { people } from './modules/posts';

const R = calls.reactions;
export type ReactRoom = 'event' | 'space' | 'class' | 'explore';
export type InRoom = { userId: string; room: string; id: string; hostId: string };
const ago = (ctx: AppContext, ms: number) => new Date(ctx.now().getTime() - ms).toISOString();
const isOff = async (ctx: AppContext, h: InRoom) => (await ctx.db.query('SELECT 1 FROM room_reactions_off WHERE room = $1 AND room_id = $2', [h.room, h.id])).length > 0;

/** The last moment's reactions, newest first, a few at most; null in a YuhPub, whose reactions come with its chat. */
export async function reactionsFor(ctx: AppContext, h: InRoom, hidden: string) {
  if (h.room === 'pub') return null;
  if (await isOff(ctx, h)) return { on: false, list: [] };
  const rows = await ctx.db.query<{ user_id: string; reaction: string; at: string | Date }>(
    `SELECT a.user_id, a.reaction, a.at FROM room_reactions a WHERE a.room = $1 AND a.room_id = $2 AND a.at > $4 AND a.user_id <> $3 AND NOT ${hidden}
       AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = $3 AND b.blocked_id = a.user_id) OR (b.blocker_id = a.user_id AND b.blocked_id = $3)) ORDER BY a.at DESC LIMIT ${R.atOnce}`,
    [h.room, h.id, h.userId, ago(ctx, R.freshMs)],
  );
  const who = await people(ctx.db, rows.map((r) => r.user_id), ctx.now());
  return {
    on: true,
    list: rows.map((r) => {
      const p = who.get(r.user_id);
      return { userId: r.user_id, name: p?.displayName ?? (p?.username ? `@${p.username}` : null), country: p?.country ?? null, id: r.reaction, at: new Date(r.at).toISOString() };
    }),
  };
}

type P = { Params: { room: string; id: string } };
type Ask = (req: FastifyRequest<P>, reply: FastifyReply) => Promise<InRoom | null>;
export function reactionDoors(app: FastifyInstance, ctx: AppContext, here: Ask, hosting: Ask) {
  app.post<P & { Body: { react?: unknown } }>('/v1/live/:room/:id/react', async (req, reply) => {
    const h = await here(req, reply);
    if (!h) return reply;
    if (h.room === 'pub') return fail(reply, 'notFound', 'You are not in this room right now.');
    if (await isOff(ctx, h)) return fail(reply, 'conflict', 'Reactions are off in this room.');
    const one = R.all.find((x) => x.id === req.body?.react)?.id;
    if (!one) return fail(reply, 'invalid', 'Choose one of the reactions.', { field: 'react' });
    // The ones nobody sees any more go as new ones come.
    await ctx.db.query('DELETE FROM room_reactions WHERE room = $1 AND room_id = $2 AND at <= $3', [h.room, h.id, ago(ctx, R.freshMs)]);
    // Tapped again too soon: nothing goes out, and nothing is wrong.
    await ctx.db.query('INSERT INTO room_reactions (room, room_id, user_id, reaction, at) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (room, room_id, user_id) DO UPDATE SET reaction = $4, at = $5 WHERE room_reactions.at <= $6', [h.room, h.id, h.userId, one, ctx.now().toISOString(), ago(ctx, R.everyMs)]);
    return reply.send({ ok: true });
  });
  // The host turns them off, or on again, for everyone.
  app.post<P & { Body: { on?: unknown } }>('/v1/live/:room/:id/reactions', async (req, reply) => {
    const h = await hosting(req, reply);
    if (!h) return reply;
    if (h.room === 'pub') return fail(reply, 'notFound', 'You are not in this room right now.');
    if (typeof req.body?.on !== 'boolean') return fail(reply, 'invalid', 'Say whether reactions are on.', { field: 'on' });
    if (req.body.on) await ctx.db.query('DELETE FROM room_reactions_off WHERE room = $1 AND room_id = $2', [h.room, h.id]);
    else {
      await ctx.db.query('INSERT INTO room_reactions_off (room, room_id, at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [h.room, h.id, ctx.now().toISOString()]);
      await ctx.db.query('DELETE FROM room_reactions WHERE room = $1 AND room_id = $2', [h.room, h.id]);
    }
    return reply.send({ ok: true, on: req.body.on });
  });
}

/** Every few minutes: reactions nobody sees any more go, and a choice goes once its room is long over. */
export async function sweepRoomReactions(ctx: AppContext): Promise<void> {
  await ctx.db.query('DELETE FROM room_reactions WHERE at <= $1', [ago(ctx, R.freshMs)]);
  await ctx.db.query('DELETE FROM room_reactions_off WHERE at <= $1', [ago(ctx, 2 * 86_400_000)]);
}
