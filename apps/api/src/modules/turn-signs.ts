import type { FastifyInstance } from 'fastify';
import { isDoing, type ChatDoing } from '@yuhshi/registers/chat';
import { chat as C } from '@yuhshi/registers/chat';
import { requireUser } from '../auth';
import { fail, type AppContext } from '../server';
import { signChoices } from './chat-signs';
import { blockedEitherWay } from './safety';

/**
 * Message signs in YuhTurns (registers/chat.v1.json signs; M's list, 2026-12-23): your newest turn shows Sent,
 * Received or Read, and the other person's picture carries the spark while they write, add a photo or record a video
 * (coral). Read and doing each work both ways and can be switched off in Settings › Message signs, as in YuhChat.
 * What someone is doing lives only in this server's memory for a few seconds: never stored, never what they write.
 */
export type TurnSign = 'sent' | 'received' | 'read';

export function turnSign(t: { opened_at: string | Date | null; received_at: string | Date | null }, shareRead: boolean): TurnSign {
  if (t.opened_at && shareRead) return 'read';
  return t.opened_at || t.received_at ? 'received' : 'sent';
}

type Who = { asker_id: string; partner_id: string | null; status: string };
/** exchange → person → what, and when it ends by itself. */
const now = new Map<string, Map<string, { what: ChatDoing; until: number }>>();

/** The other person's doing in this YuhShi, if both share it and it has not ended. */
function theirDoing(exchangeId: string, otherId: string, at: number): ChatDoing | null {
  const d = now.get(exchangeId)?.get(otherId);
  if (!d) return null;
  if (d.until > at) return d.what;
  now.get(exchangeId)!.delete(otherId);
  return null;
}

export function turnSignRoutes(app: FastifyInstance, ctx: AppContext, exchangeFor: (id: string) => Promise<Who | null>): void {
  const db = ctx.db;
  const people = async (id: string, me: string) => {
    const x = await exchangeFor(id);
    if (!x || x.status !== 'active' || !x.partner_id || (x.asker_id !== me && x.partner_id !== me)) return null;
    const other = x.asker_id === me ? x.partner_id : x.asker_id;
    return (await blockedEitherWay(db, me, other)) ? null : { other };
  };

  // What I am doing in this YuhShi, for a few seconds; null ends it at once. The same answer either way.
  app.post<{ Params: { id: string }; Body: { doing?: unknown } }>('/v1/exchanges/:id/doing', async (req, reply) => {
    const me = await requireUser(db, ctx.now(), req, reply);
    if (!me) return reply;
    const what = req.body?.doing;
    if (what !== null && !isDoing(what)) return fail(reply, 'invalid', 'Something in the request is not right. Check it and try again.');
    const p = await people(req.params.id, me);
    const mine = now.get(req.params.id);
    if (what === null || !p || !(await signChoices(db, [me])).get(me)!.doing) mine?.delete(me);
    else now.set(req.params.id, (mine ?? new Map()).set(me, { what, until: ctx.now().getTime() + C.signs.doingSeconds * 1000 }));
    return reply.send({ ok: true });
  });

  // The open YuhShi, asked every couple of seconds: what they are doing right now, and the sign on my newest turn.
  app.get<{ Params: { id: string } }>('/v1/exchanges/:id/now', async (req, reply) => {
    const me = await requireUser(db, ctx.now(), req, reply);
    if (!me) return reply;
    const p = await people(req.params.id, me);
    if (!p) return reply.send({ ok: true, doing: null, sign: null });
    const choices = await signChoices(db, [me, p.other]);
    const both = (k: 'read' | 'doing') => choices.get(me)![k] && choices.get(p.other)![k];
    const newest = (await db.query<{ opened_at: string | Date | null; received_at: string | Date | null }>(
      'SELECT opened_at, received_at FROM exchange_turns WHERE exchange_id = $1 AND user_id = $2 AND removed_at IS NULL ORDER BY created_at DESC LIMIT 1',
      [req.params.id, me],
    ))[0];
    return reply.send({ ok: true, doing: both('doing') ? theirDoing(req.params.id, p.other, ctx.now().getTime()) : null, sign: newest ? turnSign(newest, both('read')) : null });
  });
}
