import type { FastifyInstance } from 'fastify';
import { isId } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { chat as C, isDoing, signOf, type ChatDoing } from '@yuhshi/registers/chat';
import { requireUser } from '../auth';
import { fail, type AppContext } from '../server';
import { canChat, chatOf } from './chat';
import { blockedEitherWay } from './safety';

/**
 * Message signs, "the bridge" (registers/chat.v1.json signs; owner approved, 2026-12-23): Sent, Received and Read on
 * your own messages, and what the other person is doing right now. Read and doing each work both ways and can be
 * switched off. What someone is doing lives only in this server's memory for a few seconds: it is never stored, and it
 * never says what they write.
 */
export type SignChoices = { read: boolean; doing: boolean };

/** What each person chose; on unless they switched it off. */
export async function signChoices(db: Db, ids: string[]): Promise<Map<string, SignChoices>> {
  const rows = await db.query<{ user_id: string; read: boolean; doing: boolean }>('SELECT user_id, read, doing FROM chat_sign_settings WHERE user_id = ANY($1)', [ids]);
  const by = new Map(rows.map((r) => [r.user_id, { read: r.read, doing: r.doing }]));
  return new Map(ids.map((id) => [id, by.get(id) ?? { read: true, doing: true }]));
}

/** from → to → what, and when it ends by itself. */
const now = new Map<string, Map<string, { what: ChatDoing; until: number }>>();
export function stopDoing(from: string, to: string): void {
  const mine = now.get(to);
  mine?.delete(from);
  if (mine && !mine.size) now.delete(to);
}
function doingTo(me: string, at: number): Array<[string, ChatDoing]> {
  const out: Array<[string, ChatDoing]> = [];
  for (const [from, d] of now.get(me) ?? []) {
    if (d.until > at) out.push([from, d.what]);
    else stopDoing(from, me);
  }
  return out;
}

export function chatSignsModule(ctx: AppContext) {
  return async (app: FastifyInstance) => {
    const db = ctx.db;
    app.get('/v1/me/chat-signs', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      return me ? reply.send({ ok: true, ...(await signChoices(db, [me])).get(me)! }) : reply;
    });
    app.put<{ Body: { read?: unknown; doing?: unknown } }>('/v1/me/chat-signs', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      if (!me) return reply;
      const was = (await signChoices(db, [me])).get(me)!;
      const next = { read: typeof req.body?.read === 'boolean' ? req.body.read : was.read, doing: typeof req.body?.doing === 'boolean' ? req.body.doing : was.doing };
      await db.query('INSERT INTO chat_sign_settings (user_id, read, doing) VALUES ($1, $2, $3) ON CONFLICT (user_id) DO UPDATE SET read = $2, doing = $3', [me, next.read, next.doing]);
      return reply.send({ ok: true, ...next });
    });

    // One of your devices has the messages waiting for you: their writers see Received.
    app.post('/v1/chat/received', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      if (!me) return reply;
      await db.query('UPDATE chat_messages m SET received_at = $2 FROM chats c WHERE c.id = m.chat_id AND (c.a_id = $1 OR c.b_id = $1) AND m.sender_id <> $1 AND m.received_at IS NULL', [me, ctx.now().toISOString()]);
      return reply.send({ ok: true });
    });

    // What I am doing in this chat, for a few seconds; null ends it at once.
    app.post<{ Params: { userId: string }; Body: { doing?: unknown } }>('/v1/chat/with/:userId/doing', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      if (!me) return reply;
      const other = req.params.userId;
      const what = req.body?.doing;
      if (what !== null && !isDoing(what)) return fail(reply, 'invalid', 'Something in the request is not right. Check it and try again.');
      if (what === null || !isId(other, 'user') || !(await signChoices(db, [me])).get(me)!.doing || !(await canChat(db, me, other))) stopDoing(me, other);
      else now.set(other, (now.get(other) ?? new Map()).set(me, { what, until: ctx.now().getTime() + C.signs.doingSeconds * 1000 }));
      // The same answer either way: whether they can see it is theirs.
      return reply.send({ ok: true });
    });

    // The open chat, asked every couple of seconds: what they are doing, the newest message and the sign on yours.
    app.get<{ Params: { userId: string } }>('/v1/chat/with/:userId/now', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      if (!me) return reply;
      const other = req.params.userId;
      const id = isId(other, 'user') && !(await blockedEitherWay(db, me, other)) ? await chatOf(db, me, other) : null;
      const choices = await signChoices(db, [me, other]);
      const doing = choices.get(me)!.doing && (await canChat(db, me, other)) ? (doingTo(me, ctx.now().getTime()).find(([from]) => from === other)?.[1] ?? null) : null;
      if (!id) return reply.send({ ok: true, doing, newest: null, sign: null });
      const newest = (await db.query<{ id: string }>('SELECT id FROM chat_messages WHERE chat_id = $1 AND NOT ($2 = ANY(hidden_for)) ORDER BY at DESC, id DESC LIMIT 1', [id, me]))[0]?.id ?? null;
      const mine = (await db.query<{ id: string; received_at: string | null; seen_at: string | null; read_shared: boolean }>('SELECT id, received_at, seen_at, read_shared FROM chat_messages WHERE chat_id = $1 AND sender_id = $2 AND NOT ($2 = ANY(hidden_for)) ORDER BY at DESC, id DESC LIMIT 1', [id, me]))[0];
      return reply.send({ ok: true, doing, newest, sign: mine ? { id: mine.id, state: signOf(mine, choices.get(me)!.read && choices.get(other)!.read) } : null });
    });

    // Your list of chats: who is writing to you right now.
    app.get('/v1/chat/doing', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      if (!me) return reply;
      const out: Record<string, ChatDoing> = {};
      const all = doingTo(me, ctx.now().getTime());
      if (all.length && (await signChoices(db, [me])).get(me)!.doing) for (const [from, what] of all) if (await canChat(db, me, from)) out[from] = what;
      return reply.send({ ok: true, doing: out });
    });
  };
}
