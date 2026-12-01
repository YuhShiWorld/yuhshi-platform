import type { FastifyInstance } from 'fastify';
import { ageCheckMethods, newId, type AgeCheckMethod, type AgeCheckPassed } from '@yuhshi/contracts';
import { appendToStream } from '@yuhshi/db';
import { appOrigin, requireUser } from '../auth';
import { fail, type AppContext } from '../server';

/**
 * The age check before first contact (Master Blueprint L4, S2). One highly effective check through a
 * licensed partner, paid by Yuhshi. Only adult yes, method and date are kept. Until it passes, no
 * match, exchange or message can start (see the sync gate).
 */
export function ageModule(ctx: AppContext) {
  return async (app: FastifyInstance) => {
    // The ways this partner can check, in the order the app shows them. Nothing about the person is read.
    app.get('/v1/age-check/methods', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      return reply.send({ ok: true, methods: ageCheckMethods.filter((m) => ctx.providers.ageCheck.methods.includes(m)) });
    });

    app.post<{ Body: { method?: unknown } }>('/v1/age-check', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const method = req.body?.method as AgeCheckMethod;
      if (!ageCheckMethods.includes(method) || !ctx.providers.ageCheck.methods.includes(method)) {
        return fail(reply, 'invalid', 'Choose one of the age check options shown.', { field: 'method' });
      }
      const done = (await ctx.db.query<{ age_checked_at: string | null }>('SELECT age_checked_at FROM users WHERE id = $1', [userId]))[0];
      if (done?.age_checked_at) return reply.send({ ok: true, passed: true });
      const now = ctx.now();
      const checkId = newId('ageCheck', now.getTime());
      const started = await ctx.providers.ageCheck.start({ checkId, method, // Back to the app's Age check screen (app.yuhshi.com), never the public site, which has no such page.
        returnUrl: `${appOrigin(ctx.siteOrigin)}/settings/age-check#check=${checkId}` });
      await ctx.db.query(
        "INSERT INTO age_checks (id, user_id, method, provider, provider_ref, status, created_at) VALUES ($1, $2, $3, $4, $5, 'pending', $6)",
        [checkId, userId, method, ctx.providers.ageCheck.name, started.ref, now.toISOString()],
      );
      return reply.status(201).send({ ok: true, checkId, next: started.next });
    });

    app.post<{ Params: { id: string } }>('/v1/age-check/:id/finish', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const check = (await ctx.db.query<{ method: AgeCheckMethod; provider_ref: string; status: string }>(
        'SELECT method, provider_ref, status FROM age_checks WHERE id = $1 AND user_id = $2', [req.params.id, userId],
      ))[0];
      if (!check) return fail(reply, 'notFound', 'There is nothing here.');
      if (check.status === 'passed') return reply.send({ ok: true, passed: true });

      const outcome = await ctx.providers.ageCheck.outcome(check.provider_ref);
      if (outcome === 'pending') return reply.status(202).send({ ok: true, passed: false, status: 'pending', message: 'Still checking. This usually takes under a minute.' });
      const now = ctx.now();
      if (outcome === 'adult') {
        await ctx.db.transaction(async (tx) => {
          await tx.query("UPDATE age_checks SET status = 'passed', finished_at = $2 WHERE id = $1", [req.params.id, now.toISOString()]);
          await tx.query('UPDATE users SET age_checked_at = $2, age_method = $3 WHERE id = $1', [userId, now.toISOString(), check.method]);
          const payload: AgeCheckPassed = { adult: true, method: check.method, checkedAt: now.toISOString().slice(0, 10) };
          await appendToStream(tx, userId, {
            id: newId('event', now.getTime()),
            type: 'age.check_passed',
            occurredAt: now.toISOString(),
            actor: { kind: 'server', id: 'identity' },
            subject: userId,
            payload,
          });
        });
        return reply.send({ ok: true, passed: true });
      }
      // Nothing is kept about a check that did not pass: no record that someone may be under 18 (L4, privacy).
      await ctx.db.query('DELETE FROM age_checks WHERE id = $1', [req.params.id]);
      if (outcome === 'not-adult') {
        return reply.send({ ok: true, passed: false, status: 'not-passed', message: 'We could not confirm you are 18 or over. Yuhshi is for adults only, so meeting and messaging people stays closed.' });
      }
      return reply.send({ ok: true, passed: false, status: 'failed', message: 'The check did not finish. You can try again or choose another option.' });
    });
  };
}
