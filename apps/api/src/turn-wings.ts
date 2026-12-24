/** Wings: one quick reaction to each of the other person's turns in a YuhShi (registers/turn-wings.v1.json; Master Blueprint L23). */
import type { Db } from '@yuhshi/db';
import { turnWings, wingPhrase, type Wing, type WingKind } from '@yuhshi/registers/turn-wings';
import type { AppContext } from './server';

/**
 * Gives, changes or takes back (`kind` null) this person's wing on the other person's turn. exchanges.ts has already
 * checked that they are in this YuhShi and that no block stands between them. Nobody is notified and nothing is counted.
 */
export async function giveWing(tx: Db, o: { exchangeId: string; status: string; userId: string; otherId: string | null; payload: Record<string, unknown>; now: Date }): Promise<{ refused: string } | { ok: true }> {
  const { payload: p } = o;
  const step = String(p.step ?? '');
  if (p.kind === null) {
    await tx.query('DELETE FROM turn_wings WHERE exchange_id = $1 AND user_id = $2 AND step = $3', [o.exchangeId, o.userId, step]);
    return { ok: true };
  }
  const form = p.form ?? 0;
  if (!wingPhrase({ kind: p.kind, lang: p.lang, form })) return { refused: 'Choose one from the list.' };
  if (!o.otherId || !turnWings.where.includes(o.status)) return { refused: "This YuhShi isn't going any more." };
  const turn = await tx.query('SELECT 1 FROM exchange_turns WHERE exchange_id = $1 AND user_id = $2 AND step = $3 AND removed_at IS NULL', [o.exchangeId, o.otherId, step]);
  if (!turn.length) return { refused: "This turn isn't here any more." };
  await tx.query(
    'INSERT INTO turn_wings (exchange_id, user_id, step, kind, lang, form, at) VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (exchange_id, user_id, step) DO UPDATE SET kind = $4, lang = $5, form = $6, at = $7',
    [o.exchangeId, o.userId, step, p.kind, p.lang, form, o.now.toISOString()],
  );
  return { ok: true };
}

/** The wing on each turn, as both people see it: by the turn's writer and step. */
export async function wingsOf(db: Db, x: { id: string; asker_id: string; partner_id: string | null }): Promise<(writerId: string, step: string) => Wing | null> {
  const rows = await db.query<{ user_id: string; step: string; kind: WingKind; lang: string; form: number }>('SELECT user_id, step, kind, lang, form FROM turn_wings WHERE exchange_id = $1', [x.id]);
  return (writerId, step) => {
    const giver = writerId === x.asker_id ? x.partner_id : x.asker_id;
    const r = rows.find((w) => w.user_id === giver && w.step === step);
    return r ? { kind: r.kind, lang: r.lang, form: r.form } : null;
  };
}

/** Every hour: a wing goes with the turn it answers, when that is removed or its words are deleted after 90 days. */
export async function sweepTurnWings(ctx: AppContext): Promise<{ removed: number }> {
  const gone = await ctx.db.query(
    `DELETE FROM turn_wings w USING exchange_turns t, exchanges x
      WHERE x.id = w.exchange_id AND t.exchange_id = w.exchange_id AND t.step = w.step AND t.user_id <> w.user_id
        AND (t.removed_at IS NOT NULL OR (t.delete_after <= $1 AND NOT (x.kept_by @> ARRAY[x.asker_id, x.partner_id]))) RETURNING w.step`,
    [ctx.now().toISOString()],
  );
  return { removed: gone.length };
}
