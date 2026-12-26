/**
 * One cause, one line (NOTICE 96; registers/notice.v1.json cause): while a part of YuhShi isn't working, whoever it
 * touches hears of it once, never once for each thing. What is known comes only from the status page: YuhShi's own look
 * each minute, or a note a person wrote. What is held back stands under that line; when it works again the same line
 * says so and what waited is in the list again.
 */
import { newId } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { CAUSE_PARTS, causeOf, notice as N, type CausePart } from '@yuhshi/registers/notice';
import { wants } from '@yuhshi/registers/notifications';
import type { AppContext } from './server';

const KIND = 'service-trouble';
const C = N.cause;

/** The parts that aren't working now. */
export async function notWorking(db: Pick<Db, 'query'>): Promise<Set<CausePart>> {
  const rows = await db.query<{ part: string }>("SELECT part FROM status_now WHERE state = 'trouble' UNION SELECT unnest(parts) FROM status_notes WHERE ended_at IS NULL AND state = 'trouble'");
  return new Set(CAUSE_PARTS.filter((p) => rows.some((r) => r.part === p)));
}

/** The one line about this part for this person: there already, changed back, or new. Null: they switched it off. */
async function lineFor(db: Pick<Db, 'query'>, userId: string, part: CausePart, now: Date): Promise<string | null> {
  const u = (await db.query<{ notify: Record<string, boolean> | null }>('SELECT notify FROM users WHERE id = $1', [userId]))[0];
  if (!u || !wants(u.notify, KIND)) return null;
  const last = async () => (await db.query<{ id: string; back: string | null }>("SELECT id, link->>'back' AS back FROM notifications WHERE user_id = $1 AND kind = $2 AND link->>'part' = $3 ORDER BY at DESC LIMIT 1", [userId, KIND, part]))[0];
  const was = await last();
  if (was && !was.back) return was.id;
  const link = JSON.stringify({ part });
  if (was && now.getTime() - Date.parse(was.back!) < C.sameWithinMinutes * 60_000) {
    // Down again soon after: the same line, without another alert.
    await db.query("UPDATE notifications SET link = $2, read_at = NULL, push = 'none' WHERE id = $1", [was.id, link]);
    return was.id;
  }
  const id = newId('event', now.getTime());
  const made = await db.query("INSERT INTO notifications (id, user_id, kind, subject, link, at, push) VALUES ($1, $2, $3, $4, $5, $6, 'wait') ON CONFLICT DO NOTHING RETURNING id", [id, userId, KIND, `${KIND}:${id}`, link, now.toISOString()]);
  // Another thing failed in the same moment and made it first.
  return made.length ? id : ((await last())?.id ?? null);
}

/** The line a notice of this kind goes under now; null: it comes by itself, as always. */
export async function underFor(db: Db, userId: string, kind: string, now: Date): Promise<string | null> {
  const part = causeOf(kind);
  if (!part || !(await notWorking(db)).has(part)) return null;
  return lineFor(db, userId, part, now);
}
/** Something of theirs couldn't be done because this part isn't working, and no notice says so. */
export async function touched(db: Db, userId: string, part: CausePart, now: Date): Promise<void> {
  if ((await notWorking(db)).has(part)) await lineFor(db, userId, part, now);
}

/** Twice a minute: what works again is said on the same line, once, to whoever had heard. */
export async function tellWorksAgain(ctx: AppContext): Promise<{ told: number }> {
  const { db } = ctx;
  // Only the parts that work: many lines about one that is still down never hold up the others.
  const bad = [...(await notWorking(db))];
  const open = await db.query<{ id: string; part: string }>("SELECT id, link->>'part' AS part FROM notifications WHERE kind = $1 AND link->>'back' IS NULL AND NOT (link->>'part' = ANY($2::text[])) ORDER BY at LIMIT 1000", [KIND, bad]);
  let told = 0;
  for (const n of open) {
    const at = ctx.now().toISOString();
    await db.transaction(async (tx) => {
      const waited = (await tx.query("SELECT 1 FROM notifications WHERE under = $1 AND read_at IS NULL LIMIT 1", [n.id])).length > 0;
      const link = { part: n.part, back: at, ...(waited && C.needs.includes(n.part) ? { needs: true } : {}) };
      // Heard: their device rang, or they opened it. Anyone else finds it in the list without an alert.
      const done = await tx.query<{ push: string }>("UPDATE notifications SET link = $2, at = $3, read_at = NULL, push = CASE WHEN alerted_at IS NOT NULL OR read_at IS NOT NULL THEN 'wait' ELSE 'none' END WHERE id = $1 AND link->>'back' IS NULL RETURNING push", [n.id, JSON.stringify(link), at]);
      if (done[0]?.push === 'wait') told += 1;
      await tx.query('UPDATE notifications SET under = NULL WHERE under = $1', [n.id]);
    });
  }
  return { told };
}
