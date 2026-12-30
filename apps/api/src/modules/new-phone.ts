/**
 * New phone (NOTICE, point 67; registers/new-phone.v1.json): what the old device sealed is handed to the new one, once.
 * The code that carries it is made and used in recovery.ts, as for the Home Screen of an iPhone. The key never comes here.
 */
import type { FastifyInstance } from 'fastify';
import { newPhone } from '@yuhshi/registers/new-phone';
import { requireSession } from '../auth';
import { fail, type AppContext } from '../server';
import { cleanCode, codeHash } from '../sign-in';

/** Sealed as packages/sync writes it (`s1.nonce.body`), and not too big. */
export const isSealed = (v: unknown): v is string => typeof v === 'string' && v.length <= newPhone.maxBytes && /^s1\.[\w-]{16}\.[\w-]{22,}$/.test(v);

export function newPhoneModule(ctx: AppContext) {
  return async (app: FastifyInstance) => {
    /** On the new phone, signed in. A code that wasn't used to sign in, because it was signed in already, is used by this. */
    app.post<{ Body: { code?: unknown } }>('/v1/me/new-phone', async (req, reply) => {
      const s = await requireSession(ctx.db, ctx.now(), req, reply);
      if (!s) return reply;
      const here = (await ctx.db.query<{ shared: boolean }>('SELECT shared FROM sessions WHERE id = $1', [s.sessionId]))[0];
      if (!here || here.shared) return fail(reply, 'forbidden', "Choices don't go to a shared device.");
      const hash = codeHash(cleanCode(req.body?.code));
      const row = await ctx.db.transaction(async (tx) => {
        const r = (await tx.query<{ id: string; bring: string }>(
          "SELECT id, bring FROM device_approvals WHERE code_hash = $1 AND user_id = $2 AND approved_by LIKE 'home:%' AND approved_by <> $4 AND status IN ('approved', 'used') AND bring IS NOT NULL AND expires_at > $3 FOR UPDATE",
          [hash, s.userId, ctx.now().toISOString(), `home:${s.sessionId}`],
        ))[0];
        if (r) await tx.query("UPDATE device_approvals SET status = 'used', bring = NULL WHERE id = $1", [r.id]);
        return r;
      });
      if (!row) return fail(reply, 'notFound', 'That code has ended, or it belongs to another account. Make a new one.');
      return reply.send({ ok: true, bring: row.bring });
    });
    /** On the old device, while it shows the code: has the new phone taken it? */
    app.get('/v1/me/new-phone', async (req, reply) => {
      const s = await requireSession(ctx.db, ctx.now(), req, reply);
      if (!s) return reply;
      const r = (await ctx.db.query<{ status: string; waits: boolean }>(
        'SELECT status, bring IS NOT NULL AS waits FROM device_approvals WHERE user_id = $1 AND approved_by = $2 AND expires_at > $3 ORDER BY created_at DESC, id DESC LIMIT 1',
        [s.userId, `home:${s.sessionId}`, ctx.now().toISOString()],
      ))[0];
      return reply.send({ ok: true, state: !r || r.status === 'declined' ? 'ended' : r.status === 'used' && !r.waits ? 'there' : 'waiting' });
    });
  };
}

/** What nobody took goes with its code. */
export async function forgetBrought(ctx: AppContext): Promise<void> {
  await ctx.db.query('UPDATE device_approvals SET bring = NULL WHERE bring IS NOT NULL AND expires_at <= $1', [ctx.now().toISOString()]);
}
