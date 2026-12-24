import type { FastifyInstance } from 'fastify';
import type { Db } from '@yuhshi/db';
import { notifications as N } from '@yuhshi/registers/notifications';
import { requireUser } from '../auth';
import type { AppContext } from '../server';

/**
 * "Important" Live (Keep up settings, improvement 32, LOCKED; registers/notifications.v1.json keepUp.importantLive): a
 * host can mark one Live a week. There is no "notify everyone": it only reaches people who chose to hear about Live in
 * a round-up as well, never someone who paused them or chose Nothing, and the host never learns who that is.
 */
const WEEK = 7 * 86_400_000;

/** When this host can mark the next one; null: now. */
export async function importantFrom(db: Db, hostId: string, now: Date): Promise<string | null> {
  const last = await db.query<{ at: string | Date }>('SELECT started_at AS at FROM pub_streams WHERE host_id = $1 AND important AND started_at > $2 ORDER BY started_at DESC', [hostId, new Date(now.getTime() - WEEK).toISOString()]);
  return last.length < N.keepUp.importantLive.perWeek ? null : new Date(new Date(last.at(-1)!.at).getTime() + WEEK).toISOString();
}
/** Marks this Live if the host still can; two at the same moment count as one. A private one reaches only the invited anyway. */
export async function markImportant(db: Db, hostId: string, streamId: string, now: Date): Promise<boolean> {
  return db.transaction(async (tx) => {
    await tx.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [hostId]);
    if (await importantFrom(tx, hostId, now)) return false;
    return (await tx.query("UPDATE pub_streams SET important = true WHERE id = $1 AND host_id = $2 AND audience <> 'private' RETURNING id", [streamId, hostId])).length > 0;
  });
}

export function importantLiveModule(ctx: AppContext) {
  return async (app: FastifyInstance) => {
    app.get('/v1/me/important-live', async (req, reply) => {
      const me = await requireUser(ctx.db, ctx.now(), req, reply);
      return me ? reply.send({ ok: true, from: await importantFrom(ctx.db, me, ctx.now()) }) : reply;
    });
  };
}
