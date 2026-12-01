import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { TestImageSafetyProvider, type ImageLabel, type ImageSafetyProvider } from '@yuhshi/providers';
import { photos } from '@yuhshi/registers';
import { requireUser } from '../auth';
import { fail, type AppContext } from '../server';
import { blockedEitherWay } from './safety';

/**
 * Profile and cover photos (Master Blueprint L26, W4). The phone crops, compresses and removes location and
 * device data; the server removes any metadata left, checks the picture before anyone else sees it, deletes
 * replaced and refused pictures, and decides who may see each one. Photos never reach signed-out visitors,
 * search engines or YuhAPI, are never used to match, rank, recognise faces or check age, and never enter
 * the event log.
 */
type Kind = keyof typeof photos.kinds;
type Visibility = (typeof photos.visibility.options)[number];
const KINDS = Object.keys(photos.kinds) as Kind[];
const LABELS = photos.checks.labels as Record<ImageLabel, { outcome: 'refuse' | 'review'; rule: string }>;

/** The decision for a checked picture: refused (first refusing label), held for a person, or shown. */
export function decidePhoto(labels: readonly ImageLabel[]): { status: 'shown' } | { status: 'held'; rule: string } | { status: 'refused'; reason: ImageLabel; rule: string } {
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

/**
 * Connected = a completed exchange or a Mutual Yes. Exchanges and Mutual Yes arrive in W6; until then
 * nobody is connected, so "connected" photos are seen by their owner only. Never wider than chosen.
 */
export async function areConnected(_db: Db, _a: string, _b: string): Promise<boolean> {
  return false;
}

const isJpeg = (b: Uint8Array) => b.length > 4 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
const isWebp = (b: Uint8Array) => b.length > 12 && String.fromCharCode(...b.slice(0, 4)) === 'RIFF' && String.fromCharCode(...b.slice(8, 12)) === 'WEBP';

/**
 * Removes every metadata block the phone may have missed: in JPEG the APP1 to APP15 and comment segments
 * (Exif with GPS, XMP, maker notes), in WebP the EXIF and XMP chunks. Returns null for a broken file.
 */
export function stripMetadata(b: Uint8Array, type: string): Uint8Array | null {
  if (type === 'image/jpeg') {
    if (!isJpeg(b)) return null;
    const out: number[] = [0xff, 0xd8];
    let i = 2;
    while (i + 4 <= b.length) {
      if (b[i] !== 0xff) return null;
      const marker = b[i + 1]!;
      if (marker === 0xda) {
        // Start of scan: the picture itself, copied as it is to the end.
        for (let j = i; j < b.length; j++) out.push(b[j]!);
        return Uint8Array.from(out);
      }
      const len = (b[i + 2]! << 8) | b[i + 3]!;
      if (len < 2 || i + 2 + len > b.length) return null;
      const drop = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
      if (!drop) for (let j = i; j < i + 2 + len; j++) out.push(b[j]!);
      i += 2 + len;
    }
    return null;
  }
  if (type === 'image/webp') {
    if (!isWebp(b)) return null;
    const chunks: Uint8Array[] = [];
    let i = 12;
    while (i + 8 <= b.length) {
      const id = String.fromCharCode(...b.slice(i, i + 4));
      const size = b[i + 4]! | (b[i + 5]! << 8) | (b[i + 6]! << 16) | (b[i + 7]! << 24);
      const end = i + 8 + size + (size % 2);
      if (size < 0 || end > b.length + 1) return null;
      if (id !== 'EXIF' && id !== 'XMP ') {
        const chunk = b.slice(i, Math.min(end, b.length));
        // VP8X flags: clear the "has EXIF" (0x08) and "has XMP" (0x04) bits.
        if (id === 'VP8X' && chunk.length > 8) chunk[8] = chunk[8]! & ~0x0c;
        chunks.push(chunk);
      }
      i = end;
    }
    const body = chunks.reduce((n, c) => n + c.length, 0) + 4;
    const out = new Uint8Array(8 + body);
    out.set([0x52, 0x49, 0x46, 0x46, body & 0xff, (body >> 8) & 0xff, (body >> 16) & 0xff, (body >> 24) & 0xff, 0x57, 0x45, 0x42, 0x50]);
    let o = 12;
    for (const c of chunks) {
      out.set(c, o);
      o += c.length;
    }
    return out;
  }
  return null;
}

async function settingsOf(db: Db, userId: string): Promise<Record<Kind, Visibility>> {
  const r = (await db.query<{ profile: Visibility; cover: Visibility }>('SELECT profile, cover FROM photo_settings WHERE user_id = $1', [userId]))[0];
  return { profile: r?.profile ?? (photos.visibility.default as Visibility), cover: r?.cover ?? (photos.visibility.default as Visibility) };
}

/** Deletes a photo row and its file. Replaced and removed photos are never kept. */
async function removePhoto(ctx: AppContext, row: { id: string; file_key: string | null }) {
  if (row.file_key) await ctx.files.remove(row.file_key);
  await ctx.db.query('DELETE FROM profile_photos WHERE id = $1', [row.id]);
}

export function photosModule(ctx: AppContext) {
  const safety: ImageSafetyProvider = ctx.providers.imageSafety ?? new TestImageSafetyProvider();
  return async (app: FastifyInstance) => {
    app.post<{ Body: { kind?: unknown; contentType?: unknown; data?: unknown } }>('/v1/me/photos', { bodyLimit: 640 * 1024 }, async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const { kind, contentType, data } = req.body ?? {};
      if (typeof kind !== 'string' || !(KINDS as string[]).includes(kind)) return fail(reply, 'invalid', 'Choose a profile photo or a cover photo.', { field: 'kind' });
      const spec = photos.kinds[kind as Kind];
      if (typeof contentType !== 'string' || !(spec.types as string[]).includes(contentType)) return fail(reply, 'invalid', 'Use a JPEG or WebP picture.', { field: 'contentType' });
      if (typeof data !== 'string') return fail(reply, 'invalid', 'Choose a picture.', { field: 'data' });
      const raw = Uint8Array.from(Buffer.from(data, 'base64'));
      if (raw.length === 0 || raw.length > spec.maxBytes) return fail(reply, 'invalid', 'This picture is too large. The app makes it smaller for you; try again from the app.', { field: 'data' });
      const clean = stripMetadata(raw, contentType);
      if (!clean) return fail(reply, 'invalid', "This picture couldn't be read. Try another one.", { field: 'data' });

      const now = ctx.now();
      const id = newId('photo', now.getTime());
      const key = `photos/${userId}/${id}`;
      await ctx.files.put(key, clean, contentType);
      // Only one photo of a kind waits at a time: an earlier one still checking or held is replaced.
      for (const old of await ctx.db.query<{ id: string; file_key: string | null }>("SELECT id, file_key FROM profile_photos WHERE user_id = $1 AND kind = $2 AND status IN ('checking', 'held', 'refused')", [userId, kind])) {
        await removePhoto(ctx, old);
      }
      await ctx.db.query("INSERT INTO profile_photos (id, user_id, kind, status, file_key, bytes, created_at) VALUES ($1, $2, $3, 'checking', $4, $5, $6)", [id, userId, kind, key, clean.length, now.toISOString()]);

      let labels: ImageLabel[];
      try {
        labels = await safety.check(clean, contentType);
      } catch {
        // Never shown unchecked: it waits as Checking until the partner answers.
        return reply.status(202).send({ ok: true, id, status: 'checking' });
      }
      const d = decidePhoto(labels);
      if (d.status === 'refused') {
        await ctx.files.remove(key);
        await ctx.db.query("UPDATE profile_photos SET status = 'refused', file_key = NULL, reason = $2, rule = $3, checked_at = $4 WHERE id = $1", [id, d.reason, d.rule, now.toISOString()]);
        return reply.send({ ok: true, id, status: 'refused', reason: d.reason, rule: d.rule });
      }
      if (d.status === 'held') {
        await ctx.db.query("UPDATE profile_photos SET status = 'held', rule = $2, checked_at = $3 WHERE id = $1", [id, d.rule, now.toISOString()]);
        return reply.status(202).send({ ok: true, id, status: 'held' });
      }
      for (const old of await ctx.db.query<{ id: string; file_key: string | null }>("SELECT id, file_key FROM profile_photos WHERE user_id = $1 AND kind = $2 AND status = 'shown'", [userId, kind])) {
        await removePhoto(ctx, old);
      }
      await ctx.db.query("UPDATE profile_photos SET status = 'shown', checked_at = $2 WHERE id = $1", [id, now.toISOString()]);
      return reply.status(201).send({ ok: true, id, status: 'shown' });
    });

    app.get('/v1/me/photos', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const rows = await ctx.db.query<{ id: string; kind: string; status: string; reason: string | null; rule: string | null }>(
        'SELECT id, kind, status, reason, rule FROM profile_photos WHERE user_id = $1 ORDER BY created_at', [userId],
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
      for (const row of await ctx.db.query<{ id: string; file_key: string | null }>('SELECT id, file_key FROM profile_photos WHERE user_id = $1 AND kind = $2', [userId, req.params.kind])) {
        await removePhoto(ctx, row);
      }
      return reply.send({ ok: true });
    });

    // Signed-in only: signed-out visitors, search engines and YuhAPI never get a photo. A photo someone may
    // not see answers exactly like a missing one, so nobody can tell whether a person has a photo.
    app.get<{ Params: { userId: string; kind: string } }>('/v1/people/:userId/photos/:kind', async (req, reply) => {
      const viewerId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!viewerId) return reply;
      const { userId: ownerId, kind } = req.params;
      const missing = () => fail(reply, 'notFound', 'There is nothing here.');
      if (!(KINDS as string[]).includes(kind)) return missing();
      const row = (await ctx.db.query<{ file_key: string }>("SELECT file_key FROM profile_photos WHERE user_id = $1 AND kind = $2 AND status = 'shown'", [ownerId, kind]))[0];
      if (!row) return missing();
      const setting = (await settingsOf(ctx.db, ownerId))[kind as Kind];
      const visible = photoVisibleTo({
        viewerId,
        ownerId,
        setting,
        blocked: viewerId !== ownerId && (await blockedEitherWay(ctx.db, viewerId, ownerId)),
        connected: viewerId !== ownerId && (await areConnected(ctx.db, viewerId, ownerId)),
      });
      if (!visible) return missing();
      const file = await ctx.files.get(row.file_key);
      if (!file) return missing();
      return reply
        .header('content-type', file.contentType)
        .header('cache-control', 'private, no-store')
        .header('x-robots-tag', 'noindex, noimageindex')
        .send(Buffer.from(file.bytes));
    });
  };
}
