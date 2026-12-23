import type { FastifyInstance } from 'fastify';
import { requireUser } from '../auth';
import type { AppContext } from '../server';
import { mutualsOf } from './calls-shared';
import { people } from './posts';

/**
 * YuhChat (open build list B14; build session M1): private messages, only between people who keep up with each other.
 * This first part is the door other places use: who you can chat with.
 */
export function chatModule(ctx: AppContext) {
  return async (app: FastifyInstance) => {
    // The people you can chat with: you keep up with each other, and nobody blocked anybody.
    app.get('/v1/chat/people', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const ids = await mutualsOf(ctx.db, userId);
      const who = await people(ctx.db, ids, ctx.now());
      return reply.send({ ok: true, people: ids.map((id) => who.get(id)).filter(Boolean) });
    });
  };
}
