import type { FastifyInstance } from 'fastify';
import type { Db as Tx } from '@yuhshi/db';
import { avatars, isAvatarSpec, isCoverSpec, type AvatarParts, type CoverParts } from '@yuhshi/registers';
import { requireUser } from '../auth';
import { drawnPart, keptPart, openPatterns } from '../culture-art';
import { fail, type AppContext } from '../server';
import type { OpResult } from './sync';
import { blockedEitherWay } from './safety';
import { photoVisibleTo } from './photos';
import { areConnected } from './exchanges';

/**
 * What each person shows as their picture (Master Blueprint L26): a photo, a YuhShi avatar or initials.
 * Chosen on the phone and sent through the outbox (works offline); the avatar is only parts from
 * registers/avatars.v1.json, drawn on each phone. The photo itself follows the photos module's rules.
 */
const failed = (opId: string, message: string): OpResult => ({ opId, state: 'failed', code: 'invalid', message });

export async function applyPictureOp(tx: Tx, userId: string, opId: string, subject: string, payload: Record<string, unknown>, now: Date): Promise<OpResult | null> {
  if (subject !== userId) return failed(opId, 'You can only change your own picture.');
  const use = payload.use;
  if (typeof use !== 'string' || !(avatars.choices as string[]).includes(use)) return failed(opId, 'Choose a photo, your avatar or your initials.');
  const avatar = payload.avatar ?? null;
  if (avatar !== null && !isAvatarSpec(avatar)) return failed(opId, 'This avatar has a part YuhShi does not know.');
  if (use === 'avatar' && avatar === null) return failed(opId, 'Make your avatar first.');
  const kept = avatar && (await keptPart(tx, avatar));
  if (kept === false) return failed(opId, 'That pattern isn’t offered any more. Choose another one.');
  await tx.query(
    `INSERT INTO profile_pictures (user_id, use, avatar, updated_at) VALUES ($1, $2, $3, $4)
     ON CONFLICT (user_id) DO UPDATE SET use = $2, avatar = COALESCE($3, profile_pictures.avatar), updated_at = $4`,
    [userId, use, kept ? JSON.stringify(kept) : null, now.toISOString()],
  );
  return null;
}

export async function applyCoverOp(tx: Tx, userId: string, opId: string, subject: string, payload: Record<string, unknown>, now: Date): Promise<OpResult | null> {
  if (subject !== userId) return failed(opId, 'You can only change your own cover.');
  const use = payload.use;
  if (typeof use !== 'string' || !(avatars.cover.choices as string[]).includes(use)) return failed(opId, 'Choose a photo, a YuhShi cover or none.');
  const cover = payload.cover ?? null;
  if (cover !== null && !isCoverSpec(cover)) return failed(opId, 'This cover has a part YuhShi does not know.');
  if (use === 'yuhshi' && cover === null) return failed(opId, 'Make your YuhShi cover first.');
  const kept = cover && (await keptPart(tx, cover));
  if (kept === false) return failed(opId, 'That pattern isn’t offered any more. Choose another one.');
  await tx.query(
    `INSERT INTO profile_pictures (user_id, cover_use, cover, updated_at) VALUES ($1, $2, $3, $4)
     ON CONFLICT (user_id) DO UPDATE SET cover_use = $2, cover = COALESCE($3, profile_pictures.cover), updated_at = $4`,
    [userId, use, kept ? JSON.stringify(kept) : null, now.toISOString()],
  );
  return null;
}

export function picturesModule(ctx: AppContext) {
  return async (app: FastifyInstance) => {
    /** The culture patterns anyone can put on their avatar or YuhShi cover, once the advisors have said yes. */
    app.get('/v1/patterns', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      return userId ? reply.send({ ok: true, patterns: await openPatterns(ctx.db) }) : reply;
    });
    // What a signed-in viewer should draw for a person: their avatar parts, whether to fetch the photo, or initials.
    // Blocked either way answers like a missing person.
    app.get<{ Params: { userId: string } }>('/v1/people/:userId/picture', async (req, reply) => {
      const viewerId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!viewerId) return reply;
      const ownerId = req.params.userId;
      const self = viewerId === ownerId;
      if (!self && (await blockedEitherWay(ctx.db, viewerId, ownerId))) return fail(reply, 'notFound', 'There is nothing here.');
      const exists = (await ctx.db.query('SELECT 1 FROM users WHERE id = $1', [ownerId])).length > 0;
      if (!exists) return fail(reply, 'notFound', 'There is nothing here.');
      const row = (await ctx.db.query<{ use: string; avatar: string | null; cover_use: string; cover: string | null }>('SELECT use, avatar, cover_use, cover FROM profile_pictures WHERE user_id = $1', [ownerId]))[0];
      const use = row?.use ?? avatars.defaultChoice;
      const avatar = await drawnPart(ctx.db, row?.avatar ? (JSON.parse(row.avatar) as AvatarParts) : null);
      let photo = false;
      if (use === 'photo') {
        const shown = (await ctx.db.query("SELECT 1 FROM profile_photos WHERE user_id = $1 AND kind = 'profile' AND status = 'shown'", [ownerId])).length > 0;
        const setting = (await ctx.db.query<{ profile: string }>('SELECT profile FROM photo_settings WHERE user_id = $1', [ownerId]))[0]?.profile ?? 'connected';
        photo = shown && photoVisibleTo({ viewerId, ownerId, setting: setting as 'connected', blocked: false, connected: !self && (await areConnected(ctx.db, viewerId, ownerId)) });
      }
      // The cover: the photo only for allowed viewers, otherwise the YuhShi cover if made, otherwise none.
      const coverUse = row?.cover_use ?? avatars.cover.defaultChoice;
      const coverSpec = await drawnPart(ctx.db, row?.cover ? (JSON.parse(row.cover) as CoverParts) : null);
      let coverPhoto = false;
      if (coverUse === 'photo') {
        const shown = (await ctx.db.query("SELECT 1 FROM profile_photos WHERE user_id = $1 AND kind = 'cover' AND status = 'shown'", [ownerId])).length > 0;
        const setting = (await ctx.db.query<{ cover: string }>('SELECT cover FROM photo_settings WHERE user_id = $1', [ownerId]))[0]?.cover ?? 'connected';
        coverPhoto = shown && photoVisibleTo({ viewerId, ownerId, setting: setting as 'connected', blocked: false, connected: !self && (await areConnected(ctx.db, viewerId, ownerId)) });
      }
      const coverShows = coverPhoto ? 'photo' : (coverUse === 'yuhshi' || coverUse === 'photo') && coverSpec ? 'yuhshi' : 'none';
      // Someone who may not see the photo sees the avatar if one was made, otherwise initials.
      const shows = photo ? 'photo' : use === 'avatar' || (use === 'photo' && avatar) ? (avatar ? 'avatar' : 'initials') : 'initials';
      return reply.send({
        ok: true,
        chosen: self ? use : undefined,
        shows,
        avatar: shows === 'avatar' || self ? avatar : null,
        cover: { chosen: self ? coverUse : undefined, shows: coverShows, spec: coverShows === 'yuhshi' || self ? coverSpec : null },
      });
    });
  };
}
