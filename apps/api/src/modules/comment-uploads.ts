import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { exchanges } from '@yuhshi/registers';
import { media } from '@yuhshi/registers/media';
import { TestImageScanner, type ImageScanner } from '@yuhshi/providers';
import { sizeFor } from '@yuhshi/scan';
import { requireUser } from '../auth';
import { fail, type AppContext } from '../server';
import { audioLoudness, intake, videoType } from '../video';
import { storeAudioFile } from './audio-files';
import { audioType, pausedForReview, sendVideo } from './exchanges';
import { sizeKey, uploadPicture, widths } from './photos';
import { commentsOpen, maySee, postFor } from './posts';
import { blockedEitherWay } from './safety';
import { checkSound, matchWords } from './rights';

/**
 * Photos, voice notes and short videos for comments (owner, 2026-12-11; registers/video.v1.json comments.attachments).
 * Sent before the comment, with exactly the checks of YuhShi turn media: photos rebuilt clean and scanned, voice notes
 * read from their bytes and measured for even volume, videos copied clean and checked frame by frame (checkVideos).
 * Anyone who can read the comment sees media once YuhShi has shown it; its writer also while it is checked.
 */
const VOICE = exchanges.voice;
const VIDEO = exchanges.video;
const AUDIO = media.kinds.audioFile;

export function commentUploadsModule(ctx: AppContext) {
  return async (app: FastifyInstance) => {
    const scanner: ImageScanner = ctx.providers.imageScan ?? new TestImageScanner();
    app.addContentTypeParser(['application/octet-stream', 'video/mp4', 'video/webm'], { parseAs: 'buffer', bodyLimit: VIDEO.maxBytes + 1024 }, (_req, body, done) => done(null, body));

    /** Who may add media: whoever may comment on this video now. */
    const writer = async (userId: string, videoId: string) => {
      const v = await postFor(ctx.db, videoId);
      if (!v || !(await maySee(ctx.db, userId, v)) || !(await commentsOpen(ctx.db, userId, v))) return null;
      return v;
    };
    /** Who may open media: its writer while checked or shown; others once shown, in a comment they can read. */
    const reader = async (userId: string, videoId: string, m: { owner: string; status: string; commentId: string | null }) => {
      const v = await postFor(ctx.db, videoId);
      if (!v || !(await maySee(ctx.db, userId, v))) return false;
      if (m.owner === userId) return m.status === 'shown' || m.status === 'checking';
      if (m.status !== 'shown' || !m.commentId) return false;
      if (await blockedEitherWay(ctx.db, userId, m.owner)) return false;
      const c = (await ctx.db.query<{ status: string }>('SELECT status FROM video_comments WHERE id = $1 AND video_id = $2', [m.commentId, v.id]))[0];
      return c?.status === 'shown' || (c?.status === 'waiting' && v.owner_id === userId);
    };
    const closed = 'YuhComments are closed on this video.';

    app.post<{ Params: { id: string }; Body: { data?: unknown } }>('/v1/videos/:id/comment-media/photos', { bodyLimit: 640 * 1024 }, async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const v = await writer(userId, req.params.id);
      if (!v) return fail(reply, 'notFound', closed);
      return uploadPicture(ctx, scanner, reply, userId, 'comment', req.body?.data, null, v.id);
    });

    app.post<{ Params: { id: string }; Body: { data?: unknown } }>('/v1/videos/:id/comment-media/voice', { bodyLimit: Math.ceil(VOICE.maxBytes * 1.4) + 1024 }, async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const v = await writer(userId, req.params.id);
      if (!v) return fail(reply, 'notFound', closed);
      if (await pausedForReview(ctx.db, userId)) return fail(reply, 'forbidden', 'Adding voice notes is paused while a person reviews your account.');
      if (typeof req.body?.data !== 'string') return fail(reply, 'invalid', 'Record a voice note first.', { field: 'data' });
      const raw = Uint8Array.from(Buffer.from(req.body.data, 'base64'));
      const type = audioType(raw);
      if (!type || !VOICE.types.includes(type)) return fail(reply, 'invalid', "This voice note couldn't be read. Record it again in the app.", { field: 'data' });
      if (raw.length > VOICE.maxBytes) return fail(reply, 'invalid', `This voice note is too long. Keep it under ${Math.round(VOICE.maxSeconds / 60)} minutes.`, { field: 'data' });
      const now = ctx.now();
      const id = newId('media', now.getTime());
      const key = `comment-media/${v.id}/${id}`;
      await ctx.files.put(key, raw, type);
      const loudness = await audioLoudness(raw, type, VOICE.maxSeconds);
      await ctx.db.query(
        "INSERT INTO media_items (id, exchange_id, video_id, owner_id, participants, storage_key, bytes, stored_at, content_type, kind, status, loudness) VALUES ($1, NULL, $2, $3, '{}', $4, $5, $6, $7, 'voice', 'shown', $8)",
        [id, v.id, userId, key, raw.length, now.toISOString(), type, loudness ? JSON.stringify(loudness) : null],
      );
      return reply.status(201).send({ ok: true, id });
    });

    // A sound file chosen on the phone or computer (owner, 2026-12-11): sent as the file itself, made clean and small here.
    app.post<{ Params: { id: string }; Body: Buffer }>('/v1/videos/:id/comment-media/audio', { bodyLimit: AUDIO.pickedMaxBytes + 1024 }, async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const v = await writer(userId, req.params.id);
      if (!v) return fail(reply, 'notFound', closed);
      if (await pausedForReview(ctx.db, userId)) return fail(reply, 'forbidden', 'Adding sound is paused while a person reviews your account.');
      const r = await storeAudioFile(ctx, req.body, userId, { videoId: v.id, key: (id) => `comment-media/${v.id}/${id}` });
      if (!r.ok) return fail(reply, 'invalid', r.message, { field: 'data' });
      return reply.status(201).send({ ok: true, id: r.id, seconds: r.seconds });
    });

    app.post<{ Params: { id: string }; Body: Buffer }>('/v1/videos/:id/comment-media/video', { bodyLimit: VIDEO.maxBytes + 1024 }, async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const v = await writer(userId, req.params.id);
      if (!v) return fail(reply, 'notFound', closed);
      if (await pausedForReview(ctx.db, userId)) return fail(reply, 'forbidden', 'Adding pictures and videos is paused while a person reviews your account.');
      if (!Buffer.isBuffer(req.body) || !req.body.length) return fail(reply, 'invalid', 'Record or choose a video first.', { field: 'data' });
      const raw = new Uint8Array(req.body);
      const type = videoType(raw);
      const unreadable = "This video couldn't be read. Record it again in the app, or choose an MP4 or WebM video.";
      if (!type || !VIDEO.types.includes(type)) return fail(reply, 'invalid', unreadable, { field: 'data' });
      const seen = await intake(raw, type);
      if (!seen.ok) {
        const words = {
          unreadable,
          'too-long': `This video is too long. Keep it under ${Math.round(VIDEO.maxSeconds / 60)} minutes; you can trim it in the app.`,
          'too-small': `This video is too small. Choose one at least ${VIDEO.minSidePx} pixels on its shorter side.`,
          'too-large': `This video is too large. The app makes it at most ${VIDEO.maxSidePx} pixels; try again from the app.`,
        } as const;
        return fail(reply, 'invalid', words[seen.reason], { field: 'data' });
      }
      const now = ctx.now();
      const id = newId('media', now.getTime());
      // The copyright check (registers/rights.v1.json): a video whose sound matches a registered song is refused here.
      const matched = matchWords(await checkSound(ctx.db, now, id, userId, seen.print), 'video');
      if (matched) return fail(reply, 'invalid', matched, { field: 'data' });
      const key = `comment-media/${v.id}/${id}`;
      // Only the clean copy is kept; checkVideos checks it frame by frame like a video turn.
      await ctx.files.put(key, seen.clean, type);
      await ctx.db.query(
        `INSERT INTO media_items (id, exchange_id, video_id, owner_id, participants, storage_key, bytes, stored_at, content_type, kind, status, seconds, width, height, loudness)
         VALUES ($1, NULL, $2, $3, '{}', $4, $5, $6, $7, 'video', 'checking', $8, $9, $10, $11)`,
        [id, v.id, userId, key, seen.clean.length, now.toISOString(), type, seen.info.seconds, seen.info.width, seen.info.height, seen.loudness ? JSON.stringify(seen.loudness) : null],
      );
      return reply.status(202).send({ ok: true, id, status: 'checking', seconds: Math.round(seen.info.seconds) });
    });

    const missing = (reply: Parameters<typeof fail>[0]) => fail(reply, 'notFound', 'There is nothing here.');

    app.get<{ Params: { id: string; mediaId: string }; Querystring: { w?: string } }>('/v1/videos/:id/comment-media/photos/:mediaId', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const row = (await ctx.db.query<{ user_id: string; status: string; file_key: string | null; sizes: string | null; comment_id: string | null }>(
        "SELECT user_id, status, file_key, sizes, comment_id FROM profile_photos WHERE id = $1 AND video_id = $2 AND kind = 'comment'", [req.params.mediaId, req.params.id],
      ))[0];
      if (!row?.file_key || !(await reader(userId, req.params.id, { owner: row.user_id, status: row.status, commentId: row.comment_id }))) return missing(reply);
      const wanted = Number(req.query.w);
      const file = await ctx.files.get(sizeKey(row.file_key, sizeFor(widths(row), Number.isFinite(wanted) && wanted > 0 ? wanted : undefined)));
      if (!file) return missing(reply);
      return reply.header('content-type', file.contentType).header('cache-control', 'private, no-store').header('x-robots-tag', 'noindex, noimageindex').send(Buffer.from(file.bytes));
    });

    for (const kind of ['voice', 'audio', 'video'] as const) {
      app.get<{ Params: { id: string; mediaId: string } }>(`/v1/videos/:id/comment-media/${kind}/:mediaId`, async (req, reply) => {
        const userId = await requireUser(ctx.db, ctx.now(), req, reply);
        if (!userId) return reply;
        const m = (await ctx.db.query<{ owner_id: string; status: string; storage_key: string; comment_id: string | null }>(
          'SELECT owner_id, status, storage_key, comment_id FROM media_items WHERE id = $1 AND video_id = $2 AND kind = $3 AND deleted_at IS NULL', [req.params.mediaId, req.params.id, kind],
        ))[0];
        if (!m || !(await reader(userId, req.params.id, { owner: m.owner_id, status: m.status, commentId: m.comment_id }))) return missing(reply);
        const file = await ctx.files.get(m.storage_key);
        if (!file) return missing(reply);
        if (kind === 'video') return sendVideo(req, reply, file);
        return reply.header('content-type', file.contentType).header('cache-control', 'private, no-store').send(Buffer.from(file.bytes));
      });
    }
  };
}

