import type { FastifyInstance } from 'fastify';
import { canChangeUsername, checkUsername, newId, normaliseUsername, suggestUsernames, usernameMessages, USERNAME_CHANGE_DAYS } from '@yuhshi/contracts';
import { appendToStream, type Db } from '@yuhshi/db';
import { requireUser } from '../auth';
import { nameHeld, nameReview } from './cases';
import { fail, type AppContext } from '../server';

/** Advisor-reviewed slur and insult lists arrive with W4; until then only the shared rules apply. */
const blockedWords: readonly string[] = [];

/** Who holds a name (as current or previous), if anyone. */
async function holder(db: Db, name: string) {
  return (await db.query<{ owner_id: string; status: 'current' | 'previous' }>('SELECT owner_id, status FROM usernames WHERE name = $1', [name]))[0];
}

/** Free names for suggestions: checked against the rules and the table. */
async function suggestionsFor(db: Db, input: string) {
  const taken = new Set((await db.query<{ name: string }>("SELECT name FROM usernames WHERE name LIKE $1 || '%'", [normaliseUsername(input).slice(0, 20)])).map((r) => r.name));
  return suggestUsernames(input, (n) => !taken.has(n) && checkUsername(n, blockedWords).ok);
}

/**
 * Usernames (Username and Handle Framework): one format, owned forever, one change every 30 days,
 * old names redirect to the owner and are never reissued. Every decision is the server's.
 */
export function usernamesModule(ctx: AppContext) {
  return async (app: FastifyInstance) => {
    app.get<{ Querystring: { name?: string } }>('/v1/usernames/check', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const input = String(req.query.name ?? '');
      const checked = checkUsername(input, blockedWords);
      if (!checked.ok) return reply.send({ ok: true, free: false, reason: checked.reason, message: usernameMessages[checked.reason], suggestions: await suggestionsFor(ctx.db, input) });
      const held = await holder(ctx.db, checked.username);
      if ((held && held.owner_id !== userId) || (await nameHeld(ctx.db, checked.username))) {
        return reply.send({ ok: true, free: false, reason: 'taken', message: 'That username is taken. Try one of these.', suggestions: await suggestionsFor(ctx.db, input) });
      }
      return reply.send({ ok: true, free: true, username: checked.username });
    });

    app.post<{ Body: { username?: unknown } }>('/v1/usernames', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const asked = typeof req.body?.username === 'string' ? req.body.username : '';
      let checked = checkUsername(asked, blockedWords);
      if (!checked.ok && checked.reason === 'review') {
        // Look-alike names wait for a person (Username Framework 2.5); once allowed, the person may take it.
        const wanted = normaliseUsername(asked);
        if ((await nameReview(ctx.db, ctx.now(), userId, wanted)) === 'allowed') checked = { ok: true, username: wanted };
      }
      if (!checked.ok) return fail(reply, 'invalid', usernameMessages[checked.reason], { field: 'username' });
      const name = checked.username;
      if (await nameHeld(ctx.db, name)) return fail(reply, 'conflict', 'That username is taken. Try one of these.', { field: 'username' });
      const now = ctx.now();
      const outcome = await ctx.db.transaction(async (tx) => {
        const held = await holder(tx, name);
        if (held && held.owner_id !== userId) return { error: 'taken' as const };
        const me = (await tx.query<{ username_changed_at: string | null }>('SELECT username_changed_at FROM users WHERE id = $1', [userId]))[0]!;
        const current = (await tx.query<{ name: string }>("SELECT name FROM usernames WHERE owner_id = $1 AND status = 'current'", [userId]))[0];
        if (current?.name === name) return { username: name, changed: false };
        const changedAt = me.username_changed_at ? new Date(me.username_changed_at).toISOString() : null;
        if (current && !canChangeUsername(changedAt, now)) return { error: 'tooSoon' as const };
        if (current) await tx.query("UPDATE usernames SET status = 'previous' WHERE name = $1", [current.name]);
        if (held) await tx.query("UPDATE usernames SET status = 'current' WHERE name = $1", [name]);
        else await tx.query("INSERT INTO usernames (name, owner_id, status, claimed_at) VALUES ($1, $2, 'current', $3)", [name, userId, now.toISOString()]);
        if (current) await tx.query('UPDATE users SET username_changed_at = $2 WHERE id = $1', [userId, now.toISOString()]);
        await appendToStream(tx, userId, {
          id: newId('event', now.getTime()),
          type: current ? 'username.changed' : 'username.claimed',
          occurredAt: now.toISOString(),
          actor: { kind: 'server', id: 'identity' },
          subject: userId,
          payload: current ? { from: current.name, to: name } : { username: name, kind: 'person' },
        });
        return { username: name, changed: true };
      });
      if ('error' in outcome) {
        if (outcome.error === 'taken') return fail(reply, 'conflict', 'That username is taken. Try another.', { field: 'username' });
        return fail(reply, 'conflict', `You can change your username once every ${USERNAME_CHANGE_DAYS} days.`, { field: 'username' });
      }
      return reply.send({ ok: true, ...outcome });
    });

    // Opening @name: an old name redirects to its owner's current name. Members' pages are never indexed.
    app.get<{ Params: { name: string } }>('/v1/usernames/:name', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const name = normaliseUsername(req.params.name);
      const held = await holder(ctx.db, name);
      if (!held) return fail(reply, 'notFound', 'There is nothing here.');
      if (held.status === 'current') return reply.send({ ok: true, username: name, redirect: false });
      const current = (await ctx.db.query<{ name: string }>("SELECT name FROM usernames WHERE owner_id = $1 AND status = 'current'", [held.owner_id]))[0];
      if (!current) return fail(reply, 'notFound', 'There is nothing here.');
      return reply.send({ ok: true, username: current.name, redirect: true });
    });
  };
}
