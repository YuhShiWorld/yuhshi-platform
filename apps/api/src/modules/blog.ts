import { findMatches } from '@yuhshi/registers/find';
import { switchedFeature, switches } from '@yuhshi/registers/switches';
import { offFor } from '../switches';
import { randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { blocksOf, blog, isPublic, L, plainWords, postChecks, readingMinutes, slugFor } from '@yuhshi/registers/blog';
import { keptAsWritten, retranslationChecks } from '@yuhshi/registers/translation';
import { LANGUAGES } from '@yuhshi/i18n';
import { requireUser } from '../auth';
import { hashToken } from '../auth';
import { fail, type AppContext } from '../server';
import { requireStaffRole } from '../staff';
import { TestImageScanner, type ImageScanner } from '@yuhshi/providers';
import { sizeFor } from '@yuhshi/scan';
import { sizeKey, uploadPicture } from './photos';

/**
 * YuhBlog (B25, step 8; owner 2026-12-17; registers/blog.v1.json): YuhShi's own voice. Staff with the Blog role write in
 * the YuhShi Console; a second staff member approves every post, edit and correction (never the author, never the one
 * who sent it for review); it goes live at its time in UTC or after its embargo. Every change is a version and every
 * step is kept with who and when. Readers see only the last approved words; an unpublished post answers 410. No
 * comments, no tracking, no numbers for anyone but the YuhBlog staff (totals only).
 */
type Row = {
  id: string; slug: string; status: string; title: string; summary: string; words: string; in_short: string[]; cover_id: string | null; cover_alt: string;
  topics: string[]; series_id: string | null; series_part: number | null; template: string | null; author_id: string; author_name: string; approved_by: string | null;
  submitted_by: string | null; publish_at: string | Date | null; same_local_time: boolean; embargo_until: string | Date | null; published_at: string | Date | null; updated_at: string | Date;
  correction: string | null; corrected_at: string | Date | null; discussion: string | null; letter: boolean; countries: string[]; feature: string | null; live_feature: string | null;
  live_title: string | null; live_summary: string | null; live_words: string | null; live_in_short: string[] | null; live_cover_id: string | null; live_cover_alt: string | null; live_topics: string[] | null; created_at: string | Date;
};
const iso = (d: string | Date | null) => (d ? new Date(d).toISOString() : null);
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : undefined);
const WORDS_MAX = 60_000;
/** The card shows posts from the last 14 days; Safety and Product news count as important (fromYuhShiCard.when). */
const CARD_DAYS = 14;
const IMPORTANT = ['safety', 'product-news'] as const;

/** The working copy, for the Console. */
const staffView = (r: Row) => ({
  id: r.id, slug: r.slug, status: r.status, title: r.title, summary: r.summary, words: r.words, inShort: r.in_short,
  cover: r.cover_id ? { id: r.cover_id, alt: r.cover_alt } : null, topics: r.topics, series: r.series_id ? { id: r.series_id, part: r.series_part } : null,
  template: r.template, author: { id: r.author_id, name: r.author_name }, approvedBy: r.approved_by, submittedBy: r.submitted_by,
  publishAt: iso(r.publish_at), sameLocalTime: r.same_local_time, embargoUntil: iso(r.embargo_until), publishedAt: iso(r.published_at), updatedAt: iso(r.updated_at),
  correction: r.correction, correctedAt: iso(r.corrected_at), discussion: r.discussion, letter: r.letter, feature: r.feature, countries: r.countries, live: r.live_title !== null,
  checks: postChecks({ title: r.title, summary: r.summary, words: r.words, cover: r.cover_id ? { id: r.cover_id, alt: r.cover_alt } : null, topics: r.topics, inShort: r.in_short }),
});

/** What readers see: the last approved words only. */
const publicBrief = (r: Row) => ({
  slug: r.slug, title: r.live_title ?? '', summary: r.live_summary ?? '', cover: r.live_cover_id ? { id: r.live_cover_id, alt: r.live_cover_alt ?? '' } : null,
  topics: r.live_topics ?? [], author: r.author_name, publishedAt: iso(r.published_at), updatedAt: iso(r.corrected_at), minutes: readingMinutes(r.live_words ?? ''),
});
const publicFull = (r: Row) => ({
  ...publicBrief(r), words: r.live_words ?? '', inShort: r.live_in_short ?? [], correction: r.corrected_at ? r.correction : null, discussion: r.discussion,
  series: r.series_id ? { id: r.series_id, part: r.series_part } : null, binding: (r.live_topics ?? []).some((t) => blog.bindingEnglish.topics.includes(t)),
});


/** A line's markup kept as written (headings, list marks, quotes); only the words after it go to the engine. */
const MARK = /^(\s*(?:#{2,3}\s+|[-*]\s+|\d+\.\s+|>\s+)?)(.*)$/;
const sameShape = (a: string, b: string) => JSON.stringify(blocksOf(a).map((x) => x.t)) === JSON.stringify(blocksOf(b).map((x) => x.t));

/**
 * YuhBlog in every language (registers/blog.v1.json translation, owner 2026-12-17): on approval the live words are
 * translated into every language YuhShi has words for (readers choose one only once it passes the full translation
 * testing), line by line so the
 * headings, lists and links keep their shape, with Yuh names and product names kept as written. A language whose
 * translation fails a check shows the English post with "Not yet in your language". English is the source; Safety,
 * rules, privacy, payments and legal posts say "Translated automatically. The English version is the binding one."
 */
export async function translatePost(ctx: AppContext, postId: string): Promise<{ made: string[]; failed: string[] }> {
  const engine = ctx.providers.translate;
  const r = (await ctx.db.query<Row>('SELECT * FROM blog_posts WHERE id = $1', [postId]))[0];
  if (!engine || !r || r.live_title === null) return { made: [], failed: [] };
  const source = `${r.live_title}\n${r.live_summary}\n${r.live_words}\n${(r.live_in_short ?? []).join('\n')}`;
  const made: string[] = [];
  const failed: string[] = [];
  // Every language YuhShi has words for; a language reaches readers only once it passes the full translation testing.
  for (const lang of LANGUAGES.map((l) => l.code).filter((c) => c !== blog.translation.source)) {
    const keep = keptAsWritten(source);
    const one = async (text: string) => (text.trim() ? engine.translate(text, blog.translation.source, lang, keep) : text);
    try {
      const title = await one(r.live_title ?? '');
      const summary = await one(r.live_summary ?? '');
      const lines = [];
      for (const line of (r.live_words ?? '').split('\n')) {
        const [, mark, rest] = line.match(MARK)!;
        lines.push(rest!.trim() ? `${mark}${await one(rest!)}` : line);
      }
      const words = lines.join('\n');
      const inShort = [];
      for (const x of r.live_in_short ?? []) inShort.push(await one(x));
      const problems = [
        ...retranslationChecks({ original: r.live_title ?? '', before: '', after: title, keep }),
        ...retranslationChecks({ original: r.live_words ?? '', before: '', after: words, keep }),
        ...(sameShape(r.live_words ?? '', words) ? [] : ['shape']),
      ];
      const passed = problems.length === 0;
      await ctx.db.query(
        `INSERT INTO blog_translations (post_id, lang, source, title, summary, words, in_short, passed, failed, made_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         ON CONFLICT (post_id, lang) DO UPDATE SET source = $3, title = $4, summary = $5, words = $6, in_short = $7, passed = $8, failed = $9, made_at = $10`,
        [r.id, lang, source, title, summary, words, inShort, passed, [...new Set(problems)], ctx.now().toISOString()],
      );
      (passed ? made : failed).push(lang);
    } catch {
      failed.push(lang);
    }
  }
  return { made, failed };
}

/**
 * YuhBlog's posts for Search in the app (rule "search-everything"): only what readers may see at this moment, by the start
 * of a word of the title, the summary or a topic's name, in the reader's language where that translation passed its checks.
 * A post about a service that is off where the person lives stays away, except Safety, as on the From YuhShi card.
 */
export async function findPosts(ctx: AppContext, country: string | null, q: string, lang: string | null, most: number): Promise<{ posts: Array<{ slug: string; title: string; at: string | null }>; more: boolean }> {
  const { db } = ctx;
  const rows = await db.query<{ slug: string; title: string; summary: string; topics: string[] | null; feature: string | null; publish_at: string | Date | null; embargo_until: string | Date | null; at: string | Date | null; t_title: string | null; t_summary: string | null }>(
    `SELECT p.slug, p.live_title AS title, p.live_summary AS summary, p.live_topics AS topics, p.live_feature AS feature, p.publish_at, p.embargo_until, coalesce(p.publish_at, p.published_at) AS at, t.title AS t_title, t.summary AS t_summary
       FROM blog_posts p LEFT JOIN blog_translations t ON t.post_id = p.id AND t.lang = $1 AND t.passed
        AND t.source = concat_ws(E'\n', p.live_title, p.live_summary, p.live_words, array_to_string(coalesce(p.live_in_short, '{}'), E'\n'))
      WHERE p.status <> 'unpublished' AND p.live_title IS NOT NULL ORDER BY at DESC, p.slug`,
    [lang],
  );
  const closed = new Set((await offFor(ctx, switches.features, country)).map((f) => f.id));
  const names = new Map((await db.query<{ id: string; name: string }>('SELECT id, name FROM blog_topics')).map((t) => [t.id, t.name]));
  const seen = rows.filter((r) => isPublic({ status: 'published', publishAt: iso(r.publish_at), embargoUntil: iso(r.embargo_until) }, ctx.now()) && !(r.feature && closed.has(r.feature) && !(r.topics ?? []).includes('safety')));
  const found = findMatches(seen, q, { name: (r) => r.t_title ?? r.title, also: (r) => [r.title, r.t_summary ?? r.summary, ...(r.topics ?? []).map((t) => names.get(t))] });
  return { posts: found.slice(0, most).map((r) => ({ slug: r.slug, title: r.t_title ?? r.title, at: iso(r.at) })), more: found.length > most };
}

export function blogModule(ctx: AppContext) {
  const scanner: ImageScanner = ctx.providers.imageScan ?? new TestImageScanner();
  return async (app: FastifyInstance) => {
    const db = ctx.db;
    const now = () => ctx.now();
    const one = async (id: string) => (await db.query<Row>('SELECT * FROM blog_posts WHERE id = $1', [id]))[0] ?? null;
    const step = (postId: string, by: string, s: string, note: string | null = null) => db.query('INSERT INTO blog_steps (post_id, by_id, step, note, at) VALUES ($1, $2, $3, $4, $5)', [postId, by, s, note, now().toISOString()]);
    /** Everything public at this moment, newest first. */
    // A post once approved stays public while an edit or a correction waits for its own approval.
    const shown = (r: Row) => r.live_title !== null && r.status !== 'unpublished' && isPublic({ status: 'published', publishAt: iso(r.publish_at), embargoUntil: iso(r.embargo_until) }, now());
    const live = async () => (await db.query<Row>("SELECT * FROM blog_posts WHERE status <> 'unpublished' AND live_title IS NOT NULL ORDER BY COALESCE(publish_at, published_at) DESC")).filter(shown);
    const uniqueSlug = async (title: string, id: string) => {
      const base = slugFor(title) || id.toLowerCase();
      for (let n = 1; ; n++) {
        const slug = n === 1 ? base : `${base}-${n}`;
        const taken = (await db.query<{ id: string }>('SELECT id FROM blog_posts WHERE slug = $1', [slug]))[0];
        if (!taken || taken.id === id) return slug;
      }
    };

    // ---------- YuhShi Console (staff with the Blog role, signed in with a passkey) ----------

    app.get('/internal/v1/blog/posts', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, blog.roles.write);
      if (!staff) return reply;
      const rows = await db.query<Row>('SELECT * FROM blog_posts ORDER BY updated_at DESC');
      return reply.send({ ok: true, me: staff, posts: rows.map((r) => ({ id: r.id, title: r.title, status: r.status, author: r.author_name, authorId: r.author_id, submittedBy: r.submitted_by, updatedAt: iso(r.updated_at), publishAt: iso(r.publish_at), live: r.live_title !== null })) });
    });

    app.post<{ Body: { title?: unknown; authorName?: unknown; template?: unknown } }>('/internal/v1/blog/posts', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, blog.roles.write);
      if (!staff) return reply;
      const authorName = str(req.body?.authorName, L.authorNameMax)?.trim();
      if (!authorName) return fail(reply, 'invalid', 'Write the name readers will see (your staff display name).', { field: 'authorName' });
      const template = typeof req.body?.template === 'string' && blog.templates.includes(req.body.template) ? req.body.template : null;
      const id = newId('blogPost', now().getTime());
      const title = str(req.body?.title, L.titleMax) ?? '';
      const at = now().toISOString();
      await db.query('INSERT INTO blog_posts (id, slug, status, title, author_id, author_name, template, updated_at, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8)', [id, await uniqueSlug(title, id), 'draft', title, staff, authorName, template, at]);
      await step(id, staff, 'created');
      return reply.send({ ok: true, post: staffView((await one(id))!) });
    });

    app.get<{ Params: { id: string } }>('/internal/v1/blog/posts/:id', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, blog.roles.write);
      if (!staff) return reply;
      const r = await one(req.params.id);
      if (!r) return fail(reply, 'notFound', 'There is nothing here.');
      const steps = await db.query<{ by_id: string; step: string; note: string | null; at: string | Date }>('SELECT by_id, step, note, at FROM blog_steps WHERE post_id = $1 ORDER BY at, id', [r.id]);
      const versions = (await db.query<{ n: string }>('SELECT count(*)::text AS n FROM blog_versions WHERE post_id = $1', [r.id]))[0]?.n ?? '0';
      return reply.send({ ok: true, post: staffView(r), steps: steps.map((s) => ({ by: s.by_id, step: s.step, note: s.note, at: iso(s.at) })), versions: Number(versions) });
    });

    // Autosave: every change is a version. Editing a post that is waiting or approved sends it back to draft; a post that
    // is live keeps showing its approved words until the edit (a correction, with its note) is approved.
    app.put<{ Params: { id: string }; Body: Record<string, unknown> }>('/internal/v1/blog/posts/:id', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, blog.roles.write);
      if (!staff) return reply;
      const r = await one(req.params.id);
      if (!r) return fail(reply, 'notFound', 'There is nothing here.');
      if (r.status === 'unpublished') return fail(reply, 'conflict', 'This post was unpublished. Make a new post instead.');
      const b = req.body ?? {};
      const title = str(b.title, L.titleMax * 2) ?? r.title;
      const summary = str(b.summary, L.summaryMax * 2) ?? r.summary;
      const words = str(b.words, WORDS_MAX) ?? r.words;
      const inShort = Array.isArray(b.inShort) ? b.inShort.filter((x): x is string => typeof x === 'string').slice(0, L.inShortLines).map((x) => x.slice(0, L.inShortLineMax * 2)) : r.in_short;
      const cover = b.cover === null ? null : b.cover && typeof b.cover === 'object' ? (b.cover as { id?: unknown; alt?: unknown }) : undefined;
      const coverId = cover === null ? null : cover && typeof cover.id === 'string' && /^pic_[A-Za-z0-9]+$/.test(cover.id) ? cover.id : r.cover_id;
      const coverAlt = cover === null ? '' : (str(cover?.alt, L.altMax) ?? r.cover_alt);
      const known = new Set((await db.query<{ id: string }>('SELECT id FROM blog_topics')).map((t) => t.id));
      const topics = Array.isArray(b.topics) ? [...new Set(b.topics.filter((t): t is string => typeof t === 'string' && known.has(t)))].slice(0, L.topicsMax) : r.topics;
      const discussion = b.discussion === null ? null : (str(b.discussion, 300) ?? r.discussion);
      const letter = typeof b.letter === 'boolean' ? b.letter : r.letter;
      const feature = b.feature === null ? null : (switchedFeature(b.feature)?.id ?? r.feature);
      const correction = str(b.correction, 280) ?? r.correction;
      const status = r.status === 'review' || r.status === 'approved' ? 'draft' : r.status === 'scheduled' && !r.published_at ? 'draft' : r.status;
      const slug = r.live_title === null ? await uniqueSlug(title, r.id) : r.slug;
      const at = now().toISOString();
      await db.query(
        'UPDATE blog_posts SET title = $2, summary = $3, words = $4, in_short = $5, cover_id = $6, cover_alt = $7, topics = $8, discussion = $9, letter = $10, correction = $11, status = $12, slug = $13, updated_at = $14, feature = $15 WHERE id = $1',
        [r.id, title, summary, words, inShort, coverId, coverAlt, topics, discussion, letter, correction, status, slug, at, feature],
      );
      await db.query('INSERT INTO blog_versions (post_id, by_id, title, summary, words, at) VALUES ($1, $2, $3, $4, $5, $6)', [r.id, staff, title, summary, words, at]);
      if (status !== r.status) await step(r.id, staff, 'back-to-draft');
      return reply.send({ ok: true, post: staffView((await one(r.id))!) });
    });

    // Send for review: only once nothing blocks; a change to a live post needs a correction note.
    app.post<{ Params: { id: string } }>('/internal/v1/blog/posts/:id/submit', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, blog.roles.write);
      if (!staff) return reply;
      const r = await one(req.params.id);
      if (!r) return fail(reply, 'notFound', 'There is nothing here.');
      if (r.status !== 'draft' && !(r.live_title !== null && r.status === 'published')) return fail(reply, 'conflict', 'This post is not a draft.');
      const v = staffView(r);
      const blocking = v.checks.filter((c) => c.blocks);
      if (blocking.length) return fail(reply, 'invalid', `Fix these first: ${blocking.map((c) => c.words).join(' ')}`);
      if (r.live_title !== null && !r.correction?.trim()) return fail(reply, 'invalid', 'Say in a short note what changed; readers see "Updated on" with it.', { field: 'correction' });
      await db.query("UPDATE blog_posts SET status = 'review', submitted_by = $2, updated_at = $3 WHERE id = $1", [r.id, staff, now().toISOString()]);
      await step(r.id, staff, 'review');
      return reply.send({ ok: true, post: staffView((await one(r.id))!) });
    });

    // Back to the writer with a note.
    app.post<{ Params: { id: string }; Body: { note?: unknown } }>('/internal/v1/blog/posts/:id/return', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, blog.roles.approve);
      if (!staff) return reply;
      const r = await one(req.params.id);
      if (!r || r.status !== 'review') return fail(reply, 'conflict', 'This post is not waiting for review.');
      await db.query("UPDATE blog_posts SET status = 'draft', updated_at = $2 WHERE id = $1", [r.id, now().toISOString()]);
      await step(r.id, staff, 'returned', str(req.body?.note, 500) ?? null);
      return reply.send({ ok: true });
    });

    // Approve (owner, 2026-12-17: "second-staff-every-post"): another staff member, never the author or the sender.
    // At once, at a time in UTC, or held by an embargo; the approved words become what readers see.
    app.post<{ Params: { id: string }; Body: { publishAt?: unknown; sameLocalTime?: unknown; embargoUntil?: unknown } }>('/internal/v1/blog/posts/:id/approve', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, blog.roles.approve);
      if (!staff) return reply;
      const r = await one(req.params.id);
      if (!r || r.status !== 'review') return fail(reply, 'conflict', 'This post is not waiting for review.');
      if (staff === r.author_id || staff === r.submitted_by) return fail(reply, 'forbidden', 'A second staff member approves: not the writer and not the one who sent it.');
      const blocking = staffView(r).checks.filter((c) => c.blocks);
      if (blocking.length) return fail(reply, 'invalid', `Fix these first: ${blocking.map((c) => c.words).join(' ')}`);
      const time = (v: unknown) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v) : null);
      const correction = r.live_title !== null;
      const publishAt = correction ? null : (time(req.body?.publishAt) ?? now());
      const embargo = correction ? null : time(req.body?.embargoUntil);
      const at = now();
      const goesNow = publishAt === null || publishAt.getTime() <= at.getTime();
      await db.query(
        `UPDATE blog_posts SET status = $2, approved_by = $3, publish_at = COALESCE($4, publish_at), same_local_time = $5, embargo_until = $6,
           published_at = CASE WHEN $2 = 'published' THEN COALESCE(published_at, $7) ELSE published_at END,
           corrected_at = CASE WHEN $8 THEN $7 ELSE corrected_at END,
           live_title = title, live_summary = summary, live_words = words, live_in_short = in_short, live_cover_id = cover_id, live_cover_alt = cover_alt, live_topics = topics, live_feature = feature, updated_at = $7
         WHERE id = $1`,
        [r.id, goesNow && !embargo ? 'published' : 'scheduled', staff, publishAt?.toISOString() ?? null, req.body?.sameLocalTime === true, embargo ? new Date(embargo).toISOString() : null, at.toISOString(), correction],
      );
      await step(r.id, staff, correction ? 'correction-approved' : 'approved');
      // On approval the automations run (registers/blog.v1.json automation.onApproval). A correction is retranslated and
      // retested in the same change. A failure never holds the English post back.
      await translatePost(ctx, r.id).catch(() => null);
      // The next YuhLetter issue takes the post once it is live (its own second-staff approval comes with the issue).
      if (r.letter && !correction) await db.query('INSERT INTO blog_letter_queue (post_id, queued_at) VALUES ($1, $2) ON CONFLICT DO NOTHING', [r.id, at.toISOString()]);
      return reply.send({ ok: true, post: staffView((await one(r.id))!) });
    });

    // Unpublish: the address answers 410 Gone from now on.
    app.post<{ Params: { id: string }; Body: { note?: unknown } }>('/internal/v1/blog/posts/:id/unpublish', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, blog.roles.approve);
      if (!staff) return reply;
      const r = await one(req.params.id);
      if (!r || r.live_title === null) return fail(reply, 'conflict', 'This post was never published.');
      const note = str(req.body?.note, 500)?.trim();
      if (!note) return fail(reply, 'invalid', 'Say why it is unpublished (kept in the log).', { field: 'note' });
      await db.query("UPDATE blog_posts SET status = 'unpublished', updated_at = $2 WHERE id = $1", [r.id, now().toISOString()]);
      await step(r.id, staff, 'unpublished', note);
      return reply.send({ ok: true });
    });

    // A secret preview link for reviewers: ends by itself, never in search, never logged (only its hash is kept).
    app.post<{ Params: { id: string } }>('/internal/v1/blog/posts/:id/preview', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, blog.roles.write);
      if (!staff) return reply;
      const r = await one(req.params.id);
      if (!r) return fail(reply, 'notFound', 'There is nothing here.');
      const token = randomBytes(24).toString('base64url');
      const ends = new Date(now().getTime() + blog.preview.hours * 3_600_000);
      await db.query('INSERT INTO blog_previews (id, post_id, token_hash, ends_at, made_by) VALUES ($1, $2, $3, $4, $5)', [newId('blogPreview', now().getTime()), r.id, hashToken(token), ends.toISOString(), staff]);
      return reply.send({ ok: true, path: `/blog/preview/${token}`, endsAt: ends.toISOString() });
    });

    app.get('/internal/v1/blog/topics', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, blog.roles.write);
      if (!staff) return reply;
      const rows = await db.query<{ id: string; name: string; about: string }>('SELECT id, name, about FROM blog_topics ORDER BY name');
      return reply.send({ ok: true, topics: rows });
    });

    app.post<{ Body: { name?: unknown; about?: unknown } }>('/internal/v1/blog/topics', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, blog.roles.write);
      if (!staff) return reply;
      const name = str(req.body?.name, 40)?.trim();
      if (!name) return fail(reply, 'invalid', 'Name the topic.', { field: 'name' });
      const id = slugFor(name);
      if (!id) return fail(reply, 'invalid', 'Use letters or numbers in the name.', { field: 'name' });
      await db.query('INSERT INTO blog_topics (id, name, about, created_by, created_at) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (id) DO UPDATE SET name = $2, about = $3', [id, name, str(req.body?.about, 200) ?? '', staff, now().toISOString()]);
      return reply.send({ ok: true, topic: { id, name } });
    });

    // Pictures for posts: YuhShi's own checks (type from the bytes, clean rebuild, scan) like every picture.
    app.post<{ Body: { data?: unknown } }>('/internal/v1/blog/pictures', { bodyLimit: 640 * 1024 }, async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, blog.roles.write);
      if (!staff) return reply;
      return uploadPicture(ctx, scanner, reply, staff, 'blog', req.body?.data);
    });

    // The next YuhLetter issue (Console): posts waiting to go out with it, oldest first. Sending is the YuhLetter
    // service's own step, with its own second-staff approval of each issue.
    app.get('/internal/v1/blog/letter-next', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, blog.roles.write);
      if (!staff) return reply;
      const rows = await db.query<Row & { queued_at: string | Date }>('SELECT p.*, q.queued_at FROM blog_letter_queue q JOIN blog_posts p ON p.id = q.post_id WHERE q.issue_id IS NULL ORDER BY q.queued_at');
      return reply.send({ ok: true, posts: rows.filter(shown).map((r) => ({ ...publicBrief(r), id: r.id, queuedAt: iso(r.queued_at) })) });
    });

    // The "From YuhShi" card in Discover (registers/blog.v1.json fromYuhShiCard): the newest post in a topic the person
    // follows, or an important Safety or Product post, from the last 14 days. The app keeps "at most every 7 days" and
    // what was dismissed on the device; nothing about the reader is kept here.
    app.get<{ Querystring: { lang?: string } }>('/v1/blog/card', async (req, reply) => {
      const userId = await requireUser(db, now(), req, reply);
      if (!userId) return reply;
      const followed = new Set((await db.query<{ topic_id: string }>('SELECT topic_id FROM blog_follows WHERE user_id = $1', [userId])).map((x) => x.topic_id));
      const since = now().getTime() - CARD_DAYS * 86_400_000;
      const country = (await db.query<{ country: string | null }>('SELECT country FROM users WHERE id = $1', [userId]))[0]?.country ?? null;
      const closed = new Set((await offFor(ctx, switches.features, country)).map((f) => f.id));
      const fresh = (await live()).filter((r) => new Date(r.published_at ?? r.publish_at ?? 0).getTime() >= since && !(r.live_feature && closed.has(r.live_feature) && !(r.live_topics ?? []).includes('safety')));
      const r = fresh.find((x) => (x.live_topics ?? []).some((t) => followed.has(t))) ?? fresh.find((x) => (x.live_topics ?? []).some((t) => (IMPORTANT as readonly string[]).includes(t)));
      if (!r) return reply.send({ ok: true, post: null });
      const t = await inLanguage(r, langOf(req.query.lang));
      return reply.send({ ok: true, post: t?.passed ? { ...publicBrief(r), title: t.title, summary: t.summary } : publicBrief(r) });
    });

    // ---------- Public (yuhshi.com/blog): no sign-in, no cookies, nothing about the reader kept ----------

    const topicsOf = async () => db.query<{ id: string; name: string; about: string }>('SELECT id, name, about FROM blog_topics ORDER BY name');

    /** The post's words in the reader's language when a translation of these very words passed its checks. */
    const inLanguage = async (r: Row, lang: string | null) => {
      if (!lang || lang === blog.translation.source) return null;
      const source = `${r.live_title}\n${r.live_summary}\n${r.live_words}\n${(r.live_in_short ?? []).join('\n')}`;
      return (await db.query<{ title: string; summary: string; words: string; in_short: string[]; passed: boolean }>('SELECT title, summary, words, in_short, passed FROM blog_translations WHERE post_id = $1 AND lang = $2 AND source = $3', [r.id, lang, source]))[0] ?? null;
    };
    const langOf = (v: unknown) => (typeof v === 'string' && /^[a-z]{2,3}$/.test(v) ? v : null);

    app.get<{ Querystring: { page?: string; topic?: string; q?: string; year?: string; month?: string; country?: string; lang?: string } }>('/v1/public/blog', async (req, reply) => {
      let rows = await live();
      const topic = typeof req.query.topic === 'string' ? req.query.topic : null;
      if (topic) rows = rows.filter((r) => (r.live_topics ?? []).includes(topic));
      // YuhAtlas links: the posts about one place (posts name their countries).
      const country = typeof req.query.country === 'string' && /^[A-Z]{2}$/.test(req.query.country) ? req.query.country : null;
      if (country) rows = rows.filter((r) => (r.countries ?? []).includes(country));
      const year = Number(req.query.year);
      const month = Number(req.query.month);
      if (year) rows = rows.filter((r) => new Date(r.published_at ?? r.publish_at ?? 0).getUTCFullYear() === year && (!month || new Date(r.published_at ?? r.publish_at ?? 0).getUTCMonth() + 1 === month));
      // Search: from the start of words only (rule "search"), in the title, summary and words.
      const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase().slice(0, 60) : '';
      if (q) {
        const terms = q.split(/\s+/).filter(Boolean);
        rows = rows.filter((r) => {
          const words = `${r.live_title} ${r.live_summary} ${plainWords(r.live_words ?? '')}`.toLowerCase().split(/[^\p{L}\p{N}]+/u);
          return terms.every((t) => words.some((w) => w.startsWith(t)));
        });
      }
      const page = Math.max(1, Math.floor(Number(req.query.page) || 1));
      const pages = Math.max(1, Math.ceil(rows.length / L.pageSize));
      const lang = langOf(req.query.lang);
      const posts = await Promise.all(
        rows.slice((page - 1) * L.pageSize, page * L.pageSize).map(async (r) => {
          const t = await inLanguage(r, lang);
          return t?.passed ? { ...publicBrief(r), title: t.title, summary: t.summary, lang } : publicBrief(r);
        }),
      );
      return reply.send({ ok: true, page, pages, total: rows.length, posts, topics: await topicsOf() });
    });

    app.get<{ Params: { slug: string }; Querystring: { lang?: string } }>('/v1/public/blog/posts/:slug', async (req, reply) => {
      const r = (await db.query<Row>('SELECT * FROM blog_posts WHERE slug = $1', [req.params.slug]))[0];
      if (r?.status === 'unpublished') return reply.status(blog.unpublished.status).send({ ok: false, code: 'gone', message: 'This post was unpublished.' });
      if (!r || !shown(r)) return fail(reply, 'notFound', 'There is nothing here.');
      const all = await live();
      // Related: the newest other posts sharing a topic, then the newest others.
      const others = all.filter((x) => x.id !== r.id);
      const sharing = others.filter((x) => (x.live_topics ?? []).some((t) => (r.live_topics ?? []).includes(t)));
      const related = [...sharing, ...others.filter((x) => !sharing.includes(x))].slice(0, L.relatedPosts).map(publicBrief);
      const series = r.series_id ? all.filter((x) => x.series_id === r.series_id).sort((a, b) => (a.series_part ?? 0) - (b.series_part ?? 0)).map((x) => ({ slug: x.slug, title: x.live_title, part: x.series_part })) : null;
      // In the reader's language when its translation of these words passed; otherwise English, said honestly.
      const lang = langOf(req.query.lang);
      const t = await inLanguage(r, lang);
      const post = t?.passed ? { ...publicFull(r), title: t.title, summary: t.summary, words: t.words, inShort: t.in_short, lang, translated: { from: blog.translation.source } } : { ...publicFull(r), lang: blog.translation.source, ...(lang && lang !== blog.translation.source ? { notInLanguage: true } : {}) };
      return reply.send({ ok: true, post, related, series, topics: await topicsOf() });
    });

    app.get<{ Params: { token: string } }>('/v1/public/blog/preview/:token', async (req, reply) => {
      const p = (await db.query<{ post_id: string; ends_at: string | Date }>('SELECT post_id, ends_at FROM blog_previews WHERE token_hash = $1', [hashToken(req.params.token)]))[0];
      if (!p || new Date(p.ends_at).getTime() < now().getTime()) return fail(reply, 'notFound', 'This preview link has ended.');
      const r = (await one(p.post_id))!;
      return reply.send({ ok: true, preview: true, post: { ...publicFull({ ...r, live_title: r.title, live_summary: r.summary, live_words: r.words, live_in_short: r.in_short, live_cover_id: r.cover_id, live_cover_alt: r.cover_alt, live_topics: r.topics }) }, topics: await topicsOf() });
    });

    // A picture is public only once it passed the checks and is in a post readers can see.
    app.get<{ Params: { id: string }; Querystring: { w?: string } }>('/v1/public/blog/pictures/:id', async (req, reply) => {
      const missing = () => fail(reply, 'notFound', 'There is nothing here.');
      if (!/^[a-z]{3}_[0-9A-HJKMNP-TV-Z]{26}$/.test(req.params.id)) return missing();
      const row = (await db.query<{ file_key: string; sizes: string | null }>("SELECT file_key, sizes FROM profile_photos WHERE id = $1 AND kind = 'blog' AND status = 'shown'", [req.params.id]))[0];
      if (!row) return missing();
      const used = (await live()).some((r) => r.live_cover_id === req.params.id || (r.live_words ?? '').includes(`picture:${req.params.id})`));
      if (!used) return missing();
      const stored = (row.sizes ?? '').split(',').map(Number).filter((n) => n > 0);
      const wanted = Number(req.query.w);
      const file = await ctx.files.get(stored.length ? sizeKey(row.file_key, sizeFor(stored, Number.isFinite(wanted) && wanted > 0 ? wanted : undefined)) : row.file_key);
      if (!file) return missing();
      return reply.header('content-type', file.contentType).header('cache-control', 'public, max-age=86400').send(Buffer.from(file.bytes));
    });

    app.get('/v1/public/blog/corrections', async (_req, reply) => {
      const rows = (await live()).filter((r) => r.corrected_at).sort((a, b) => new Date(b.corrected_at!).getTime() - new Date(a.corrected_at!).getTime());
      return reply.send({ ok: true, corrections: rows.map((r) => ({ slug: r.slug, title: r.live_title, at: iso(r.corrected_at), note: r.correction })) });
    });

    // "Was this helpful?": private, totals only for the YuhBlog staff; nothing about the reader is kept.
    app.post<{ Params: { slug: string }; Body: { answer?: unknown; note?: unknown; lang?: unknown } }>('/v1/public/blog/posts/:slug/helpful', async (req, reply) => {
      const r = (await db.query<Row>('SELECT * FROM blog_posts WHERE slug = $1', [req.params.slug]))[0];
      if (!r || !shown(r)) return fail(reply, 'notFound', 'There is nothing here.');
      const answer = req.body?.answer;
      if (answer !== 'yes' && answer !== 'not-really') return fail(reply, 'invalid', 'Choose Yes or Not really.');
      const lang = typeof req.body?.lang === 'string' && /^[a-z]{2,3}(-[A-Za-z]{2,4})?$/.test(req.body.lang) ? req.body.lang : 'en';
      await db.query('INSERT INTO blog_helpful (post_id, lang, answer, note, at) VALUES ($1, $2, $3, $4, $5)', [r.id, lang, answer, str(req.body?.note, blog.helpful.noteMax) ?? null, now().toISOString()]);
      return reply.send({ ok: true });
    });

    // Staff totals (never public): answers per post.
    app.get<{ Params: { id: string } }>('/internal/v1/blog/posts/:id/helpful', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, blog.roles.write);
      if (!staff) return reply;
      const rows = await db.query<{ answer: string; n: string }>('SELECT answer, count(*)::text AS n FROM blog_helpful WHERE post_id = $1 GROUP BY answer', [req.params.id]);
      return reply.send({ ok: true, totals: Object.fromEntries(rows.map((x) => [x.answer, Number(x.n)])) });
    });
  };
}
