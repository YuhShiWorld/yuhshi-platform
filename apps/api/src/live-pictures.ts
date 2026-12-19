import type { FastifyReply } from 'fastify';
import type { ImageScanner } from '@yuhshi/providers';
import { photos } from '@yuhshi/registers';
import { removePhoto, sizeKey, uploadPicture, widths } from './modules/photos';
import { sizeFor } from '@yuhshi/scan';
import type { AppContext } from './server';

/**
 * Live pictures and event covers (owner, 2026-12-19: YuhHome filled like the agreed design). While a YuhPub or a
 * YuhEvent is live, the host's app sends a still of its own camera every `photos.kinds.live.everySeconds`; each is
 * rebuilt and scanned like every picture (photo kind `live`), and YuhLive cards show the newest one that was shown.
 * Older stills are removed as soon as a newer one is shown, and every one when the live ends, except a still held
 * for a person or kept as evidence, which the safety rules keep.
 */
export const LIVE_EVERY_SECONDS = (photos.kinds as unknown as { live: { everySeconds: number } }).live.everySeconds;

type Row = { id: string; user_id: string; status: string; file_key: string | null; sizes: string | null; created_at: string | Date };

type PictureKind = 'live' | 'event';

/** Takes a still from the host (or an event's cover); then keeps only the newest shown one (and any still waiting). */
export async function sendLivePicture(ctx: AppContext, scanner: ImageScanner, reply: FastifyReply, hostId: string, liveId: string, data: unknown, kind: PictureKind = 'live') {
  const sent = await uploadPicture(ctx, scanner, reply, hostId, kind, data, null, null, liveId);
  await pruneLive(ctx, liveId, false, kind);
  return sent;
}

/** The newest shown still of a live (or cover of an event), or null; its host also sees one still being checked. */
export async function livePicture(ctx: AppContext, liveId: string, kind: PictureKind = 'live', viewerIsHost = false): Promise<Row | null> {
  return (await ctx.db.query<Row>(`SELECT id, user_id, status, file_key, sizes, created_at FROM profile_photos WHERE live_id = $1 AND kind = $2 AND (status = 'shown' OR ($3 AND status = 'checking')) ORDER BY created_at DESC LIMIT 1`, [liveId, kind, viewerIsHost]))[0] ?? null;
}

/** Removes stills that are no longer needed: all older than the newest shown one, or every one once the live ends. */
export async function pruneLive(ctx: AppContext, liveId: string, ended: boolean, kind: PictureKind = 'live') {
  const rows = await ctx.db.query<Row>('SELECT id, user_id, status, file_key, sizes, created_at FROM profile_photos WHERE live_id = $1 AND kind = $2 ORDER BY created_at DESC', [liveId, kind]);
  const newest = rows.find((r) => r.status === 'shown');
  for (const r of rows) {
    // Held and escalated stills stay for the safety team and the law; refused ones go at once.
    if (r.status === 'held' || r.status === 'escalated') continue;
    if (ended || r.status === 'refused' || (newest && r !== newest && r.status === 'shown' && new Date(r.created_at) < new Date(newest.created_at))) await removePhoto(ctx, r);
  }
}

/** Sends a checked picture (a live still or an event cover) at the size asked for, never cached publicly. */
export async function sendPicture(ctx: AppContext, reply: FastifyReply, row: { file_key: string | null; sizes: string | null } | null, wanted?: number) {
  if (!row?.file_key) return null;
  const file = await ctx.files.get(sizeKey(row.file_key, sizeFor(widths(row), Number.isFinite(wanted) && wanted! > 0 ? wanted : undefined)));
  if (!file) return null;
  return reply
    .header('content-type', file.contentType)
    .header('cache-control', 'private, max-age=20')
    .header('x-content-type-options', 'nosniff')
    .header('x-robots-tag', 'noindex, noimageindex')
    .send(Buffer.from(file.bytes));
}

/**
 * Every few minutes: a live still older than ten minutes is never the one shown (the host sends one every 30
 * seconds while live), so it goes; this also clears the last still of a live that ended on its own.
 */
export async function sweepLiveStills(ctx: AppContext): Promise<number> {
  const old = new Date(ctx.now().getTime() - 10 * 60_000).toISOString();
  const rows = await ctx.db.query<Row>("SELECT id, user_id, status, file_key, sizes, created_at FROM profile_photos WHERE kind = 'live' AND status IN ('shown', 'refused') AND created_at < $1 LIMIT 200", [old]);
  for (const r of rows) await removePhoto(ctx, r);
  return rows.length;
}
