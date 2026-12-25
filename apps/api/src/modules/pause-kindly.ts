import type { FastifyInstance } from 'fastify';
import { isId } from '@yuhshi/contracts';
import { notice as N } from '@yuhshi/registers/notice';
import { requireUser } from '../auth';
import { fail, type AppContext } from '../server';
import { people } from './posts';

/**
 * Pause kindly (registers/notice.v1.json pauseKindly): one place where someone says whom they would rather not be
 * reminded of. Nothing is deleted, the other person is never told, and YuhShi never asks why. What it stops is
 * decided where each thing is made, always through `kindly.ts`.
 */
export function pauseKindlyModule(ctx: AppContext) {
  const { db } = ctx;
  return async (app: FastifyInstance) => {
    const view = async (me: string) => {
      const paused = (await db.query<{ id: string }>('SELECT person_id AS id FROM kind_pauses WHERE user_id = $1 ORDER BY at DESC', [me])).map((r) => r.id);
      // Whom it could be about: people they keep up with, met in a YuhShi, wrote with or called. Never across a block.
      const known = (await db.query<{ id: string }>(
        `SELECT q.id FROM (
           SELECT creator_id AS id FROM keep_up WHERE user_id = $1
           UNION SELECT other_id FROM keep_in_touch WHERE user_id = $1
           UNION SELECT CASE WHEN a_id = $1 THEN b_id ELSE a_id END FROM chats WHERE $1 IN (a_id, b_id)
           UNION SELECT CASE WHEN a_id = $1 THEN b_id ELSE a_id END FROM now_calls WHERE kind = 'go' AND $1 IN (a_id, b_id)
           UNION SELECT CASE WHEN a_id = $1 THEN b_id ELSE a_id END FROM keepsakes WHERE $1 IN (a_id, b_id)) q
          WHERE q.id <> $1 AND NOT (q.id = ANY($2)) AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = $1 AND b.blocked_id = q.id) OR (b.blocker_id = q.id AND b.blocked_id = $1)) LIMIT 500`,
        [me, paused],
      )).map((r) => r.id);
      const who = await people(db, [...paused, ...known], ctx.now());
      const of = (ids: string[]) => ids.map((id) => who.get(id)).filter((p) => !!p).map((p) => ({ userId: p!.userId, displayName: p!.displayName, username: p!.username }));
      return { ok: true, paused: of(paused), known: of(known) };
    };
    app.get('/v1/me/kind-pauses', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      return me ? reply.send(await view(me)) : reply;
    });
    app.post<{ Body: { person?: unknown; on?: unknown } }>('/v1/me/kind-pauses', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      if (!me) return reply;
      const person = String(req.body?.person ?? '');
      if (!isId(person, 'user') || person === me || !(await db.query('SELECT 1 FROM users WHERE id = $1', [person])).length) return fail(reply, 'invalid', 'Choose a person.', { field: 'person' });
      if (req.body?.on === false) await db.query('DELETE FROM kind_pauses WHERE user_id = $1 AND person_id = $2', [me, person]);
      else {
        const n = (await db.query<{ n: number }>('SELECT count(*)::int AS n FROM kind_pauses WHERE user_id = $1', [me]))[0]!.n;
        if (n >= N.pauseKindly.most) return fail(reply, 'conflict', 'This list is full. Take someone out first.');
        await db.query('INSERT INTO kind_pauses (user_id, person_id, at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [me, person, ctx.now().toISOString()]);
        // A reminder already on its way doesn't ring any more.
        await db.query("UPDATE notifications SET push = 'none' WHERE user_id = $1 AND actor_id = $2 AND push = 'wait' AND kind = ANY($3)", [me, person, N.pauseKindly.kinds]);
      }
      return reply.send(await view(me));
    });
  };
}
