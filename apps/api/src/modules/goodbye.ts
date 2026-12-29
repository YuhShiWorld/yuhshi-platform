/**
 * The goodbye card (registers/calls.v1.json goodbye; owner, 2026-12-08): what a person's phone may show once a call is
 * over. Who was in it with them, whether they keep up with each one, and the stamp this call gave. Nothing after a
 * Report or a Block, nothing for a call that never really started, and never how long it was.
 */
import type { FastifyInstance } from 'fastify';
import { calls as CALLS } from '@yuhshi/registers/calls';
import { fail, type AppContext } from '../server';
import { requireSession } from '../auth';
import { people } from './posts';

const G = CALLS.goodbye;
type One = { a_id: string; b_id: string; kind: 'hop' | 'go'; on_at: unknown; ended_at: string | Date | null; end_reason: string | null };

export function goodbyeModule(ctx: AppContext) {
  const { db } = ctx;
  return async (app: FastifyInstance) => {
    app.get<{ Params: { id: string } }>('/v1/calls/:id/goodbye', async (req, reply) => {
      const s = await requireSession(db, ctx.now(), req, reply);
      if (!s) return reply;
      const me = s.userId;
      const none = () => reply.header('cache-control', 'no-store').send({ ok: true, people: [], stamp: null });
      let ids: string[] = [];
      let over: Date | null = null;
      let kind: 'yuhhop' | 'yuhgo' | null = null;
      const one = (await db.query<One>('SELECT a_id, b_id, kind, on_at, ended_at, end_reason FROM now_calls WHERE id = $1 AND (a_id = $2 OR b_id = $2)', [req.params.id, me]))[0];
      if (one) {
        if (!one.ended_at || !one.on_at || (G.notAfter as readonly string[]).includes(one.end_reason ?? '')) return none();
        ids = [one.a_id === me ? one.b_id : one.a_id];
        over = new Date(one.ended_at);
        kind = CALLS.stamps.kinds[one.kind] as 'yuhhop' | 'yuhgo';
      } else {
        const seat = (await db.query<{ state: string; joined_at: string | Date | null; left_at: string | Date | null }>('SELECT state, joined_at, left_at FROM go_room_people WHERE room_id = $1 AND user_id = $2', [req.params.id, me]))[0];
        if (!seat) return fail(reply, 'notFound', 'This call isn’t here.');
        if (seat.state !== 'left' || !seat.joined_at || !seat.left_at) return none();
        over = new Date(seat.left_at);
        // Only who was in it at the same time: someone who came after you left, you never met.
        ids = (await db.query<{ user_id: string }>("SELECT user_id FROM go_room_people WHERE room_id = $1 AND user_id <> $2 AND joined_at IS NOT NULL AND joined_at < $4 AND (left_at IS NULL OR left_at > $3) AND state <> 'removed' ORDER BY joined_at, user_id", [req.params.id, me, new Date(seat.joined_at).toISOString(), over.toISOString()])).map((r) => r.user_id);
      }
      if (ctx.now().getTime() - over.getTime() > G.withinMinutes * 60_000 || !ids.length) return none();
      // Never someone blocked or reported either way.
      const apart = new Set((await db.query<{ id: string }>(
        `SELECT blocked_id AS id FROM blocks WHERE blocker_id = $1 AND blocked_id = ANY($2) UNION SELECT blocker_id FROM blocks WHERE blocked_id = $1 AND blocker_id = ANY($2)
         UNION SELECT target_id FROM reports WHERE reporter_id = $1 AND target_id = ANY($2) UNION SELECT reporter_id FROM reports WHERE target_id = $1 AND reporter_id = ANY($2)`,
        [me, ids],
      )).map((r) => r.id));
      const met = ids.filter((id) => !apart.has(id));
      if (!met.length) return none();
      const found = await people(db, met, ctx.now());
      const keeping = new Set((await db.query<{ id: string }>('SELECT creator_id AS id FROM keep_up WHERE user_id = $1 AND creator_id = ANY($2)', [me, met])).map((r) => r.id));
      const theirs = one ? found.get(met[0]!)?.country : null;
      // The stamp only when this very call gave it: it is written in the moment the call ends.
      const stamp = theirs && kind ? (await db.query<{ country: string }>('SELECT country FROM passport_stamps WHERE user_id = $1 AND country = $2 AND kind = $3 AND awarded_at = $4', [me, theirs, kind, over.toISOString()]))[0]?.country ?? null : null;
      return reply.header('cache-control', 'no-store').send({
        ok: true,
        people: met.flatMap((id) => {
          const p = found.get(id);
          return p ? [{ userId: id, username: p.username, displayName: p.displayName, country: p.country, keeping: keeping.has(id) }] : [];
        }),
        stamp,
      });
    });
  };
}
