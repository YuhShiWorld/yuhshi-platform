import { nameProblem } from '../public-words';
import type { FastifyInstance } from 'fastify';
import { checkDisplayName, checkRealName, newId, personNameMessages, REAL_NAME_CHANGE_DAYS } from '@yuhshi/contracts';
import { appendToStream } from '@yuhshi/db';
import { requireSession, requireUser } from '../auth';
import { requireConfirmed } from '../sign-in';
import { edits as EDITS, nextChange } from '@yuhshi/registers/edits';
import { fail, type AppContext } from '../server';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Real name and display name (Master Blueprint L19). The real name is shown only to its owner and
 * used only where the law or payments require it; everyone else sees the display name.
 */
export function namesModule(ctx: AppContext) {
  return async (app: FastifyInstance) => {
    app.get('/v1/me/names', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const me = (await ctx.db.query<{ real_name: string | null; display_name: string | null }>('SELECT real_name, display_name FROM users WHERE id = $1', [userId]))[0];
      return reply.send({ ok: true, realName: me?.real_name ?? null, displayName: me?.display_name ?? null });
    });

    app.post<{ Body: { realName?: unknown; displayName?: unknown } }>('/v1/me/names', async (req, reply) => {
      const session = await requireSession(ctx.db, ctx.now(), req, reply);
      if (!session) return reply;
      const userId = session.userId;
      const body = req.body ?? {};
      const real = body.realName === undefined ? null : checkRealName(typeof body.realName === 'string' ? body.realName : '');
      const display = body.displayName === undefined ? null : checkDisplayName(typeof body.displayName === 'string' ? body.displayName : '');
      if (!real && !display) return fail(reply, 'invalid', 'Add your real name or display name.', { field: 'realName' });
      if (real && !real.ok) return fail(reply, 'invalid', personNameMessages[real.reason], { field: 'realName' });
      if (display && !display.ok) return fail(reply, 'invalid', personNameMessages[display.reason], { field: 'displayName' });
      const unkind = display?.ok ? nameProblem(display.name) : null;
      if (unkind) return fail(reply, 'invalid', unkind, { field: 'displayName' });
      const now = ctx.now();
      // Changing a real name already set is a critical action: "Confirm it's you" first (owner, 2026-12-03). So is
      // changing the display name after sign-up (owner, 2026-12-09, edits register).
      const before = (await ctx.db.query<{ real_name: string | null; display_name: string | null; signup_completed_at: string | Date | null }>('SELECT real_name, display_name, signup_completed_at FROM users WHERE id = $1', [userId]))[0];
      const renaming = Boolean(display?.ok && before?.display_name && before.display_name !== display.name && before.signup_completed_at);
      if ((real?.ok && before?.real_name && before.real_name !== real.name) || renaming) {
        if (!(await requireConfirmed(ctx.db, now, session.sessionId, reply))) return reply;
      }
      const outcome = await ctx.db.transaction(async (tx) => {
        const me = (await tx.query<{ real_name: string | null; display_name: string | null; real_name_changed_at: string | null; display_name_changed_at: string | Date | null; signup_completed_at: string | Date | null }>(
          'SELECT real_name, display_name, real_name_changed_at, display_name_changed_at, signup_completed_at FROM users WHERE id = $1',
          [userId],
        ))[0]!;
        const changed: string[] = [];
        if (real?.ok && real.name !== me.real_name) {
          if (me.real_name) {
            const last = me.real_name_changed_at ? new Date(me.real_name_changed_at).getTime() : 0;
            if (last && now.getTime() - last < REAL_NAME_CHANGE_DAYS * DAY_MS) return { error: 'tooSoon' as const };
            await tx.query('UPDATE users SET real_name = $2, real_name_changed_at = $3 WHERE id = $1', [userId, real.name, now.toISOString()]);
          } else {
            await tx.query('UPDATE users SET real_name = $2 WHERE id = $1', [userId, real.name]);
          }
          changed.push('realName');
        }
        if (display?.ok && display.name !== me.display_name) {
          // After sign-up, once every 7 days, and others see "Changed name recently" for 7 days.
          const counted = Boolean(me.display_name && me.signup_completed_at);
          const next = counted ? nextChange(me.display_name_changed_at ? new Date(me.display_name_changed_at).toISOString() : null, EDITS.names.displayNameEveryDays, now) : null;
          if (next) return { error: 'displayTooSoon' as const, next };
          await tx.query('UPDATE users SET display_name = $2, display_name_changed_at = COALESCE($3, display_name_changed_at) WHERE id = $1', [userId, display.name, counted ? now.toISOString() : null]);
          changed.push('displayName');
        }
        if (changed.length) {
          await appendToStream(tx, userId, {
            id: newId('event', now.getTime()),
            type: 'names.set',
            occurredAt: now.toISOString(),
            actor: { kind: 'server', id: 'identity' },
            subject: userId,
            // Never the real name: the event log is permanent.
            payload: { changed },
          });
        }
        return { changed };
      });
      if ('error' in outcome && outcome.error === 'displayTooSoon') return fail(reply, 'rateLimited', `You can change the name people see once every ${EDITS.names.displayNameEveryDays} days. Next on ${outcome.next.toISOString().slice(0, 10)}.`, { field: 'displayName' });
      if ('error' in outcome) return fail(reply, 'conflict', `You can change your real name once every ${REAL_NAME_CHANGE_DAYS} days. For a sooner change, contact Help.`, { field: 'realName' });
      return reply.send({ ok: true, ...outcome });
    });
  };
}
