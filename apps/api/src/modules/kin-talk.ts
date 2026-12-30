import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { coverOf, coversOf, markWords, wordsRefused, type Cover } from '../public-words';
import { isId, newId } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { deliveryFor, type KeepUpSetting } from '@yuhshi/registers/keepup';
import { kin as K } from '@yuhshi/registers/kin';
import { thingStart } from '@yuhshi/registers/push';
import { requireUser } from '../auth';
import { readLang, sayIn, type Words } from '../market/words';
import { fail, type AppContext } from '../server';
import { requireStaffRole } from '../staff';
import { openKinGroup } from './kin';
import { notify } from './notifications';
import { offPlatformWords, people } from './posts';
import { blockedWith, cleanText } from './spaces';

/**
 * Talking in a YuhKin (registers/kin.v1.json replies and announcements): members answer a post in one thread under it,
 * and YuhShi tells a group something above its posts. Never across a block; a removed post with answers stays as
 * "Post removed", so nobody's words are lost with it. Everything is read in the reader's own language (rule 40).
 */
const R = K.replies;
const A = K.announcements;
const GONE = 'This post is not available.';
export const KIN_NO_CONTACT = 'This can’t share phone numbers, addresses, other apps or payment details. People reach you on YuhShi.';
const iso = (d: string | Date) => new Date(d).toISOString();
type Person = { userId: string; username: string | null; displayName: string | null; country: string | null };
type PostRow = { id: string; author_id: string; body: string; created_at: string | Date; gone: boolean; replies: number };
type ReplyRow = { id: string; author_id: string; body: string; created_at: string | Date; to_author: string | null };
type News = { id: string; body: string; made_by: string; decided_at: string | Date };

const person = (found: Awaited<ReturnType<typeof people>>, id: string): Person => {
  const p = found.get(id);
  return { userId: id, username: p?.username ?? null, displayName: p?.displayName ?? null, country: p?.country ?? null };
};
const newsOf = (db: Db, groupId: string, now: Date) => db.query<News>('SELECT id, body, made_by, decided_at FROM kin_announcements WHERE group_id = $1 AND approved AND until_at > $2 ORDER BY decided_at DESC, id DESC', [groupId, now.toISOString()]);

/** What someone reported is gone for them at once, before anyone looks at it. */
const reportedBy = async (db: Db, me: string) => (await db.query<{ subject_id: string }>("SELECT subject_id FROM hidden_items WHERE user_id = $1 AND subject_kind IN ('kin-post', 'kin-reply')", [me])).map((r) => r.subject_id);

/**
 * The feed as one person sees it, newest first, with how many answers each has for them. `want`: a post a notice opened,
 * there even when it is older than the page. Someone's posts and answers are not there at all across a block.
 */
async function feedRows(db: Db, me: string, groupId: string, blocked: readonly string[], want: string | null): Promise<PostRow[]> {
  const sql = (where: string) => `SELECT p.id, p.author_id, p.body, p.created_at, (p.deleted_at IS NOT NULL OR p.hidden_at IS NOT NULL) AS gone, coalesce(r.n, 0)::int AS replies
     FROM kin_posts p LEFT JOIN LATERAL (SELECT count(*) AS n FROM kin_replies k WHERE k.post_id = p.id AND k.hidden_at IS NULL AND k.author_id <> ALL($2) AND NOT (k.id = ANY($3))) r ON true
    WHERE p.group_id = $1 AND p.author_id <> ALL($2) AND NOT (p.id = ANY($3)) AND ((p.deleted_at IS NULL AND p.hidden_at IS NULL) OR r.n > 0) ${where}`;
  const reported = await reportedBy(db, me);
  const rows = await db.query<PostRow>(`${sql('')} ORDER BY p.created_at DESC, p.id DESC LIMIT $4`, [groupId, blocked, reported, K.posts.page]);
  if (want && !rows.some((r) => r.id === want)) rows.push(...(await db.query<PostRow>(sql('AND p.id = $4'), [groupId, blocked, reported, want])));
  return rows;
}
/** The words with their cover; nothing of what is gone, or held from everyone but its writer. */
function said(body: string, gone: boolean, cover: Cover | undefined, mine: boolean): { body: string; kindWords?: Cover } {
  if (gone) return { body: '' };
  const { hide, ...kind } = coverOf(cover, mine);
  return { body: hide ? '' : body, ...kind };
}
export async function kinFeed(ctx: AppContext, me: string, groupId: string, want: string | null) {
  const now = ctx.now();
  const rows = await feedRows(ctx.db, me, groupId, [...(await blockedWith(ctx.db, me))], want);
  const found = await people(ctx.db, [...new Set(rows.filter((r) => !r.gone).map((r) => r.author_id))], now);
  const covers = await coversOf(ctx.db, 'kin-post', rows.map((r) => r.id));
  return {
    posts: rows.map((r) => ({ id: r.id, author: r.gone ? null : person(found, r.author_id), ...said(r.body, r.gone, covers.get(r.id), r.author_id === me), at: iso(r.created_at), yours: r.author_id === me, removed: r.gone, replies: Number(r.replies) })),
    // YuhShi speaks here, never one of its staff: who wrote it is only in the Console.
    announcements: (await newsOf(ctx.db, groupId, now)).map((n) => ({ id: n.id, body: n.body, at: iso(n.decided_at) })),
  };
}

/** Tells one person someone answered them, as they set this YuhKin in Keep up settings: right away at the start, only while in it. */
async function tell(ctx: AppContext, g: { id: string; core: boolean; name: string | null; interest: string }, postId: string, by: string, to: string): Promise<void> {
  if (to === by || !(await ctx.db.query('SELECT 1 FROM kin_members WHERE group_id = $1 AND user_id = $2', [g.id, to])).length) return;
  const s = (await ctx.db.query<{ setting: KeepUpSetting }>("SELECT setting FROM keep_up_settings WHERE user_id = $1 AND target_kind = 'kin' AND target_id = $2", [to, g.id]))[0]?.setting ?? thingStart('kin');
  if (deliveryFor(s, 'replies', { now: ctx.now(), quietHours: false, teen: false }) !== 'now') return;
  await notify(ctx.db, { userId: to, kind: 'kin-reply', subject: postId, actorId: by, link: { kinId: g.id, postId, thing: { target: 'kin', id: g.id, name: g.core ? null : g.name, ...(g.core ? { interest: g.interest } : {}) } }, why: { because: 'thing', what: 'replies' }, where: s.where, now: ctx.now() });
}

export function kinTalkModule(ctx: AppContext) {
  const { db } = ctx;
  return async (app: FastifyInstance) => {
    /** The reader, the open group and the post, unless it is behind a block; answered here when one is missing. */
    async function at(req: FastifyRequest<{ Params: { id: string; pid?: string } }>, reply: FastifyReply) {
      const me = await requireUser(db, ctx.now(), req, reply);
      if (!me) return null;
      const g = await openKinGroup(db, req.params.id, ctx.now());
      if (!g) return (fail(reply, 'notFound', 'This group is not available.'), null);
      const blocked = await blockedWith(db, me);
      const p = req.params.pid === undefined ? null : ((await db.query<{ id: string; author_id: string; body: string; gone: boolean }>('SELECT id, author_id, body, (deleted_at IS NOT NULL OR hidden_at IS NOT NULL) AS gone FROM kin_posts WHERE id = $1 AND group_id = $2', [req.params.pid, g.id]))[0] ?? null);
      if (req.params.pid !== undefined && (!p || blocked.has(p.author_id))) return (fail(reply, 'notFound', GONE), null);
      return { me, g, p, blocked: [...blocked] };
    }
    /** The newest page of a post's answers, or the ones before one of them; in the order written. */
    async function repliesOf(me: string, postId: string, blocked: readonly string[], before: string | null): Promise<{ rows: ReplyRow[]; more: boolean }> {
      const rows = await db.query<ReplyRow>(
        `SELECT r.id, r.author_id, r.body, r.created_at, t.author_id AS to_author FROM kin_replies r LEFT JOIN kin_replies t ON t.id = r.to_id AND t.author_id <> ALL($2)
          WHERE r.post_id = $1 AND r.hidden_at IS NULL AND r.author_id <> ALL($2) AND NOT (r.id = ANY($5)) AND ($3::text IS NULL OR (r.created_at, r.id) < (SELECT created_at, id FROM kin_replies WHERE id = $3)) ORDER BY r.created_at DESC, r.id DESC LIMIT $4`,
        [postId, blocked, before, R.page + 1, await reportedBy(db, me)],
      );
      return { rows: rows.slice(0, R.page).reverse(), more: rows.length > R.page };
    }

    app.get<{ Params: { id: string; pid: string }; Querystring: { before?: string } }>('/v1/kin/:id/posts/:pid/replies', async (req, reply) => {
      const x = await at(req, reply);
      if (!x) return reply;
      const { rows, more } = await repliesOf(x.me, x.p!.id, x.blocked, isId(req.query.before, 'kinReply') ? req.query.before : null);
      const found = await people(db, [...new Set(rows.flatMap((r) => (r.to_author ? [r.author_id, r.to_author] : [r.author_id])))], ctx.now());
      const covers = await coversOf(db, 'kin-reply', rows.map((r) => r.id));
      return reply.send({ ok: true, more, replies: rows.map((r) => ({ id: r.id, author: person(found, r.author_id), replyTo: r.to_author ? person(found, r.to_author) : null, ...said(r.body, false, covers.get(r.id), r.author_id === x.me), at: iso(r.created_at), yours: r.author_id === x.me })) });
    });
    app.post<{ Params: { id: string; pid: string }; Body: { body?: unknown; to?: unknown } }>('/v1/kin/:id/posts/:pid/replies', async (req, reply) => {
      const x = await at(req, reply);
      if (!x) return reply;
      if (!(await db.query('SELECT 1 FROM kin_members WHERE group_id = $1 AND user_id = $2', [x.g.id, x.me])).length) return fail(reply, 'forbidden', 'Join the group first.');
      const body = cleanText(req.body?.body, R.max);
      if (!body || body.length > R.max) return fail(reply, 'invalid', `Write up to ${R.max} characters.`, { field: 'body' });
      if (offPlatformWords(body)) return fail(reply, 'invalid', KIN_NO_CONTACT, { field: 'body' });
      const to = isId(req.body?.to, 'kinReply') ? ((await db.query<{ id: string; author_id: string }>('SELECT id, author_id FROM kin_replies WHERE id = $1 AND post_id = $2 AND hidden_at IS NULL AND author_id <> ALL($3)', [req.body.to, x.p!.id, x.blocked]))[0] ?? null) : null;
      if (req.body?.to && !to) return fail(reply, 'notFound', 'This reply is not available any more.');
      // A removed post takes no new answers of its own; the people already talking under it may go on.
      if (x.p!.gone && !to) return fail(reply, 'notFound', GONE);
      const unkind = await wordsRefused(db, x.me, body, ctx.now());
      if (unkind) return fail(reply, 'forbidden', unkind, { field: 'body' });
      const id = newId('kinReply');
      await db.query('INSERT INTO kin_replies (id, post_id, author_id, to_id, body, created_at) VALUES ($1, $2, $3, $4, $5, $6)', [id, x.p!.id, x.me, to?.id ?? null, body, ctx.now().toISOString()]);
      // Held until a person has looked: nobody is called to it.
      if ((await markWords(db, { kind: 'kin-reply', id, userId: x.me, words: body, now: ctx.now() }))?.state === 'held') return reply.send({ ok: true, id });
      for (const who of new Set([...(x.p!.gone ? [] : [x.p!.author_id]), ...(to ? [to.author_id] : [])])) await tell(ctx, x.g, x.p!.id, x.me, who);
      return reply.send({ ok: true, id });
    });
    app.post<{ Params: { id: string; pid: string; rid: string } }>('/v1/kin/:id/posts/:pid/replies/:rid/delete', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      if (!me) return reply;
      const done = await db.query('DELETE FROM kin_replies WHERE id = $1 AND post_id = $2 AND author_id = $3 RETURNING id', [req.params.rid, req.params.pid, me]);
      if (!done.length) return fail(reply, 'notFound', 'You can delete only your own replies.');
      await db.query('DELETE FROM shop_translations WHERE text_id = $1', [req.params.rid]);
      return reply.send({ ok: true });
    });
    // In the reader's language: what is on the page, or one post's answers.
    const translated = async (reply: FastifyReply, me: string, to: unknown, words: Words[]) => {
      const lang = readLang(to);
      if (!lang) return fail(reply, 'invalid', 'Say which language to show.');
      const out = [];
      for (let i = 0; i < words.length; i += 40) out.push(...(await sayIn(ctx, me, lang, words.slice(i, i + 40))));
      return reply.send({ ok: true, said: out });
    };
    const words = (id: string, owner: string, body: string): Words => ({ id, kind: 'kin-posts', owner, texts: { words: body } });
    app.post<{ Params: { id: string }; Body: { to?: unknown } }>('/v1/kin/:id/translate', async (req, reply) => {
      const x = await at(req, reply);
      if (!x) return reply;
      const all = (await feedRows(db, x.me, x.g.id, x.blocked, null)).filter((r) => !r.gone);
      const covers = await coversOf(db, 'kin-post', all.map((r) => r.id));
      const rows = all.filter((r) => !coverOf(covers.get(r.id), r.author_id === x.me).hide);
      return translated(reply, x.me, req.body?.to, [...(await newsOf(db, x.g.id, ctx.now())).map((n) => words(n.id, n.made_by, n.body)), ...rows.map((r) => words(r.id, r.author_id, r.body))]);
    });
    app.post<{ Params: { id: string; pid: string }; Body: { to?: unknown } }>('/v1/kin/:id/posts/:pid/translate', async (req, reply) => {
      const x = await at(req, reply);
      if (!x) return reply;
      // The post too: one a notice opened can be older than the page.
      const held = await coversOf(db, 'kin-post', [x.p!.id]);
      const rows = (await repliesOf(x.me, x.p!.id, x.blocked, null)).rows;
      const covers = await coversOf(db, 'kin-reply', rows.map((r) => r.id));
      const post = x.p!.gone || coverOf(held.get(x.p!.id), x.p!.author_id === x.me).hide ? [] : [words(x.p!.id, x.p!.author_id, x.p!.body)];
      return translated(reply, x.me, req.body?.to, [...post, ...rows.filter((r) => !coverOf(covers.get(r.id), r.author_id === x.me).hide).map((r) => words(r.id, r.author_id, r.body))]);
    });

    // Staff: the content team writes what YuhShi announces, someone else of it approves; the safety team hides a reply.
    type Staff = News & { group_id: string; days: number; made_at: string | Date; until_at: string | Date | null; approved: boolean | null; interest: string; core: boolean; name: string | null };
    app.get('/internal/v1/kin/announcements', async (req, reply) => {
      const me = await requireStaffRole(ctx, req, reply, 'content');
      if (!me) return reply;
      // The core groups are there from the first look, this one too.
      await openKinGroup(db, '', ctx.now());
      const rows = await db.query<Staff>('SELECT a.*, g.interest, g.core, g.name FROM kin_announcements a JOIN kin_groups g ON g.id = a.group_id WHERE a.approved IS NULL OR (a.approved AND a.until_at > $1) ORDER BY a.approved NULLS FIRST, a.made_at', [ctx.now().toISOString()]);
      const groups = await db.query<{ id: string; interest: string; core: boolean; name: string | null }>('SELECT id, interest, core, name FROM kin_groups WHERE approved_at IS NOT NULL AND removed_at IS NULL ORDER BY core DESC, name');
      const by = await people(db, [...new Set(rows.map((r) => r.made_by))], ctx.now());
      return reply.send({ ok: true, groups, items: rows.map((r) => ({ id: r.id, group: { id: r.group_id, interest: r.interest, core: r.core, name: r.name }, words: r.body, days: r.days, by: by.get(r.made_by)?.username ?? null, yours: r.made_by === me, at: iso(r.made_at), open: r.approved === true, until: r.until_at ? iso(r.until_at) : null })) });
    });
    app.post<{ Body: { group?: unknown; words?: unknown; days?: unknown } }>('/internal/v1/kin/announcements', async (req, reply) => {
      const me = await requireStaffRole(ctx, req, reply, 'content');
      if (!me) return reply;
      const g = typeof req.body?.group === 'string' ? await openKinGroup(db, req.body.group, ctx.now()) : null;
      if (!g) return fail(reply, 'invalid', 'Choose the group.', { field: 'group' });
      const body = cleanText(req.body?.words, A.max);
      if (!body || body.length > A.max) return fail(reply, 'invalid', `Write up to ${A.max} characters.`, { field: 'words' });
      const days = Number(req.body?.days);
      if (!A.days.includes(days)) return fail(reply, 'invalid', 'Choose how long it shows.', { field: 'days' });
      const id = newId('kinNews');
      await db.query('INSERT INTO kin_announcements (id, group_id, body, days, made_by, made_at) VALUES ($1, $2, $3, $4, $5, $6)', [id, g.id, body, days, me, ctx.now().toISOString()]);
      return reply.send({ ok: true, id });
    });
    app.post<{ Params: { id: string }; Body: { do?: unknown } }>('/internal/v1/kin/announcements/:id', async (req, reply) => {
      const me = await requireStaffRole(ctx, req, reply, 'content');
      if (!me) return reply;
      const now = ctx.now();
      return db.transaction(async (tx) => {
        const a = (await tx.query<Staff & { group_id: string }>('SELECT * FROM kin_announcements WHERE id = $1 FOR UPDATE', [req.params.id]))[0];
        if (!a) return fail(reply, 'notFound', 'There is no such announcement.');
        if (req.body?.do === 'end') {
          // Taken down at once by any of them, its writer too; one still waiting is taken back the same way.
          if (a.approved === null) await tx.query('DELETE FROM kin_announcements WHERE id = $1', [a.id]);
          else await tx.query('UPDATE kin_announcements SET until_at = least(until_at, $2) WHERE id = $1', [a.id, now.toISOString()]);
          return reply.send({ ok: true });
        }
        if (req.body?.do !== 'approve') return fail(reply, 'invalid', 'Approve it or take it down.');
        if (a.approved !== null) return fail(reply, 'conflict', 'This one is already answered.');
        if (a.made_by === me) return fail(reply, 'forbidden', 'Someone else approves what you wrote.');
        await tx.query('SELECT 1 FROM kin_groups WHERE id = $1 FOR UPDATE', [a.group_id]);
        if ((await newsOf(tx, a.group_id, now)).length >= A.openPerGroup) return fail(reply, 'conflict', `A group shows at most ${A.openPerGroup} at a time. Take one down first.`);
        await tx.query('UPDATE kin_announcements SET approved = true, decided_by = $2, decided_at = $3, until_at = $4 WHERE id = $1', [a.id, me, now.toISOString(), new Date(now.getTime() + a.days * 86_400_000).toISOString()]);
        return reply.send({ ok: true });
      });
    });
    app.post<{ Params: { rid: string } }>('/internal/v1/kin/replies/:rid/hide', async (req, reply) => {
      const me = await requireStaffRole(ctx, req, reply, 'safety');
      if (!me) return reply;
      const done = await db.query('UPDATE kin_replies SET hidden_at = $2, hidden_by = $3 WHERE id = $1 AND hidden_at IS NULL RETURNING id', [req.params.rid, ctx.now().toISOString(), me]);
      if (!done.length) return fail(reply, 'notFound', 'There is no such reply, or it is already hidden.');
      return reply.send({ ok: true });
    });
  };
}
