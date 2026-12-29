import { TestImageScanner, type ImageLabel, type ImageScanner } from '@yuhshi/providers';
import { imageScan } from '@yuhshi/registers/scan';
import { type AppContext } from '../server';
import { sampleFrames, sampleFramesFile, type Frame, type VideoType } from '../video';
import { decidePhoto, inMessage } from './photos';

/**
 * The video check (L27; Create and Save Framework "Video check"). A video turn is stored as a clean copy and
 * stays Checking until frames sampled from it (one a second and every scene change) have each passed YuhShi's
 * own image scan, with the same labels and decisions as photos: any frame refused refuses the video, any frame
 * held holds it, a child-safety match is escalated and kept only as evidence. The other person never sees a
 * video before it is shown. When the scan service is busy or down the video simply stays Checking and is
 * checked again on the next run. Nothing about what a video shows enters the event log.
 */
type Row = { id: string; owner_id: string; video_id: string | null; storage_key: string; content_type: VideoType; width: number; height: number };

let running = false;

export async function checkVideos(ctx: AppContext): Promise<{ checked: number; waiting: number }> {
  const waiting = async () => (await ctx.db.query<{ n: number }>("SELECT count(*)::int AS n FROM media_items WHERE kind = 'video' AND status = 'checking' AND deleted_at IS NULL"))[0]?.n ?? 0;
  if (running) return { checked: 0, waiting: await waiting() };
  running = true;
  try {
    const scanner: ImageScanner = ctx.providers.imageScan ?? new TestImageScanner();
    const rows = await ctx.db.query<Row>(
      "SELECT id, owner_id, video_id, storage_key, content_type, width, height FROM media_items WHERE kind = 'video' AND status = 'checking' AND deleted_at IS NULL ORDER BY stored_at LIMIT 5",
    );
    let checked = 0;
    for (const row of rows) if (await checkOne(ctx, scanner, row)) checked += 1;
    return { checked, waiting: await waiting() };
  } finally {
    running = false;
  }
}

async function checkOne(ctx: AppContext, scanner: ImageScanner, row: Row): Promise<boolean> {
  const later = async () => {
    await ctx.db.query('UPDATE media_items SET scan_attempts = scan_attempts + 1 WHERE id = $1', [row.id]);
    return false;
  };
  const file = await ctx.files.get(row.storage_key);
  if (!file) return later();
  const labels = await scanVideo(scanner, file.bytes, row.content_type, row);
  if (!labels) return later();
  const now = ctx.now().toISOString();
  const by = JSON.stringify({ scanner: scanner.name, versions: scanner.versions, at: now });
  let d = decidePhoto(labels);
  // One in a private message is never looked at by staff: it isn't sent, and its sender is told.
  if (d.status === 'held' && (await inMessage(ctx.db, row.video_id))) d = { status: 'refused', reason: labels[0] ?? 'uncertain', rule: d.rule };
  if (d.status === 'escalated') {
    // Kept out of view, as received, under a restricted key only as the law requires; the urgent queue acts at once.
    const evidence = `evidence/${row.owner_id}/${row.id}`;
    await ctx.files.put(evidence, file.bytes, 'application/octet-stream');
    await ctx.files.remove(row.storage_key);
    await ctx.db.query("UPDATE media_items SET status = 'escalated', storage_key = $2, rule = $3, scanned_by = $4, checked_at = $5 WHERE id = $1", [row.id, evidence, d.rule, by, now]);
  } else if (d.status === 'refused') {
    await ctx.files.remove(row.storage_key);
    await ctx.db.query("UPDATE media_items SET status = 'refused', deleted_at = $5, reason = $2, rule = $3, scanned_by = $4, checked_at = $5 WHERE id = $1", [row.id, d.reason, d.rule, by, now]);
  } else {
    await ctx.db.query('UPDATE media_items SET status = $2, rule = $3, scanned_by = $4, checked_at = $5, found = $6 WHERE id = $1', [row.id, d.status, d.status === 'held' ? d.rule : null, by, now, d.status === 'held' ? labels : null]);
  }
  return true;
}

/**
 * Every sampled frame of a video through YuhShi's own image scan, stopping at the first refusal or child-safety
 * match. Returns the labels found, or null when it must be tried again later (scan down, file unreadable).
 */
export async function scanVideo(scanner: ImageScanner, bytes: Uint8Array, type: VideoType, size: { width: number; height: number }): Promise<ImageLabel[] | null> {
  return scanFrames(scanner, () => sampleFrames(bytes, type, size));
}

/** The same scan for a video on disk (posted videos, which may be long YuhSagas). */
export async function scanVideoFile(scanner: ImageScanner, path: string, type: VideoType, size: { width: number; height: number }, timeout?: number, skin?: (share: number) => void): Promise<ImageLabel[] | null> {
  return scanFrames(scanner, () => sampleFramesFile(path, type, size, timeout), skin);
}

async function scanFrames(scanner: ImageScanner, sample: () => Promise<Frame[]>, skin?: (share: number) => void): Promise<ImageLabel[] | null> {
  let labels: ImageLabel[] = [];
  try {
    const frames = await sample();
    if (!frames.length) return null;
    for (const f of frames) {
      const found = await Promise.race([
        scanner.scan({ original: f.data, pixels: f, frame: true, ...(skin ? { skin } : {}) }),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('scan timed out')), imageScan.timeoutMs).unref?.()),
      ]);
      labels = [...new Set([...labels, ...found])];
      const so = decidePhoto(labels).status;
      if (so === 'refused' || so === 'escalated') break;
    }
  } catch {
    return null;
  }
  return labels;
}
