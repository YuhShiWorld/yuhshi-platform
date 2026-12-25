/**
 * Every minute: files not checked yet are sent to the scanning service, and it is asked about the ones it has. Newest
 * first, so a file just added never waits behind older ones; once a service is connected, everything already on YuhShi
 * is checked too. A service that is down is tried again, further and further apart; after a day the file says it
 * couldn't be checked, and is still tried now and then. A clean file is checked again each month where that costs
 * nothing, for viruses nobody knew before. A harmful file comes off sale, off YuhStore or out of the work
 * at once.
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { market } from '@yuhshi/registers/market';
import { saveTo, sizeOf } from '../large-files';
import { notify } from '../modules/notifications';
import { switchAppOff } from '../modules/store';
import { moved } from '../modules/work';
import type { AppContext } from '../server';
import { fileScanner, type CheckRow } from './file-check';
import type { FileScanner, ScanAnswer } from './file-scan';

const V = market.files.virusCheck;
const MINUTE = 60_000;
/** Every stored file people can be given, with when it came. */
const FILES = `(
  SELECT storage_key, ext, created_at FROM market_files
  UNION SELECT storage_key, ext, created_at FROM work_files
  UNION SELECT code_key, 'html', updated_at FROM store_apps WHERE code_key IS NOT NULL
  UNION SELECT live->>'code_key', 'html', updated_at FROM store_apps WHERE live->>'code_key' IS NOT NULL AND live->>'code_key' IS DISTINCT FROM code_key
) f`;

export async function sweepFileChecks(ctx: AppContext): Promise<{ sent: number; answered: number }> {
  const now = ctx.now();
  await ctx.db.query(`DELETE FROM shop_file_checks c WHERE NOT EXISTS (SELECT 1 FROM ${FILES} WHERE f.storage_key = c.storage_key)`);
  const scanner = await fileScanner(ctx);
  if (!scanner) return { sent: 0, answered: 0 };
  const later = (m: number) => new Date(now.getTime() + m * MINUTE).toISOString();
  let answered = 0;
  // The files it has already.
  for (const c of await ctx.db.query<CheckRow>("SELECT * FROM shop_file_checks WHERE ref IS NOT NULL AND next_at <= $1 ORDER BY next_at LIMIT $2", [now.toISOString(), V.asksPerMinute])) {
    try {
      const a = await scanner.answer(c.ref!);
      if (a === 'waiting') {
        // Asked again in a minute; one it never finishes is sent again after an hour.
        if (now.getTime() - new Date(c.created_at).getTime() > (c.tries + 1) * V.lostAfterMinutes * MINUTE) await failed(ctx, c, later);
        continue;
      }
      await settle(ctx, scanner, c.storage_key, a);
      answered += 1;
    } catch {
      await failed(ctx, c, later);
    }
  }
  // New files, and ones whose turn has come again.
  const due = await ctx.db.query<{ storage_key: string; ext: string }>(
    `SELECT f.storage_key, f.ext FROM ${FILES} LEFT JOIN shop_file_checks c ON c.storage_key = f.storage_key
     WHERE c.storage_key IS NULL OR (c.ref IS NULL AND c.state <> 'harmful' AND c.next_at <= $1) ORDER BY coalesce(c.state = 'clean', false), f.created_at DESC, f.storage_key LIMIT $2`,
    [now.toISOString(), V.sentPerMinute],
  );
  let sent = 0;
  for (const f of due) {
    // Taken by this server alone: another one sees its next turn is later.
    const c = (await ctx.db.query<CheckRow>(
      `INSERT INTO shop_file_checks (storage_key, state, tries, next_at, created_at) VALUES ($1, 'waiting', 0, $2, $3)
       ON CONFLICT (storage_key) DO UPDATE SET next_at = $2 WHERE shop_file_checks.next_at <= $3 RETURNING *`,
      [f.storage_key, later(V.sendingMinutes), now.toISOString()],
    ))[0];
    if (!c) continue;
    const dir = await mkdtemp(join(tmpdir(), 'yuhshi-check-'));
    try {
      const size = await sizeOf(ctx.files, f.storage_key);
      if (size !== null && size > (await scanner.maxBytes())) {
        await settle(ctx, scanner, f.storage_key, 'unsure');
        continue;
      }
      const path = join(dir, 'in');
      if (!(await saveTo(ctx.files, f.storage_key, path))) throw new Error('The file is gone');
      const r = await scanner.send(path, f.ext);
      sent += 1;
      if ('answer' in r) {
        await settle(ctx, scanner, f.storage_key, r.answer);
        answered += 1;
      } else await ctx.db.query('UPDATE shop_file_checks SET ref = $2, next_at = $3 WHERE storage_key = $1', [f.storage_key, r.ref, now.toISOString()]);
    } catch {
      await failed(ctx, c, later);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
  return { sent, answered };
}

/** Not checked this time: sent again later, further apart each time; after a day it says so. */
async function failed(ctx: AppContext, c: CheckRow, later: (minutes: number) => string): Promise<void> {
  const old = ctx.now().getTime() - new Date(c.created_at).getTime() > V.giveUpHours * 60 * MINUTE;
  await ctx.db.query("UPDATE shop_file_checks SET ref = NULL, tries = tries + 1, next_at = $2, state = CASE WHEN state = 'clean' THEN 'clean' ELSE $3 END WHERE storage_key = $1", [c.storage_key, later(Math.min(2 ** c.tries, V.lostAfterMinutes)), old ? 'unsure' : 'waiting']);
}

async function settle(ctx: AppContext, scanner: FileScanner, key: string, a: Exclude<ScanAnswer, 'waiting'>): Promise<void> {
  const again = scanner.againDays && a !== 'harmful' ? new Date(ctx.now().getTime() + scanner.againDays * 1440 * MINUTE).toISOString() : null;
  await ctx.db.query('UPDATE shop_file_checks SET state = $2, ref = NULL, tries = 0, next_at = $5, checked_by = $3, checked_at = $4 WHERE storage_key = $1', [key, a, scanner.id, ctx.now().toISOString(), again]);
  if (a === 'harmful') await stop(ctx, key);
}

/** A harmful file: whatever it belongs to stops at once, and the people it concerns are told. */
async function stop(ctx: AppContext, key: string): Promise<void> {
  const now = ctx.now();
  const at = now.toISOString();
  await ctx.db.transaction(async (tx) => {
    for (const l of await tx.query<{ id: string; owner_id: string; name: string; file_id: string; on_sale: boolean; state: string }>(
      "SELECT l.id, l.owner_id, l.state, f.name, f.id AS file_id, coalesce(l.live->'files' ? f.id OR l.live->>'clip' = f.id, false) AS on_sale FROM market_files f JOIN market_listings l ON l.id = f.listing_id WHERE f.storage_key = $1 AND l.state <> 'removed'", [key])) {
      if (!l.on_sale && l.state !== 'waiting') continue;
      await tx.query("UPDATE market_listings SET state = 'declined', decline_reason = $2, taken_down_at = CASE WHEN $4 THEN $3::timestamptz ELSE taken_down_at END, updated_at = $3 WHERE id = $1", [l.id, `The virus check found something harmful in “${l.name}”. Take it out, add a clean file and send the item again.`, at, l.on_sale]);
      await notify(tx, { userId: l.owner_id, kind: 'market-answered', subject: l.id, now });
      // Whoever has it is told at once: deleting it unopened is all that helps now.
      if (l.on_sale) for (const { user_id } of await tx.query<{ user_id: string }>('SELECT DISTINCT user_id FROM market_owned WHERE listing_id = $1', [l.id])) await notify(tx, { userId: user_id, kind: 'market-harmful', subject: l.id, now });
    }
    for (const a of await tx.query<{ id: string; owner_id: string; state: string; on_now: boolean; off_at: unknown }>("SELECT id, owner_id, state, off_at, coalesce(live->>'code_key' = $1, false) AS on_now FROM store_apps WHERE (code_key = $1 OR live->>'code_key' = $1) AND state <> 'removed'", [key])) {
      const reason = 'The virus check found something harmful in this app’s file.';
      if (a.on_now && !a.off_at) await switchAppOff(tx, now, a, reason);
      else if (a.state === 'waiting') {
        await tx.query("UPDATE store_apps SET state = 'declined', decline_reason = $2, updated_at = $3 WHERE id = $1", [a.id, `${reason} Add a clean file and send it again.`, at]);
        await notify(tx, { userId: a.owner_id, kind: 'app-answered', subject: a.id, now });
      }
    }
    // Only what the other person could already get is told to both; a file still beside the work just says so.
    for (const f of await tx.query<{ job_id: string; name: string; buyer_id: string; seller_id: string }>('SELECT f.job_id, f.name, j.buyer_id, j.seller_id FROM work_files f JOIN work_jobs j ON j.id = f.job_id WHERE f.storage_key = $1 AND (f.delivery_id IS NOT NULL OR f.with_brief)', [key])) await moved(tx, now, { id: f.job_id, buyer_id: f.buyer_id, seller_id: f.seller_id }, null, { event: 'file-stopped', words: f.name });
  });
}
