import { nameProblem } from '../public-words';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { checkDisplayName, personNameMessages } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { labelsForText } from '@yuhshi/scan';
import { edits as EDITS, versionExpired } from '@yuhshi/registers/edits';
import { HASHTAG_LIMIT, hashtagOf, hashtagsIn, topicName } from '@yuhshi/registers/topics';
import { video } from '@yuhshi/registers/video';
import { requireUser } from '../auth';
import { fail, type AppContext } from '../server';
import { audioLoudness } from '../video';
import { audioType } from './exchanges';
import { checkMentions } from './mentions';
import { postFor, tellMentioned } from './posts';

/**
 * Editing and change rules (owner, 2026-12-09; registers/edits.v1.json): a video's words, YuhTopic and hashtags change
 * any time with no label (the video itself never), the creator's earlier versions can be restored for 30 days, several
 * videos' YuhTopic or hashtags change together, creators fix their own translations per language, and an optional name
 * pronunciation clip lives on the profile only. Earlier versions are kept 30 days for safety review, then deleted.
 */
const P = video.posting;
const DAY = 86_400_000;
const offPlatform = (text: string) => labelsForText(text).some((l) => l === 'contact-details' || l === 'payment-details' || l === 'sensitive-numbers');
type Words = { title: string | null; description: string | null; topic: string | null; hashtags: string[] };

async function ownVideo(db: Db, userId: string, id: string) {
  return (await db.query<{ id: string; title: string | null; description: string | null; topic: string | null; hashtags: string[] }>("SELECT id, title, description, topic, hashtags FROM video_posts WHERE id = $1 AND owner_id = $2 AND status <> 'deleted'", [id, userId]))[0] ?? null;
}

/** Checks and tidies a change to a video's words; null fields are left as they are. */
function checkWords(b: Record<string, unknown>): { ok: true; words: Partial<Words> } | { ok: false; message: string; field: string } {
  const out: Partial<Words> = {};
  if (b.title !== undefined) {
    const t = typeof b.title === 'string' ? b.title.trim() : '';
    if ([...t].length > P.titleMaxChars) return { ok: false, message: `Keep the title under ${P.titleMaxChars} characters.`, field: 'title' };
    out.title = t || null;
  }
  if (b.description !== undefined) {
    const d = typeof b.description === 'string' ? b.description.trim() : '';
    if ([...d].length > P.descriptionMaxChars) return { ok: false, message: `Keep the description under ${P.descriptionMaxChars} characters.`, field: 'description' };
    if (hashtagsIn(d).tags.length) return { ok: false, message: 'Hashtags go in the Hashtags field. Move them there.', field: 'description' };
    out.description = d || null;
  }
  if (b.topic !== undefined) {
    const t = b.topic === null || b.topic === '' ? null : topicName(String(b.topic));
    if (t !== null && (!t || offPlatform(t))) return { ok: false, message: 'Choose a YuhTopic from the list, or add your own.', field: 'topic' };
    out.topic = t;
  }
  if (b.hashtags !== undefined) {
    if (!Array.isArray(b.hashtags) || b.hashtags.length > 200) return { ok: false, message: 'These hashtags can’t be used.', field: 'hashtags' };
    out.hashtags = [...new Set(b.hashtags.map((t) => hashtagOf(String(t))).filter(Boolean))];
    // At most 5 hashtags, a YuhTopic's tag included (owner, 2026-12-11).
    if (out.hashtags.length > HASHTAG_LIMIT) return { ok: false, message: `Use up to ${HASHTAG_LIMIT} hashtags.`, field: 'hashtags' };
  }
  const all = `${out.title ?? ''}\n${out.description ?? ''}\n${(out.hashtags ?? []).join(' ')}`;
  if (offPlatform(all)) return { ok: false, message: 'Titles, descriptions and hashtags can’t share phone numbers, addresses, other apps or payment details. People meet you on YuhShi.', field: 'description' };
  const unkind = nameProblem(all);
  if (unkind) return { ok: false, message: unkind, field: 'description' };
  return { ok: true, words: out };
}

async function saveWords(db: Db, userId: string, before: Words & { id: string }, after: Partial<Words>, now: Date) {
  const next = { ...before, ...after };
  if (next.title === before.title && next.description === before.description && next.topic === before.topic && JSON.stringify(next.hashtags) === JSON.stringify(before.hashtags)) return false;
  await db.query('INSERT INTO word_versions (id, kind, subject_id, owner_id, words, saved_at) VALUES ($1, $2, $3, $4, $5, $6)', [
    newId('event', now.getTime()),
    'video',
    before.id,
    userId,
    JSON.stringify({ title: before.title, description: before.description, topic: before.topic, hashtags: before.hashtags }),
    now.toISOString(),
  ]);
  await db.query('UPDATE video_posts SET title = $2, description = $3, topic = $4, hashtags = $5 WHERE id = $1', [before.id, next.title, next.description, next.topic, next.hashtags]);
  return true;
}

/** After a change to a posted video's words, the people newly mentioned are told (never again those already were). */
async function tellNewlyMentioned(ctx: AppContext, before: Pick<Words, 'title' | 'description'> & { id: string }, after: Pick<Words, 'title' | 'description'>) {
  const v = await postFor(ctx.db, before.id);
  if (!v || v.status !== 'posted') return;
  await tellMentioned(ctx.db, v, [after.title, after.description], ctx.now(), [before.title, before.description]);
}

/** Earlier versions past 30 days are deleted (longer only for an open report or a legal hold: not held here yet). */
export async function sweepVersions(ctx: AppContext): Promise<{ removed: number }> {
  const before = new Date(ctx.now().getTime() - EDITS.versions.keepDays * DAY).toISOString();
  const rows = await ctx.db.query<{ id: string }>('DELETE FROM word_versions WHERE saved_at < $1 RETURNING id', [before]);
  return { removed: rows.length };
}

export function editsModule(ctx: AppContext) {
  return async (app: FastifyInstance) => {
    // A video's words, YuhTopic and hashtags: any time, no Edited label; the earlier version is kept 30 days.
    app.post<{ Params: { id: string }; Body: Record<string, unknown> }>('/v1/me/videos/:id/words', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const v = await ownVideo(ctx.db, userId, req.params.id);
      if (!v) return fail(reply, 'notFound', 'This video isn’t available.');
      const c = checkWords(req.body ?? {});
      if (!c.ok) return fail(reply, 'invalid', c.message, { field: c.field });
      const next = { ...v, ...c.words };
      // @mentions follow the same rule as when posting; only people newly mentioned are told.
      const named = await checkMentions(ctx.db, userId, [next.title, next.description]);
      if (named.problem) return fail(reply, 'forbidden', named.problem, { field: c.words.description !== undefined ? 'description' : 'title' });
      const changed = await ctx.db.transaction((tx) => saveWords(tx, userId, v, c.words, ctx.now()));
      if (changed) await tellNewlyMentioned(ctx, v, next);
      const now = (await ownVideo(ctx.db, userId, v.id))!;
      return reply.send({ ok: true, changed, words: { title: now.title, description: now.description, topic: now.topic, hashtags: now.hashtags } });
    });

    // The creator's own earlier versions (30 days), newest first; restore one in a tap.
    app.get<{ Params: { id: string } }>('/v1/me/videos/:id/versions', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const v = await ownVideo(ctx.db, userId, req.params.id);
      if (!v) return fail(reply, 'notFound', 'This video isn’t available.');
      const rows = await ctx.db.query<{ id: string; words: Words; saved_at: string | Date }>("SELECT id, words, saved_at FROM word_versions WHERE kind = 'video' AND subject_id = $1 AND owner_id = $2 ORDER BY saved_at DESC LIMIT 50", [v.id, userId]);
      const now = ctx.now();
      return reply.send({ ok: true, versions: rows.filter((r) => !versionExpired(r.saved_at, now)).map((r) => ({ id: r.id, savedAt: new Date(r.saved_at).toISOString(), words: r.words })) });
    });

    app.post<{ Params: { id: string }; Body: { version?: unknown } }>('/v1/me/videos/:id/restore', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const v = await ownVideo(ctx.db, userId, req.params.id);
      if (!v) return fail(reply, 'notFound', 'This video isn’t available.');
      const row = (await ctx.db.query<{ words: Words; saved_at: string | Date }>("SELECT words, saved_at FROM word_versions WHERE id = $1 AND kind = 'video' AND subject_id = $2 AND owner_id = $3", [String(req.body?.version ?? ''), v.id, userId]))[0];
      if (!row || versionExpired(row.saved_at, ctx.now())) return fail(reply, 'notFound', `Earlier versions are kept for ${EDITS.versions.keepDays} days.`);
      // Someone mentioned then may have blocked you since: the same mention rule as any change.
      const named = await checkMentions(ctx.db, userId, [row.words.title, row.words.description]);
      if (named.problem) return fail(reply, 'forbidden', named.problem, { field: 'version' });
      if (await ctx.db.transaction((tx) => saveWords(tx, userId, v, row.words, ctx.now()))) await tellNewlyMentioned(ctx, v, row.words);
      return reply.send({ ok: true, words: row.words });
    });

    // Several videos at once: one YuhTopic, or hashtags added and removed.
    app.post<{ Body: { ids?: unknown; topic?: unknown; addHashtags?: unknown; removeHashtags?: unknown } }>('/v1/me/videos/bulk', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const ids = Array.isArray(req.body?.ids) ? [...new Set(req.body!.ids.map(String))] : [];
      if (!ids.length || ids.length > EDITS.videos.bulkMax) return fail(reply, 'invalid', `Choose 1 to ${EDITS.videos.bulkMax} videos.`, { field: 'ids' });
      const add = Array.isArray(req.body?.addHashtags) ? req.body!.addHashtags.map((t) => hashtagOf(String(t))).filter(Boolean) : [];
      const remove = new Set(Array.isArray(req.body?.removeHashtags) ? req.body!.removeHashtags.map((t) => hashtagOf(String(t))).filter(Boolean) : []);
      const topicCheck = req.body?.topic === undefined ? null : checkWords({ topic: req.body.topic });
      if (topicCheck && !topicCheck.ok) return fail(reply, 'invalid', topicCheck.message, { field: 'topic' });
      if (offPlatform(add.join(' '))) return fail(reply, 'invalid', 'These hashtags can’t be used.', { field: 'addHashtags' });
      const now = ctx.now();
      let changed = 0;
      // At most 5 hashtags on each video (owner, 2026-12-11): nothing changes when one would have more.
      const over = (await Promise.all(ids.map((id) => ownVideo(ctx.db, userId, id)))).filter((v) => v && new Set([...v.hashtags.filter((t) => !remove.has(t)), ...add]).size > HASHTAG_LIMIT).length;
      if (over) return fail(reply, 'invalid', `A video can have up to ${HASHTAG_LIMIT} hashtags. Remove some first, then add these.`, { field: 'addHashtags' });
      await ctx.db.transaction(async (tx) => {
        for (const id of ids) {
          const v = await ownVideo(tx, userId, id);
          if (!v) continue;
          const hashtags = [...new Set([...v.hashtags.filter((t) => !remove.has(t)), ...add])];
          const patch: Partial<Words> = { hashtags, ...(topicCheck?.ok ? { topic: topicCheck.words.topic ?? null } : {}) };
          if (await saveWords(tx, userId, v, patch, now)) changed++;
        }
      });
      return reply.send({ ok: true, changed });
    });

    // Creators' own translations, per language: marked as the creator's, never machine-made.
    app.post<{ Params: { id: string }; Body: { lang?: unknown; title?: unknown; description?: unknown } }>('/v1/me/videos/:id/translations', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const v = await ownVideo(ctx.db, userId, req.params.id);
      if (!v) return fail(reply, 'notFound', 'This video isn’t available.');
      const lang = String(req.body?.lang ?? '');
      if (!/^[a-z]{2,3}$/.test(lang)) return fail(reply, 'invalid', 'Choose a language.', { field: 'lang' });
      const c = checkWords({ title: req.body?.title ?? null, description: req.body?.description ?? null });
      if (!c.ok) return fail(reply, 'invalid', c.message, { field: c.field });
      const named = await checkMentions(ctx.db, userId, [c.words.title, c.words.description]);
      if (named.problem) return fail(reply, 'forbidden', named.problem, { field: 'description' });
      if (!c.words.title && !c.words.description) {
        await ctx.db.query('DELETE FROM video_translations WHERE video_id = $1 AND lang = $2', [v.id, lang]);
        return reply.send({ ok: true, removed: true });
      }
      await ctx.db.query(
        'INSERT INTO video_translations (video_id, lang, title, description, updated_at) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (video_id, lang) DO UPDATE SET title = $3, description = $4, updated_at = $5',
        [v.id, lang, c.words.title ?? null, c.words.description ?? null, ctx.now().toISOString()],
      );
      return reply.send({ ok: true });
    });

    // A name in the person's own script, beside the Latin one: checked the same way, changed with the display name's rhythm.
    app.post<{ Body: { script?: unknown } }>('/v1/me/names/script', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const raw = typeof req.body?.script === 'string' ? req.body.script.trim() : '';
      if (!raw) {
        await ctx.db.query('UPDATE users SET display_name_script = NULL WHERE id = $1', [userId]);
        return reply.send({ ok: true, script: null });
      }
      const c = checkDisplayName(raw);
      if (!c.ok) return fail(reply, 'invalid', personNameMessages[c.reason], { field: 'script' });
      await ctx.db.query('UPDATE users SET display_name_script = $2 WHERE id = $1', [userId, c.name]);
      return reply.send({ ok: true, script: c.name });
    });

    // Name pronunciation (improvement 10): a short clip, on the profile only, deletable any time, used for nothing else.
    app.post<{ Body: { data?: unknown } }>('/v1/me/pronunciation', { bodyLimit: 400_000 }, async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      if (typeof req.body?.data !== 'string') return fail(reply, 'invalid', 'Record your name first.', { field: 'data' });
      const raw = Uint8Array.from(Buffer.from(req.body.data, 'base64'));
      const type = audioType(raw);
      if (!type || raw.length > 250_000) return fail(reply, 'invalid', `Record your name again, in under ${EDITS.names.pronunciation.maxSeconds} seconds.`, { field: 'data' });
      const level = await audioLoudness(raw, type, EDITS.names.pronunciation.maxSeconds + 1);
      const key = `pronunciation/${userId}/${newId('media', ctx.now().getTime())}`;
      const old = (await ctx.db.query<{ pronunciation_key: string | null }>('SELECT pronunciation_key FROM users WHERE id = $1', [userId]))[0]?.pronunciation_key;
      await ctx.files.put(key, raw, type);
      await ctx.db.query('UPDATE users SET pronunciation_key = $2, pronunciation_type = $3 WHERE id = $1', [userId, key, type]);
      if (old) await ctx.files.remove(old);
      return reply.status(201).send({ ok: true, measured: Boolean(level) });
    });

    app.delete('/v1/me/pronunciation', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const old = (await ctx.db.query<{ pronunciation_key: string | null }>('SELECT pronunciation_key FROM users WHERE id = $1', [userId]))[0]?.pronunciation_key;
      if (old) await ctx.files.remove(old);
      await ctx.db.query('UPDATE users SET pronunciation_key = NULL, pronunciation_type = NULL WHERE id = $1', [userId]);
      return reply.send({ ok: true });
    });

    app.get<{ Params: { userId: string } }>('/v1/people/:userId/pronunciation', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const missing = () => fail(reply, 'notFound', 'There is nothing here.');
      const blocked = (await ctx.db.query('SELECT 1 FROM blocks WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $2 AND blocked_id = $1)', [userId, req.params.userId])).length;
      if (blocked) return missing();
      const row = (await ctx.db.query<{ pronunciation_key: string | null }>('SELECT pronunciation_key FROM users WHERE id = $1', [req.params.userId]))[0];
      const file = row?.pronunciation_key ? await ctx.files.get(row.pronunciation_key) : null;
      if (!file) return missing();
      return reply.header('content-type', file.contentType).header('cache-control', 'private, no-store').send(Buffer.from(file.bytes));
    });
  };
}
