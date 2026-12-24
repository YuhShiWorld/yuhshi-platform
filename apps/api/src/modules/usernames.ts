import type { FastifyInstance } from 'fastify';
import { canChangeUsername, checkUsername, newId, normaliseUsername, suggestUsernames, usernameMessages, USERNAME_CHANGE_DAYS } from '@yuhshi/contracts';
import { appendToStream, type Db } from '@yuhshi/db';
import { requireUser } from '../auth';
import { nameHeld, nameReview } from './cases';
import { fail, type AppContext } from '../server';
import { codeSpells, wordVerdict } from '../blocked-words';
import { refuseCodes } from '@yuhshi/registers/links';
import { edits as EDITS, usernameChange } from '@yuhshi/registers/edits';

/** Offensive words, English and Arabic first (blocked-words.v1.json). They stay on the server. */
const blockedWords = wordVerdict;
refuseCodes(codeSpells);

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
        const me = (await tx.query<{ username_changed_at: string | null; username_free_used: boolean; created_at: string | Date; signup_completed_at: string | Date | null }>('SELECT username_changed_at, username_free_used, created_at, signup_completed_at FROM users WHERE id = $1', [userId]))[0]!;
        const current = (await tx.query<{ name: string }>("SELECT name FROM usernames WHERE owner_id = $1 AND status = 'current'", [userId]))[0];
        if (current?.name === name) return { username: name, changed: false };
        const changedAt = me.username_changed_at ? new Date(me.username_changed_at).toISOString() : null;
        // Once every 30 days; a new member's one free change in the first 7 days doesn't start the wait (owner,
        // 2026-12-09). Changes before sign-up is finished are free too.
        const rule = usernameChange({ joinedAt: new Date(me.signup_completed_at ?? me.created_at).toISOString(), changedAt, freeUsed: me.username_free_used, now });
        const beforeSignUp = !me.signup_completed_at;
        if (current && !beforeSignUp && !rule.ok) return { error: 'tooSoon' as const };
        if (current && !beforeSignUp && rule.ok && !rule.free && !canChangeUsername(changedAt, now)) return { error: 'tooSoon' as const };
        if (current) await tx.query("UPDATE usernames SET status = 'previous' WHERE name = $1", [current.name]);
        if (held) await tx.query("UPDATE usernames SET status = 'current' WHERE name = $1", [name]);
        else await tx.query("INSERT INTO usernames (name, owner_id, status, claimed_at) VALUES ($1, $2, 'current', $3)", [name, userId, now.toISOString()]);
        if (current && !beforeSignUp) {
          const free = rule.ok && rule.free;
          // The old name is kept for 24 hours' undo and shown as "Changed username recently" for 30 days.
          await tx.query('UPDATE users SET username_changed_at = CASE WHEN $3 THEN username_changed_at ELSE $2 END, username_free_used = username_free_used OR $3, username_before = $4 WHERE id = $1', [userId, now.toISOString(), free, current.name]);
          await tx.query("UPDATE users SET username_undo_until = $2 WHERE id = $1", [userId, new Date(now.getTime() + EDITS.names.usernameUndoHours * 3_600_000).toISOString()]);
        }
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

    // Undo a username change within 24 hours: back to the held old name; it doesn't count as another change.
    app.post('/v1/usernames/undo', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const now = ctx.now();
      const outcome = await ctx.db.transaction(async (tx) => {
        const me = (await tx.query<{ username_before: string | null; username_undo_until: string | Date | null }>('SELECT username_before, username_undo_until FROM users WHERE id = $1', [userId]))[0];
        if (!me?.username_before || !me.username_undo_until || new Date(me.username_undo_until) < now) return null;
        const old = await holder(tx, me.username_before);
        if (!old || old.owner_id !== userId) return null;
        const current = (await tx.query<{ name: string }>("SELECT name FROM usernames WHERE owner_id = $1 AND status = 'current'", [userId]))[0];
        if (current) await tx.query("UPDATE usernames SET status = 'previous' WHERE name = $1", [current.name]);
        await tx.query("UPDATE usernames SET status = 'current' WHERE name = $1", [me.username_before]);
        await tx.query('UPDATE users SET username_before = NULL, username_undo_until = NULL, username_changed_at = NULL WHERE id = $1', [userId]);
        await appendToStream(tx, userId, { id: newId('event', now.getTime()), type: 'username.changed', occurredAt: now.toISOString(), actor: { kind: 'server', id: 'identity' }, subject: userId, payload: { from: current?.name ?? null, to: me.username_before, undo: true } });
        return me.username_before;
      });
      if (!outcome) return fail(reply, 'conflict', `A username change can be undone within ${EDITS.names.usernameUndoHours} hours.`);
      return reply.send({ ok: true, username: outcome });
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
