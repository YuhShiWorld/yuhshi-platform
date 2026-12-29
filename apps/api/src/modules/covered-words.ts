/** Staff (role "safety"): public words that may hurt, the most serious first. A person clears, keeps covered or decides. */
import type { FastifyInstance } from 'fastify';
import type { Db } from '@yuhshi/db';
import { safety } from '@yuhshi/registers';
import { violations as V } from '@yuhshi/registers/violations';
import { dueHours, waitingSql } from '../public-words';
import { fail, type AppContext } from '../server';
import { requireStaffRole } from '../staff';
import { iso, preview, violate } from '../violations';
import { notify } from './notifications';

type Waiting = { kind: string; id: string; user_id: string; rule: string; level: number; state: string; words: string; at: string | Date };

export function coveredWordsModule(ctx: AppContext) {
  return async (app: FastifyInstance) => {
    app.get('/internal/v1/safety/words', async (req, reply) => {
      const me = await requireStaffRole(ctx, req, reply, 'safety');
      if (!me) return reply;
      const now = ctx.now();
      const rows = await ctx.db.query<Waiting>(waitingSql, [me]);
      const items = [];
      for (const r of rows) {
        const u = (await ctx.db.query<{ display_name: string | null; username: string | null }>("SELECT u.display_name, n.name AS username FROM users u LEFT JOIN usernames n ON n.owner_id = u.id AND n.status = 'current' WHERE u.id = $1", [r.user_id]))[0];
        const guideline = (V.covered.rules as Record<string, string>)[r.rule]!;
        items.push({
          kind: r.kind, id: r.id, rule: r.rule, guideline, level: r.level, held: r.state === 'held', words: r.words, at: iso(r.at),
          overdue: now.getTime() > new Date(r.at).getTime() + dueHours(r.level) * 3_600_000,
          person: { userId: r.user_id, displayName: u?.display_name ?? null, username: u?.username ?? null },
          brings: await preview(ctx.db, { userId: r.user_id, rule: guideline, what: r.kind }, now),
        });
      }
      return reply.send({ ok: true, items });
    });

    app.post<{ Params: { kind: string; id: string }; Body: { did?: unknown; rule?: unknown } }>('/internal/v1/safety/words/:kind/:id', async (req, reply) => {
      const me = await requireStaffRole(ctx, req, reply, 'safety');
      if (!me) return reply;
      const did = req.body?.did;
      if (did !== 'clear' && did !== 'keep' && did !== 'violation') return fail(reply, 'invalid', 'Choose what to do.', { field: 'did' });
      const now = ctx.now();
      const said = await ctx.db.transaction(async (tx) => {
        const w = (await tx.query<Waiting & { decided_at: unknown }>('SELECT * FROM public_words WHERE kind = $1 AND id = $2 FOR UPDATE', [req.params.kind, req.params.id]))[0];
        if (!w) return fail(reply, 'notFound', 'There is nothing here.');
        if (w.user_id === me) return fail(reply, 'forbidden', 'Someone else must decide about your own words.');
        if (w.decided_at) return fail(reply, 'conflict', 'This is already answered.');
        const rule = typeof req.body?.rule === 'string' && safety.guidelines.some((g) => g.id === req.body!.rule) ? req.body.rule : (V.covered.rules as Record<string, string>)[w.rule]!;
        if (did === 'violation') return { ok: true as const, ...(await violate(tx as unknown as Db, { userId: w.user_id, rule, what: w.kind, subjectId: w.id, by: me }, now)) };
        await tx.query("UPDATE public_words SET state = $3, decided_by = $4, decided_at = $5 WHERE kind = $1 AND id = $2", [w.kind, w.id, did === 'clear' ? 'clear' : 'breaks', me, now.toISOString()]);
        // Everyone can read it now: its writer was waiting for that.
        if (did === 'clear' && w.state === 'held') await notify(tx as unknown as Db, { userId: w.user_id, kind: 'words-cleared', subject: w.id, now });
        return { ok: true as const };
      });
      return 'ok' in said ? reply.send(said) : said;
    });
  };
}
