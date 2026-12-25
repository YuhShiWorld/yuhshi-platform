/** The people someone doesn't want to be reminded of (kindly.ts): seen and changed only by them. */
import type { FastifyInstance } from 'fastify';
import { isId } from '@yuhshi/contracts';
import { requireUser } from '../auth';
import { STILL } from '../kindly';
import { fail, type AppContext } from '../server';
import { people } from './posts';

export function kindlyModule(ctx: AppContext) {
  const { db } = ctx;
  return async (app: FastifyInstance) => {
    const view = async (me: string) => {
      const ids = (await db.query<{ person_id: string }>('SELECT person_id FROM kind_pauses WHERE user_id = $1 ORDER BY at DESC, person_id', [me])).map((r) => r.person_id);
      const who = await people(db, ids, ctx.now());
      return { ok: true, people: ids.map((id) => who.get(id) ?? { userId: id, displayName: null, username: null, country: null }) };
    };
    app.get('/v1/me/kindly', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      return me ? reply.send(await view(me)) : reply;
    });
    app.post<{ Body: { person?: unknown; username?: unknown; on?: unknown } }>('/v1/me/kindly', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      if (!me) return reply;
      const b = req.body ?? {};
      const name = typeof b.username === 'string' ? b.username.trim().replace(/^@/, '').toLowerCase() : '';
      const person = name ? (await db.query<{ owner_id: string }>("SELECT owner_id FROM usernames WHERE name = $1 AND status = 'current'", [name]))[0]?.owner_id : isId(b.person, 'user') ? b.person : null;
      if (!person || person === me || !(await db.query('SELECT 1 FROM users WHERE id = $1', [person])).length) return fail(reply, 'notFound', 'Nobody has that username.', { field: 'username' });
      if (b.on === false) await db.query('DELETE FROM kind_pauses WHERE user_id = $1 AND person_id = $2', [me, person]);
      else
        await db.transaction(async (tx) => {
          await tx.query('INSERT INTO kind_pauses (user_id, person_id, at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [me, person, ctx.now().toISOString()]);
          // What already stands in the list about them goes now, and nothing on its way arrives.
          await tx.query('DELETE FROM notifications WHERE user_id = $1 AND actor_id = $2 AND NOT (kind = ANY($3))', [me, person, STILL]);
        });
      return reply.send(await view(me));
    });
  };
}
