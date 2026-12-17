import type { Db } from '@yuhshi/db';
import { video } from '@yuhshi/registers/video';
import type { AppContext } from '../server';
import { removePhoto } from './photos';
import { gifAttachable, gifView } from './gifs';

/**
 * What a comment can carry (owner's picks, 2026-12-11; registers/video.v1.json comments.attachments): one photo
 * (gallery or camera), voice note, sound file (registers/media.v1.json audioFile) or short video, or one YuhShi sticker. Media is uploaded first, checked exactly like
 * YuhShi turn media, then named when the comment is sent. It is kept as long as the comment and deleted with it or
 * with the video; files sent but never used are cleared after a day. Nothing about what media shows is logged.
 */
const A = video.comments.attachments;
export const STICKERS: readonly string[] = A.stickers;
export type MediaKind = 'photo' | 'voice' | 'audio' | 'video';
export type AttachmentKind = MediaKind | 'sticker' | 'gif';
export type Attachment =
  | { kind: 'sticker'; id: string }
  | { kind: 'gif'; id: string; title: string; partner: string; preview: { url: string; width: number; height: number }; full: { url: string; width: number; height: number } }
  | { kind: MediaKind; id: string; status: 'checking' | 'shown' | 'refused'; mine: boolean; seconds?: number | null; aspect?: number | null; loudness?: unknown };

type Raw = { kind?: unknown; id?: unknown };

/**
 * The attachment named in `video.commented`, checked: a sticker from the set, or media of yours for this video that
 * is not yet in a comment and was not refused. Returns null when there is none, or the words to refuse with.
 */
export async function attachable(db: Db, userId: string, videoId: string, raw: unknown): Promise<{ kind: AttachmentKind; id: string } | null | { problem: string }> {
  if (raw === undefined || raw === null) return null;
  const { kind, id } = (typeof raw === 'object' ? raw : {}) as Raw;
  if (typeof id !== 'string' || !id) return { problem: 'Choose what to add again.' };
  if (kind === 'sticker') return STICKERS.includes(id) ? { kind, id } : { problem: 'Choose a sticker from the list.' };
  // A GIF from a free partner, only one YuhShi handed out (gifs.ts).
  if (kind === 'gif') return (await gifAttachable(db, id)) ? { kind, id } : { problem: 'Choose a GIF from the list.' };
  const gone = { problem: 'This photo, sound or video isn’t available any more. Add it again.' };
  if (kind === 'photo') {
    const ok = await db.query("SELECT 1 FROM profile_photos WHERE id = $1 AND user_id = $2 AND video_id = $3 AND comment_id IS NULL AND kind = 'comment' AND status IN ('checking', 'held', 'shown')", [id, userId, videoId]);
    return ok.length ? { kind, id } : gone;
  }
  if (kind === 'voice' || kind === 'audio' || kind === 'video') {
    const ok = await db.query("SELECT 1 FROM media_items WHERE id = $1 AND owner_id = $2 AND video_id = $3 AND comment_id IS NULL AND kind = $4 AND status IN ('checking', 'held', 'shown') AND deleted_at IS NULL", [id, userId, videoId, kind]);
    return ok.length ? { kind, id } : gone;
  }
  return { problem: 'YuhComments can carry a photo, a voice note, a sound file, a short video, a sticker or a GIF.' };
}

/** Ties checked media to its comment, so it is kept with it and deleted with it. */
export async function attach(db: Db, a: { kind: AttachmentKind; id: string }, commentId: string): Promise<void> {
  if (a.kind === 'photo') await db.query('UPDATE profile_photos SET comment_id = $2 WHERE id = $1', [a.id, commentId]);
  else if (a.kind !== 'sticker' && a.kind !== 'gif') await db.query('UPDATE media_items SET comment_id = $2 WHERE id = $1', [a.id, commentId]);
}

type Which = { videoId: string } | { commentId: string } | { unsentBefore: string };

/**
 * Deletes comment media, rows and files: a comment's, a video's, or uploads never sent. Media escalated for child
 * safety is kept, out of view, only as the law requires (the same as everywhere else).
 */
export async function dropCommentMedia(ctx: AppContext, which: Which, db: Db = ctx.db): Promise<number> {
  const [where, arg] =
    'videoId' in which ? ['video_id = $1', which.videoId]
    : 'commentId' in which ? ['comment_id = $1', which.commentId]
    : ['video_id IS NOT NULL AND comment_id IS NULL AND created_at < $1', which.unsentBefore];
  const photos = await db.query<{ id: string; user_id: string; file_key: string | null; sizes: string | null }>(
    `SELECT id, user_id, file_key, sizes FROM profile_photos WHERE ${where} AND status <> 'escalated' LIMIT 500`, [arg],
  );
  for (const p of photos) await removePhoto(ctx, p, db);
  const media = await db.query<{ id: string; storage_key: string }>(
    `SELECT id, storage_key FROM media_items WHERE ${where.replace('created_at', 'stored_at')} AND status <> 'escalated' LIMIT 500`, [arg],
  );
  for (const m of media) {
    await ctx.files.remove(m.storage_key);
    await db.query('DELETE FROM media_items WHERE id = $1', [m.id]);
  }
  return photos.length + media.length;
}

/** Uploads made for a comment that was never sent: cleared after a day. */
export async function sweepUnsentCommentMedia(ctx: AppContext): Promise<number> {
  return dropCommentMedia(ctx, { unsentBefore: new Date(ctx.now().getTime() - A.unsentClearedHours * 3_600_000).toISOString() });
}

/**
 * Each comment's attachment for one viewer: a sticker as it is; media as shown, checking or refused. Others only ever
 * learn that media is being checked or couldn't be shown, never why; the writer is told the same words.
 */
export async function attachmentsFor(db: Db, viewerId: string, rows: { id: string; attachment_kind: string | null; attachment_id: string | null }[]): Promise<Map<string, Attachment>> {
  const out = new Map<string, Attachment>();
  const photoIds = rows.filter((r) => r.attachment_kind === 'photo' && r.attachment_id).map((r) => r.attachment_id!);
  const mediaIds = rows.filter((r) => (r.attachment_kind === 'voice' || r.attachment_kind === 'audio' || r.attachment_kind === 'video') && r.attachment_id).map((r) => r.attachment_id!);
  const photos = photoIds.length ? await db.query<{ id: string; user_id: string; status: string }>('SELECT id, user_id, status FROM profile_photos WHERE id = ANY($1)', [photoIds]) : [];
  const media = mediaIds.length
    ? await db.query<{ id: string; owner_id: string; status: string; seconds: number | null; width: number | null; height: number | null; loudness: unknown; deleted_at: string | null }>(
        'SELECT id, owner_id, status, seconds, width, height, loudness, deleted_at FROM media_items WHERE id = ANY($1)', [mediaIds],
      )
    : [];
  const state = (s: string, gone = false): 'checking' | 'shown' | 'refused' => (gone || s === 'refused' ? 'refused' : s === 'shown' ? 'shown' : 'checking');
  for (const r of rows) {
    if (!r.attachment_kind || !r.attachment_id) continue;
    if (r.attachment_kind === 'sticker') {
      if (STICKERS.includes(r.attachment_id)) out.set(r.id, { kind: 'sticker', id: r.attachment_id });
      continue;
    }
    if (r.attachment_kind === 'gif') {
      const g = await gifView(db, r.attachment_id);
      if (g) out.set(r.id, { kind: 'gif', id: g.key, title: g.title, preview: g.preview, full: g.full, partner: g.partner });
      continue;
    }
    if (r.attachment_kind === 'photo') {
      const p = photos.find((x) => x.id === r.attachment_id);
      out.set(r.id, { kind: 'photo', id: r.attachment_id, status: state(p?.status ?? 'refused', !p), mine: p?.user_id === viewerId });
      continue;
    }
    const m = media.find((x) => x.id === r.attachment_id);
    out.set(r.id, {
      kind: r.attachment_kind as MediaKind,
      id: r.attachment_id,
      status: state(m?.status ?? 'refused', !m || !!m.deleted_at),
      mine: m?.owner_id === viewerId,
      ...(m?.seconds != null ? { seconds: Math.round(m.seconds) } : {}),
      ...(m?.width && m?.height ? { aspect: m.width / m.height } : {}),
      ...(m?.loudness ? { loudness: m.loudness } : {}),
    });
  }
  return out;
}
