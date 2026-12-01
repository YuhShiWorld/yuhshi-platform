import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { TestImageScanner, type ImageLabel, type ImageScanner } from '@yuhshi/providers';
import { photos } from '@yuhshi/registers';
import { requireUser } from '../auth';
import { fail, type AppContext } from '../server';
import { blockedEitherWay } from './safety';
import { inspect, sizeProblem, stripMetadata } from '../pictures';

/**
 * Profile and cover photos (Master Blueprint L26, W4; Yuhshi Image Upload Criteria Framework). The phone crops,
 * shrinks and removes location and device data; the server reads the type from the bytes, refuses hidden or
 * moving content and wrong sizes, removes any private data left, and has Yuhshi's own scan service check the
 * picture before anyone else sees it (never an outside service). It deletes replaced and refused pictures, and
 * decides who may see each one. Photos never reach signed-out visitors,
 * search engines or YuhAPI, are never used to match, rank, recognise faces or check age, and never enter
 * the event log.
 */
type Kind = keyof typeof photos.kinds;
type Visibility = (typeof photos.visibility.options)[number];
/** Members upload these two; Org logos, Org covers and listing pictures arrive with Yuhshi Org and listings (W8). */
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

/**
 * Connected = a completed exchange or a Mutual Yes. Exchanges and Mutual Yes arrive in W6; until then
 * nobody is connected, so "connected" photos are seen by their owner only. Never wider than chosen.
 */
export async function areConnected(_db: Db, _a: string, _b: string): Promise<boolean> {
  return false;
}

async function settingsOf(db: Db, userId: string): Promise<Record<MemberKind, Visibility>> {
  const r = (await db.query<{ profile: Visibility; cover: Visibility }>('SELECT profile, cover FROM photo_settings WHERE user_id = $1', [userId]))[0];
  return { profile: r?.profile ?? (photos.visibility.default as Visibility), cover: r?.cover ?? (photos.visibility.default as Visibility) };
}

/** Deletes a photo row and its file. Replaced and removed photos are never kept. */
async function removePhoto(ctx: AppContext, row: { id: string; file_key: string | null }) {
  if (row.file_key) await ctx.files.remove(row.file_key);
  await ctx.db.query('DELETE FROM profile_photos WHERE id = $1', [row.id]);
}

export function photosModule(ctx: AppContext) {
  const scanner: ImageScanner = ctx.providers.imageScan ?? new TestImageScanner();
  return async (app: FastifyInstance) => {
    app.post<{ Body: { kind?: unknown; data?: unknown } }>('/v1/me/photos', { bodyLimit: 640 * 1024 }, async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const { kind, data } = req.body ?? {};
      if (typeof kind !== 'string' || !(KINDS as string[]).includes(kind)) return fail(reply, 'invalid', 'Choose a profile photo or a cover photo.', { field: 'kind' });
      if (typeof data !== 'string') return fail(reply, 'invalid', 'Choose a picture.', { field: 'data' });
      const escalated = await ctx.db.query("SELECT 1 FROM profile_photos WHERE user_id = $1 AND status = 'escalated' LIMIT 1", [userId]);
      if (escalated.length) return fail(reply, 'forbidden', 'Adding pictures is paused while a person reviews your account.');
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
      const contentType = seen.type;
      // Check 5: private data removed again after the phone.
      const clean = stripMetadata(raw, contentType);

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
        labels = await scanner.scan(clean, contentType);
      } catch {
        // Never shown unchecked: it waits as Checking until Yuhshi's scan service answers.
        return reply.status(202).send({ ok: true, id, status: 'checking' });
      }
      const d = decidePhoto(labels);
      if (d.status === 'escalated') {
        // Kept out of view under a restricted key only as the law requires; the urgent queue acts at once.
        const evidence = `evidence/${userId}/${id}`;
        await ctx.files.put(evidence, clean, contentType);
        await ctx.files.remove(key);
        await ctx.db.query("UPDATE profile_photos SET status = 'escalated', file_key = $2, rule = $3, checked_at = $4 WHERE id = $1", [id, evidence, d.rule, now.toISOString()]);
        return reply.status(202).send({ ok: true, id, status: 'held' });
      }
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
      for (const row of await ctx.db.query<{ id: string; file_key: string | null }>("SELECT id, file_key FROM profile_photos WHERE user_id = $1 AND kind = $2 AND status <> 'escalated'", [userId, req.params.kind])) {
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
      const setting = (await settingsOf(ctx.db, ownerId))[kind as MemberKind];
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
