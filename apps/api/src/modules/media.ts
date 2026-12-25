import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { appendToStream } from '@yuhshi/db';
import { requireUser } from '../auth';
import { fail, type AppContext } from '../server';

export const MEDIA_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The 90-day rule (G9, Lean Free rule L9): exchange media is deleted from YuhShi's servers after 90 days
 * unless everyone in the exchange saved it. Runs on a schedule; safe to run twice (each file is removed once).
 * The event records only which media went, never what it showed.
 */
export async function expireMedia(ctx: AppContext): Promise<{ removed: number; bytes: number }> {
  const now = ctx.now();
  const cutoff = new Date(now.getTime() - MEDIA_DAYS * DAY_MS).toISOString();
  const due = await ctx.db.query<{ id: string; exchange_id: string; storage_key: string; bytes: string | number }>(
    `SELECT id, exchange_id, storage_key, bytes FROM media_items
     WHERE deleted_at IS NULL AND exchange_id IS NOT NULL AND status <> 'escalated' AND stored_at < $1 AND NOT (saved_by @> participants)
       -- What is in a Time Capsule stays until 90 days after it opened.
       AND NOT EXISTS (SELECT 1 FROM exchanges x WHERE x.id = exchange_id AND x.capsule AND (x.status IN ('active', 'sealed') OR x.completed_at >= $1))
     ORDER BY stored_at LIMIT 500`,
    [cutoff],
  );
  let bytes = 0;
  for (const m of due) {
    await ctx.files.remove(m.storage_key);
    await ctx.db.transaction(async (tx) => {
      const marked = await tx.query('UPDATE media_items SET deleted_at = $2 WHERE id = $1 AND deleted_at IS NULL RETURNING id', [m.id, now.toISOString()]);
      if (!marked.length) return;
      await appendToStream(tx, m.exchange_id, {
        id: newId('event', now.getTime()),
        type: 'exchange.media_expired',
        occurredAt: now.toISOString(),
        actor: { kind: 'server', id: 'media' },
        subject: m.exchange_id,
        payload: { mediaId: m.id },
      });
    });
    bytes += Number(m.bytes);
  }
  return { removed: due.length, bytes };
}

export function mediaModule(ctx: AppContext) {
  return async (app: FastifyInstance) => {
    /** "Keep this": kept beyond 90 days only once everyone in the exchange has chosen to keep it (G9, mutual consent). */
    app.post<{ Params: { id: string } }>('/v1/media/:id/save', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const now = ctx.now();
      const m = (
        await ctx.db.query<{ exchange_id: string; participants: string[]; saved_by: string[]; deleted_at: string | null }>(
          'SELECT exchange_id, participants, saved_by, deleted_at FROM media_items WHERE id = $1',
          [req.params.id],
        )
      )[0];
      if (!m || !m.participants.includes(userId)) return fail(reply, 'notFound', 'There is nothing here.');
      if (m.deleted_at) return fail(reply, 'conflict', 'This was removed after 90 days because it was not kept by everyone in the exchange.');
      const savedBy = [...new Set([...m.saved_by, userId])];
      if (!m.saved_by.includes(userId)) {
        await ctx.db.transaction(async (tx) => {
          await tx.query('UPDATE media_items SET saved_by = $2 WHERE id = $1', [req.params.id, savedBy]);
          await appendToStream(tx, m.exchange_id, {
            id: newId('event', now.getTime()),
            type: 'media.saved',
            occurredAt: now.toISOString(),
            actor: { kind: 'user', id: userId },
            subject: m.exchange_id,
            payload: { mediaId: req.params.id },
          });
        });
      }
      const kept = m.participants.every((p) => savedBy.includes(p));
      const waitingFor = m.participants.length - m.participants.filter((p) => savedBy.includes(p)).length;
      return reply.send({
        ok: true,
        kept,
        message: kept ? 'Kept. Everyone in this exchange chose to keep it.' : `Saved for you. It is kept after 90 days only if ${waitingFor === 1 ? 'the other person keeps it too' : 'everyone keeps it too'}.`,
      });
    });
  };
}
