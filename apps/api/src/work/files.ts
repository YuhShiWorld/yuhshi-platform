/**
 * Files inside a piece of work: with the brief, or as a delivery. They go in pieces like every large file, are told
 * apart by their bytes (never their name), and pictures pass YuhShi's own scan. Only the two people in the work, and a
 * reviewer settling its problem, can ever get them.
 */
import { appendFile, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newId } from '@yuhshi/contracts';
import type { ImageScanner } from '@yuhshi/providers';
import { market } from '@yuhshi/registers/market';
import { workFileTypes } from '@yuhshi/registers/work';
import { decode } from '@yuhshi/scan';
import { putPath } from '../large-files';
import { mimeOf, readItemFile, safeName } from '../market/item-files';
import { decidePhoto } from '../modules/photos';
import { inspect } from '../pictures';
import type { AppContext } from '../server';

const F = market.files;
const SET = /^[a-z0-9-]{8,64}$/;
export type WorkFile = { id: string; job_id: string; owner_id: string; delivery_id: string | null; with_brief: boolean; name: string; ext: string; bytes: string | number; storage_key: string; created_at: string | Date };

/** Keeps one piece; a piece sent twice is kept once. Null when it is kept, else why not. */
export async function keepPiece(ctx: AppContext, userId: string, q: { set?: string; n?: string }, body: unknown): Promise<string | null> {
  const set = String(q.set ?? '');
  const n = Number(q.n);
  if (!SET.test(set) || !Number.isInteger(n) || n < 0 || !Buffer.isBuffer(body) || !body.length || body.length > F.pieceBytes) return 'Send the file again from the app.';
  const sent = Number((await ctx.db.query<{ total: string | number }>('SELECT coalesce(sum(bytes), 0) AS total FROM market_pieces WHERE owner_id = $1 AND set_id = $2 AND n <> $3', [userId, set, n]))[0]!.total);
  if (n >= Math.ceil(F.maxBytes / F.pieceBytes) || sent + body.length > F.maxBytes) return `This file is too large. A file can be up to ${F.maxBytes / 1_048_576} MB.`;
  const key = `market-pieces/${userId}/${set}/${n}`;
  await ctx.files.put(key, new Uint8Array(body), 'application/octet-stream');
  await ctx.db.query('INSERT INTO market_pieces (owner_id, set_id, n, storage_key, bytes, created_at) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (owner_id, set_id, n) DO UPDATE SET bytes = EXCLUDED.bytes, created_at = EXCLUDED.created_at', [userId, set, n, key, body.length, ctx.now().toISOString()]);
  return null;
}

export type Joined = { ok: true; id: string } | { ok: false; message: string; have?: number[] };
/** Puts the pieces together, says what the file is and keeps it with the work. */
export async function joinFile(ctx: AppContext, scanner: ImageScanner, o: { jobId: string; userId: string; set: unknown; count: unknown; name: unknown; withBrief: boolean }): Promise<Joined> {
  const set = String(o.set ?? '');
  const rows = await ctx.db.query<{ n: number; storage_key: string }>('SELECT n, storage_key FROM market_pieces WHERE owner_id = $1 AND set_id = $2 ORDER BY n', [o.userId, set]);
  if (!rows.length || rows.length !== Number(o.count) || rows.some((r, i) => r.n !== i)) return { ok: false, message: 'Some parts of the file did not arrive. Sending them again.', have: rows.map((r) => r.n) };
  const dir = await mkdtemp(join(tmpdir(), 'yuhshi-work-'));
  const clear = async () => {
    for (const r of rows) await ctx.files.remove(r.storage_key);
    await ctx.db.query('DELETE FROM market_pieces WHERE owner_id = $1 AND set_id = $2', [o.userId, set]);
  };
  try {
    const path = join(dir, 'in');
    await writeFile(path, new Uint8Array(0), { mode: 0o600 });
    for (const r of rows) {
      const part = await ctx.files.get(r.storage_key);
      if (!part) return { ok: false, message: 'Some parts of the file did not arrive. Send it again.', have: [] };
      await appendFile(path, part.bytes);
    }
    const name = typeof o.name === 'string' ? o.name : 'file';
    const kind = await readItemFile(path, name);
    if (!kind.ok || !workFileTypes.includes(kind.ext)) {
      await clear();
      return { ok: false, message: kind.ok || kind.reason === 'unknown' ? `This kind of file can’t be sent here. Use ${workFileTypes.join(', ')}.` : { program: 'Programs can’t be sent here, also inside a zip. Send code as text files in a zip.', locked: 'This zip is locked with a password. Send it unlocked.', broken: 'This file couldn’t be read. Try saving it again.' }[kind.reason] };
    }
    const now = ctx.now();
    const id = newId('file', now.getTime());
    const key = `work/${o.jobId}/${id}`;
    if (['png', 'jpg', 'jpeg', 'webp'].includes(kind.ext) && (await stat(path)).size <= 40 * 1_048_576) {
      const original = new Uint8Array(await readFile(path));
      const seen = inspect(original);
      let status = 'refused';
      try {
        if (seen.ok) {
          const d = decidePhoto(await scanner.scan({ original, pixels: await decode(original, seen.type) }));
          status = d.status;
          if (d.status === 'escalated') {
            // The urgent queue and the pause on the account read the photo table; the evidence is kept as the law requires.
            const evidence = `evidence/${o.userId}/${id}`;
            await ctx.files.put(evidence, original, 'application/octet-stream');
            await ctx.db.query("INSERT INTO profile_photos (id, user_id, kind, status, file_key, bytes, rule, created_at, checked_at) VALUES ($1, $2, 'listing-preview', 'escalated', $3, $4, $5, $6, $6)", [newId('photo'), o.userId, evidence, original.length, d.rule, now.toISOString()]);
          }
        }
      } catch {
        return { ok: false, message: 'This picture couldn’t be checked just now. Try again in a minute.', have: rows.map((r) => r.n) };
      }
      if (status === 'refused' || status === 'escalated') {
        await clear();
        return { ok: false, message: 'This picture can’t be sent on YuhShi.' };
      }
    }
    await putPath(ctx.files, key, path, mimeOf(kind.ext));
    await clear();
    await ctx.db.query('INSERT INTO work_files (id, job_id, owner_id, with_brief, name, ext, bytes, storage_key, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)', [id, o.jobId, o.userId, o.withBrief, safeName(name, kind.ext), kind.ext, (await stat(path)).size, key, now.toISOString()]);
    return { ok: true, id };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
