/**
 * Unavailable for 1 hour (NOTICE, point 119; registers/notice.v1.json `iconMenu`): one tap in Notifications or in the
 * menu of YuhShi's icon. It only ever goes from available to unavailable and back: someone hidden stays hidden, and a
 * longer time someone chose is never made shorter by it. What it holds back is decided in profile-mode.ts, as always.
 */
import type { FastifyInstance } from 'fastify';
import { endOf, type ProfileState } from '@yuhshi/registers/profile-modes';
import { requireUser } from '../auth';
import { modeOf, settleVideos } from '../profile-mode';
import { fail, type AppContext } from '../server';

export function quietHourModule(ctx: AppContext) {
  const { db } = ctx;
  /** `chosen`: the person chose it, so they can end it; the same hours every week end by themselves. */
  const now = async (me: string) => {
    const m = await modeOf(db, me, ctx.now());
    const chosen = m.now !== 'here' && m.state === m.now;
    return { ok: true, state: m.now, chosen, until: chosen ? m.until : null };
  };
  return async (app: FastifyInstance) => {
    app.get('/v1/me/quiet-hour', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      return me ? reply.send(await now(me)) : reply;
    });
    app.post<{ Body: { on?: unknown } }>('/v1/me/quiet-hour', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      if (!me) return reply;
      const on = req.body?.on;
      if (typeof on !== 'boolean') return fail(reply, 'invalid', 'Choose on or off.');
      const at = ctx.now();
      const until = endOf('1h', at) as string;
      /** It really began here: only then is there something to undo. */
      const began = await db.transaction(async (tx) => {
        const was = (await tx.query<{ state: ProfileState; until: string | Date | null }>('SELECT state, until FROM profile_modes WHERE user_id = $1 FOR UPDATE', [me]))[0];
        const ends = was?.until ? new Date(was.until).getTime() : null;
        const state = !was || (ends !== null && ends <= at.getTime()) ? 'here' : was.state;
        if (!on) {
          await tx.query("UPDATE profile_modes SET state = 'here', until = NULL, reason = NULL, at = $2 WHERE user_id = $1 AND state = 'away'", [me, at.toISOString()]);
          return false;
        }
        if (state === 'hidden') return false;
        if (state === 'away') {
          await tx.query('UPDATE profile_modes SET until = $2, at = $3 WHERE user_id = $1 AND until < $2', [me, until, at.toISOString()]);
          return false;
        }
        await tx.query("INSERT INTO profile_modes (user_id, state, until, at) VALUES ($1, 'away', $2, $3) ON CONFLICT (user_id) DO UPDATE SET state = 'away', until = $2, reason = NULL, at = $3", [me, until, at.toISOString()]);
        // Hidden until a moment ago: the videos come back as the minute's job would have done.
        if (was?.state === 'hidden') await settleVideos(tx, me);
        return true;
      });
      return reply.send({ ...(await now(me)), began });
    });
  };
}
