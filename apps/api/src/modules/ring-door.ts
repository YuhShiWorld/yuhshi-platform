import { createHash, randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Db } from '@yuhshi/db';
import type { AppContext } from '../server';
import { answeredBy } from './ring';
import { settle } from './rooms';

/**
 * What a locked phone may do with a call that rings, without opening YuhShi (registers/calls.v1.json incoming.locked):
 * ask whether it still rings, and decline it. It shows the ring's own ticket, which came with the ring to that person's
 * phones alone. It says nothing of who calls, answers nothing, opens no account, and is worth nothing once the ring is
 * over. A ticket nobody has reads the same as a ring that is over.
 */
const print = (ticket: string) => createHash('sha256').update(ticket).digest('hex');
export async function newTicket(db: Db, callId: string, userId: string): Promise<string> {
  const ticket = randomBytes(32).toString('base64url');
  await db.query('UPDATE call_rings SET ticket = $3 WHERE call_id = $1 AND user_id = $2', [callId, userId, print(ticket)]);
  return ticket;
}
type Ring = { call_id: string; user_id: string };
async function ringOf(db: Db, ticket: unknown): Promise<Ring | null> {
  if (typeof ticket !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(ticket)) return null;
  return (await db.query<Ring>('SELECT call_id, user_id FROM call_rings WHERE ticket = $1', [print(ticket)]))[0] ?? null;
}
const rings = async (db: Db, r: Ring): Promise<boolean> =>
  (await db.query("SELECT 1 FROM now_calls WHERE id = $1 AND b_id = $2 AND kind = 'go' AND answered_at IS NULL AND declined_at IS NULL AND ended_at IS NULL", [r.call_id, r.user_id])).length > 0 ||
  (await db.query("SELECT 1 FROM go_room_people p JOIN go_rooms r ON r.id = p.room_id WHERE p.room_id = $1 AND p.user_id = $2 AND p.state = 'ringing' AND r.ended_at IS NULL", [r.call_id, r.user_id])).length > 0;

export function ringDoorModule(ctx: AppContext) {
  const { db } = ctx;
  return async (app: FastifyInstance) => {
    app.post<{ Body: { ticket?: unknown } | null }>('/v1/ring/state', async (req, reply) => {
      const r = await ringOf(db, req.body?.ticket);
      const ringing = r !== null && (await rings(db, r));
      return reply.header('cache-control', 'no-store').send({ ok: true, ringing, answered: r !== null && !ringing && (await answeredBy(db, r)) });
    });
    // A decline is never told to the caller, here either.
    app.post<{ Body: { ticket?: unknown } | null }>('/v1/ring/decline', async (req, reply) => {
      const r = await ringOf(db, req.body?.ticket);
      if (r && (await rings(db, r))) {
        const t = ctx.now().toISOString();
        await db.query("UPDATE now_calls SET declined_at = $3 WHERE id = $1 AND b_id = $2 AND kind = 'go' AND answered_at IS NULL AND declined_at IS NULL AND ended_at IS NULL", [r.call_id, r.user_id, t]);
        const seat = await db.query("UPDATE go_room_people SET state = 'declined', left_at = $3 WHERE room_id = $1 AND user_id = $2 AND state = 'ringing' RETURNING room_id", [r.call_id, r.user_id, t]);
        const room = seat.length ? (await db.query<Parameters<typeof settle>[1]>('SELECT * FROM go_rooms WHERE id = $1', [r.call_id]))[0] : undefined;
        if (room) await settle(ctx, room);
      }
      return reply.header('cache-control', 'no-store').send({ ok: true });
    });
  };
}
