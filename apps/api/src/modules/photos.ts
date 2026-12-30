import type { FastifyInstance, FastifyReply } from 'fastify';
import { newId } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { TestImageScanner, type ImageLabel, type ImageScanner } from '@yuhshi/providers';
import { photos } from '@yuhshi/registers';
import { imageScan } from '@yuhshi/registers/scan';
import { requireUser } from '../auth';
import { areConnected, pausedForReview } from './exchanges';
import { fail, type AppContext } from '../server';
import { blockedEitherWay } from './safety';
import { inspect, sizeProblem } from '../pictures';
import { cleanRebuild, decode, sizeFor, type Pixels } from '@yuhshi/scan';

/**
 * Profile and cover photos (Master Blueprint L26, W4; YuhShi Image Upload Criteria Framework). The phone crops,
 * shrinks and removes location and device data; the server reads the type from the bytes, refuses hidden or
 * moving content and wrong sizes, rebuilds the picture from its pixels as clean WebP at each kept size (nothing
 * from the uploaded file survives), and has YuhShi's own scan service check it before anyone else sees it
 * (never an outside service). The upload itself is kept privately only until the scan decides. It deletes replaced and refused pictures, and
 * decides who may see each one. Photos never reach signed-out visitors,
 * search engines or YuhAPI, are never used to match, rank, recognise faces or check age, and never enter
 * the event log.
 */
export type Kind = keyof typeof photos.kinds;
type Visibility = (typeof photos.visibility.options)[number];
/** Members upload these two; Org logos, Org covers and listing pictures arrive with YuhOrg and listings (W8). */
type MemberKind = 'profile' | 'cover';
const KINDS: MemberKind[] = ['profile', 'cover'];
const LABELS = photos.checks.labels as Record<ImageLabel, { outcome: 'refuse' | 'review'; rule: string }>;

/** The decision for a checked picture: refused (first refusing label), held for a person, or shown. */
export function decidePhoto(labels: readonly ImageLabel[]): { status: 'shown' } | { status: 'held'; rule: string } | { status: 'refused'; reason: ImageLabel; rule: string } | { status: 'escalated'; rule: string } {
  // Anything sexual involving a child: removed from view at once, kept only as the law requires, urgent queue.
  if (labels.includes('child-sexual')) return { status: 'escalated', rule: LABELS['child-sexual'].rule };
  const refuse = labels.find((l) => LABELS[l]?.outcome === 'refuse');
  if (refuse) return { status: 'refused', reason: refuse, rule: LABELS[refuse].rule };
  const review = labels.find((l) => LABELS[l]?.outcome === 'review');
  if (review) return { status: 'held', rule: LABELS[review].rule };
  return { status: 'shown' };
}

/** Who may see a photo. The owner always; nobody across a block; otherwise the owner's choice. */
export function photoVisibleTo(f: { viewerId: string; ownerId: string; setting: Visibility; blocked: boolean; connected: boolean }): boolean {
  if (f.viewerId === f.ownerId) return true;
  if (f.blocked) return false;
  if (f.setting === 'everyone') return true;
  if (f.setting === 'connected') return f.connected;
  return false;
}


async function settingsOf(db: Db, userId: string): Promise<Record<MemberKind, Visibility>> {
  const r = (await db.query<{ profile: Visibility; cover: Visibility }>('SELECT profile, cover FROM photo_settings WHERE user_id = $1', [userId]))[0];
  return { profile: r?.profile ?? (photos.visibility.default as Visibility), cover: r?.cover ?? (photos.visibility.default as Visibility) };
}

export type PhotoRow = { id: string; user_id: string; kind: string; file_key: string | null; sizes: string | null };
export const widths = (r: { sizes: string | null }) => (r.sizes ? r.sizes.split(',').map(Number) : []);
export const sizeKey = (prefix: string, w: number) => `${prefix}${w}.webp`;
const pendingKey = (userId: string, id: string) => `pending/${userId}/${id}`;

/** Deletes a photo row and every file it has. Replaced and removed photos are never kept. */
export async function removePhoto(ctx: AppContext, row: { id: string; user_id?: string; file_key: string | null; sizes?: string | null }, db: Db = ctx.db) {
  if (row.file_key) {
    const stored = widths({ sizes: row.sizes ?? null });
    if (stored.length) for (const w of stored) await ctx.files.remove(sizeKey(row.file_key, w));
    else await ctx.files.remove(row.file_key);
  }
  if (row.user_id) await ctx.files.remove(pendingKey(row.user_id, row.id));
  await db.query('DELETE FROM profile_photos WHERE id = $1', [row.id]);
}

type Outcome = { status: 'shown' | 'held' | 'checking' } | { status: 'refused'; reason: ImageLabel; rule: string };

/** The first label behind a decision, for the words the person reads. */
const firstHeld = (labels: readonly ImageLabel[]) => labels.find((l) => LABELS[l]?.outcome === 'review') ?? 'uncertain';

/**
 * Whether a picture or video belongs to a private message. Staff read messages only after a report, so nobody looks at
 * one a check wasn't sure of: it isn't sent, and its sender is told at once.
 */
export const inMessage = async (db: Db, videoId: string | null) => Boolean(videoId) && (await db.query('SELECT 1 FROM chats WHERE id = $1', [videoId])).length > 0;

/** Every file of a picture that may not stay; its row says why. */
export async function removePictureFiles(ctx: AppContext, row: PhotoRow) {
  if (row.file_key) for (const w of widths(row)) await ctx.files.remove(sizeKey(row.file_key, w));
  await ctx.files.remove(pendingKey(row.user_id, row.id));
  await ctx.db.query('UPDATE profile_photos SET file_key = NULL, sizes = NULL WHERE id = $1', [row.id]);
}

/**
 * A new profile or cover photo replaces the one shown, and a new picture of an event, a live, a business or an ad the
 * older one of that same event or business: a person's second event never takes the picture of the first. Every other
 * picture belongs to its own turn, comment or post.
 */
export async function showPicture(ctx: AppContext, row: PhotoRow) {
  // An ad has several pictures at once, one of each shape and photo; YuhAds takes away the one that is replaced.
  const older = row.kind === 'ad' ? [] : (KINDS as string[]).includes(row.kind)
    ? await ctx.db.query<PhotoRow>("SELECT id, user_id, kind, file_key, sizes FROM profile_photos WHERE user_id = $1 AND kind = $2 AND status = 'shown' AND id <> $3", [row.user_id, row.kind, row.id])
    : await ctx.db.query<PhotoRow>("SELECT p.id, p.user_id, p.kind, p.file_key, p.sizes FROM profile_photos p JOIN profile_photos n ON n.id = $1 AND n.live_id = p.live_id WHERE p.kind = n.kind AND p.status = 'shown' AND p.id <> n.id", [row.id]);
  for (const old of older) await removePhoto(ctx, old);
  await ctx.db.query("UPDATE profile_photos SET status = 'shown' WHERE id = $1", [row.id]);
}

/**
 * Scans a stored photo and applies the decision. When the scan service does not answer in time the photo stays
 * Checking (never shown unchecked) and the retry job scans it again.
 */
async function scanAndDecide(ctx: AppContext, scanner: ImageScanner, row: PhotoRow, input: { original: Uint8Array; pixels: Pixels }): Promise<Outcome> {
  const now = ctx.now();
  let labels: ImageLabel[];
  try {
    labels = await Promise.race([
      scanner.scan(row.kind === 'profile' ? { ...input, about: { use: 'profile', place: 'profile_photos', id: row.id, ownerId: row.user_id } } : input),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('scan timed out')), imageScan.timeoutMs).unref?.()),
    ]);
  } catch {
    await ctx.db.query('UPDATE profile_photos SET scan_attempts = scan_attempts + 1 WHERE id = $1', [row.id]);
    return { status: 'checking' };
  }
  const by = JSON.stringify({ scanner: scanner.name, versions: scanner.versions, at: now.toISOString() });
  const prefix = row.file_key!;
  let d = decidePhoto(labels);
  const from = (await ctx.db.query<{ video_id: string | null }>('SELECT video_id FROM profile_photos WHERE id = $1', [row.id]))[0];
  if (d.status === 'held' && (await inMessage(ctx.db, from?.video_id ?? null))) d = { status: 'refused', reason: firstHeld(labels), rule: d.rule };
  const dropSizes = async () => {
    for (const w of widths(row)) await ctx.files.remove(sizeKey(prefix, w));
  };
  const pending = pendingKey(row.user_id, row.id);
  if (d.status === 'escalated') {
    // Kept out of view, as received, under a restricted key only as the law requires; the urgent queue acts at once.
    const evidence = `evidence/${row.user_id}/${row.id}`;
    await ctx.files.put(evidence, input.original, 'application/octet-stream');
    await dropSizes();
    await ctx.files.remove(pending);
    await ctx.db.query("UPDATE profile_photos SET status = 'escalated', file_key = $2, sizes = NULL, rule = $3, scanned_by = $4, checked_at = $5 WHERE id = $1", [row.id, evidence, d.rule, by, now.toISOString()]);
    return { status: 'held' };
  }
  await ctx.files.remove(pending);
  if (d.status === 'refused') {
    await dropSizes();
    await ctx.db.query("UPDATE profile_photos SET status = 'refused', file_key = NULL, sizes = NULL, reason = $2, rule = $3, scanned_by = $4, checked_at = $5 WHERE id = $1", [row.id, d.reason, d.rule, by, now.toISOString()]);
    return { status: 'refused', reason: d.reason, rule: d.rule };
  }
  if (d.status === 'held') {
    await ctx.db.query("UPDATE profile_photos SET status = 'held', rule = $2, scanned_by = $3, checked_at = $4, found = $5 WHERE id = $1", [row.id, d.rule, by, now.toISOString(), labels]);
    return { status: 'held' };
  }
  await ctx.db.query('UPDATE profile_photos SET scanned_by = $2, checked_at = $3 WHERE id = $1', [row.id, by, now.toISOString()]);
  await showPicture(ctx, row);
  return { status: 'shown' };
}

/** Scans again every photo still Checking because the scan service did not answer. Safe to run twice. */
export async function rescanPhotos(ctx: AppContext): Promise<{ scanned: number; waiting: number }> {
  const scanner: ImageScanner = ctx.providers.imageScan ?? new TestImageScanner();
  const rows = await ctx.db.query<PhotoRow>("SELECT id, user_id, kind, file_key, sizes FROM profile_photos WHERE status = 'checking' ORDER BY created_at LIMIT 20");
  let scanned = 0;
  for (const row of rows) {
    const original = await ctx.files.get(pendingKey(row.user_id, row.id));
    const largest = widths(row).sort((a, b) => b - a)[0];
    const rebuilt = largest && row.file_key ? await ctx.files.get(sizeKey(row.file_key, largest)) : null;
    if (!rebuilt) continue;
    const pixels = await decode(rebuilt.bytes, 'image/webp');
    const out = await scanAndDecide(ctx, scanner, row, { original: original?.bytes ?? rebuilt.bytes, pixels });
    if (out.status !== 'checking') scanned += 1;
  }
  const waiting = (await ctx.db.query<{ n: number }>("SELECT count(*)::int AS n FROM profile_photos WHERE status = 'checking'"))[0]?.n ?? 0;
  return { scanned, waiting };
}

/**
 * Every member picture comes in here (L26; Image Upload Criteria Framework): type from the bytes, nothing hidden or
 * moving, size and shape, a clean rebuild, then YuhShi's own scan before anyone else sees it.
 */
export async function uploadPicture(ctx: AppContext, scanner: ImageScanner, reply: FastifyReply, userId: string, kind: Kind, data: unknown, exchangeId: string | null = null, videoId: string | null = null, liveId: string | null = null) {
  if (typeof data !== 'string') return fail(reply, 'invalid', 'Choose a picture.', { field: 'data' });
  if (await pausedForReview(ctx.db, userId)) return fail(reply, 'forbidden', 'Adding pictures is paused while a person reviews your account.');
  const raw = Uint8Array.from(Buffer.from(data, 'base64'));
  // Checks 1 and 2: the type from the bytes (the name or stated type is ignored), nothing hidden or moving.
  const seen = inspect(raw);
  if (!seen.ok) {
    const words = { 'not-a-picture': 'This file is not a picture we can use. Choose a PNG, JPEG or WebP picture.', moving: 'Moving pictures can’t be used. Choose a still picture.', 'hidden-data': 'This file has something hidden inside it, so it can’t be used. Choose another picture.', broken: "This picture couldn't be read. Try another one." } as const;
    return fail(reply, 'invalid', words[seen.reason], { field: 'data' });
  }
  // Check 3: size and shape, with the exact limit.
  const size = sizeProblem(kind as Kind, seen.width, seen.height, raw.length);
  if (size) {
    const words = {
      'file-too-large': 'This picture is too large. The app makes it smaller for you; try again from the app.',
      'too-many-pixels': `This picture is too large. Choose one under ${size.limit} megapixels.`,
      'too-small': `This picture is too small. Choose one at least ${size.limit} pixels wide.`,
      'too-large': `This picture is too large. The app makes it at most ${size.limit} pixels; try again from the app.`,
      'wrong-shape': `This picture is the wrong shape. Crop it to ${size.limit}.`,
    } as const;
    return fail(reply, 'invalid', words[size.reason], { field: 'data' });
  }
  // Check 4: rebuilt from its pixels as clean WebP at each kept size (check 5: no private data can survive).
  let rebuilt: Awaited<ReturnType<typeof cleanRebuild>>;
  try {
    rebuilt = await cleanRebuild(raw, seen.type, kind as Kind);
  } catch {
    return fail(reply, 'invalid', "This picture couldn't be read. Try another one.", { field: 'data' });
  }

  const now = ctx.now();
  const id = newId('photo', now.getTime());
  const prefix = `photos/${userId}/${id}/`;
  for (const s of rebuilt.sizes) await ctx.files.put(sizeKey(prefix, s.width), s.bytes, 'image/webp');
  // The upload as received is kept privately only until the scan decides (exact fingerprints, evidence).
  await ctx.files.put(pendingKey(userId, id), raw, seen.type);
  // Only one profile or cover photo waits at a time: an earlier one still checking or held is replaced.
  if (!exchangeId && !videoId && !liveId) for (const old of await ctx.db.query<PhotoRow>("SELECT id, user_id, kind, file_key, sizes FROM profile_photos WHERE user_id = $1 AND kind = $2 AND status IN ('checking', 'held', 'refused')", [userId, kind])) {
    await removePhoto(ctx, old);
  }
  const sizes = rebuilt.sizes.map((x) => x.width).join(',');
  const bytes = rebuilt.sizes.reduce((n, x) => n + x.bytes.length, 0);
  await ctx.db.query("INSERT INTO profile_photos (id, user_id, kind, status, file_key, sizes, bytes, created_at, exchange_id, video_id, live_id) VALUES ($1, $2, $3, 'checking', $4, $5, $6, $7, $8, $9, $10)", [id, userId, kind, prefix, sizes, bytes, now.toISOString(), exchangeId, videoId, liveId]);

  const out = await scanAndDecide(ctx, scanner, { id, user_id: userId, kind, file_key: prefix, sizes }, { original: raw, pixels: rebuilt.upright });
  if (out.status === 'refused') return reply.send({ ok: true, id, status: 'refused', reason: out.reason, rule: out.rule });
  if (out.status === 'shown') return reply.status(201).send({ ok: true, id, status: 'shown' });
  return reply.status(202).send({ ok: true, id, status: out.status });
}

export function photosModule(ctx: AppContext) {
  const scanner: ImageScanner = ctx.providers.imageScan ?? new TestImageScanner();
  return async (app: FastifyInstance) => {
    app.post<{ Body: { kind?: unknown; data?: unknown } }>('/v1/me/photos', { bodyLimit: 640 * 1024 }, async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const { kind, data } = req.body ?? {};
      if (typeof kind !== 'string' || !(KINDS as string[]).includes(kind)) return fail(reply, 'invalid', 'Choose a profile photo or a cover photo.', { field: 'kind' });
      return uploadPicture(ctx, scanner, reply, userId, kind as Kind, data);
    });

    app.get('/v1/me/photos', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const rows = await ctx.db.query<{ id: string; kind: string; status: string; reason: string | null; rule: string | null }>(
        "SELECT id, kind, CASE WHEN status = 'escalated' THEN 'held' ELSE status END AS status, reason, rule FROM profile_photos WHERE user_id = $1 ORDER BY created_at", [userId],
      );
      return reply.send({ ok: true, photos: rows, settings: await settingsOf(ctx.db, userId) });
    });

    app.post<{ Body: { profile?: unknown; cover?: unknown } }>('/v1/me/photos/settings', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const next = await settingsOf(ctx.db, userId);
      for (const k of KINDS) {
        const v = req.body?.[k];
        if (v === undefined) continue;
        if (typeof v !== 'string' || !(photos.visibility.options as string[]).includes(v)) return fail(reply, 'invalid', 'Choose who can see it.', { field: k });
        next[k] = v as Visibility;
      }
      await ctx.db.query(
        'INSERT INTO photo_settings (user_id, profile, cover) VALUES ($1, $2, $3) ON CONFLICT (user_id) DO UPDATE SET profile = $2, cover = $3',
        [userId, next.profile, next.cover],
      );
      return reply.send({ ok: true, settings: next });
    });

    app.delete<{ Params: { kind: string } }>('/v1/me/photos/:kind', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      if (!(KINDS as string[]).includes(req.params.kind)) return fail(reply, 'notFound', 'There is nothing here.');
      for (const row of await ctx.db.query<PhotoRow>("SELECT id, user_id, kind, file_key, sizes FROM profile_photos WHERE user_id = $1 AND kind = $2 AND status <> 'escalated'", [userId, req.params.kind])) {
        await removePhoto(ctx, row);
      }
      return reply.send({ ok: true });
    });

    // Signed-in only: signed-out visitors, search engines and YuhAPI never get a photo. A photo someone may
    // not see answers exactly like a missing one, so nobody can tell whether a person has a photo.
    // ?w= asks for a width; the smallest stored size at least that wide is sent (Lite asks for its smaller sizes).
    app.get<{ Params: { userId: string; kind: string }; Querystring: { w?: string } }>('/v1/people/:userId/photos/:kind', async (req, reply) => {
      const viewerId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!viewerId) return reply;
      const { userId: ownerId, kind } = req.params;
      const missing = () => fail(reply, 'notFound', 'There is nothing here.');
      if (!(KINDS as string[]).includes(kind)) return missing();
      const row = (await ctx.db.query<{ file_key: string; sizes: string | null }>("SELECT file_key, sizes FROM profile_photos WHERE user_id = $1 AND kind = $2 AND status = 'shown'", [ownerId, kind]))[0];
      if (!row) return missing();
      const setting = (await settingsOf(ctx.db, ownerId))[kind as MemberKind];
      const visible = photoVisibleTo({
        viewerId,
        ownerId,
        setting,
        blocked: viewerId !== ownerId && (await blockedEitherWay(ctx.db, viewerId, ownerId)),
        connected: viewerId !== ownerId && (await areConnected(ctx.db, viewerId, ownerId)),
      });
      if (!visible) return missing();
      const stored = widths(row);
      const wanted = Number(req.query.w);
      const file = await ctx.files.get(stored.length ? sizeKey(row.file_key, sizeFor(stored, Number.isFinite(wanted) && wanted > 0 ? wanted : undefined)) : row.file_key);
      if (!file) return missing();
      return reply
        .header('content-type', file.contentType)
        .header('cache-control', 'private, no-store')
        .header('x-robots-tag', 'noindex, noimageindex')
        .send(Buffer.from(file.bytes));
    });
  };
}
