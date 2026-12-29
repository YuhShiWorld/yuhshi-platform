import type { FastifyInstance } from 'fastify';
import type { Db } from '@yuhshi/db';
import { findMatches, foldForSearch, SEARCH_WORDS_FROM } from '@yuhshi/registers/find';
import { requireUser } from '../auth';
import { fail, type AppContext } from '../server';
import { keptForKeepUps, notHidden } from '../profile-mode';
import { keepUpsOnly, people, type Post } from './posts';
import { findPosts } from './blog';
import { linkable } from './links';
import { findThings, thingWords, THING_KINDS } from '../search-things';

/**
 * Search for people and videos (claude/build-split-m1-m5.md, M1 list 3). The one search rule decides what matches and in
 * what order (`findMatches`): the start of a word, never the middle, never a popularity order.
 * - Nobody blocked either way is ever found, and nothing says so.
 * - A video is found only by someone who may watch it now; YuhYarns never are (they are gone after a day).
 * - People are found by the name others see and their username, never by their real name, email, phone or country.
 * - "People can find me by name" (owner, 2026-12-24), on at the start: off means only the whole @username finds them.
 * - What was typed comes in the body, is never logged and never kept.
 */
const SHOWN = 20;
/** Read for one search before the rule picks and orders: more people than this share a start only with very short words. */
const READ = 300;
const PER_MINUTE = 90;
const MAX_WORDS = 12;
const TERM = 48;

const wordsOf = (text: string) => foldForSearch(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/** The start of every word of these texts, with the words after it, as `findMatches` compares them. */
export function searchTerms(texts: readonly (string | null | undefined)[]): string[] {
  const out = new Set<string>();
  for (const t of texts) {
    const words = wordsOf(t ?? '').slice(0, MAX_WORDS);
    words.forEach((_, i) => out.add(words.slice(i).join(' ').slice(0, TERM)));
  }
  return [...out];
}

/** Reads the words that changed since last time. Before each search, so a new name is found at once, and every minute. */
export async function readWaiting(db: Db, most: number): Promise<number> {
  return db.transaction(async (tx) => {
    const list = await tx.query<{ kind: string; id: string }>('DELETE FROM search_waiting WHERE (kind, id) IN (SELECT kind, id FROM search_waiting LIMIT $1 FOR UPDATE SKIP LOCKED) RETURNING kind, id', [most]);
    if (!list.length) return 0;
    const ids = (k: string) => list.filter((x) => x.kind === k).map((x) => x.id);
    const texts = new Map<string, { kind: string; texts: (string | null)[] }>();
    for (const u of await tx.query<{ id: string; display_name: string | null; script: string | null; name: string | null }>("SELECT u.id, u.display_name, u.display_name_script AS script, n.name FROM users u LEFT JOIN usernames n ON n.owner_id = u.id AND n.status = 'current' WHERE u.id = ANY($1)", [ids('person')])) texts.set(u.id, { kind: 'person', texts: [u.display_name, u.script, u.name] });
    for (const v of await tx.query<{ id: string; title: string | null; topic: string | null; hashtags: string[] | null }>("SELECT id, title, topic, hashtags FROM video_posts WHERE id = ANY($1) AND status = 'posted' AND format <> 'yarns'", [ids('video')])) texts.set(v.id, { kind: 'video', texts: [v.title, v.topic, ...(v.hashtags ?? [])] });
    for (const t of await tx.query<{ video_id: string; title: string | null }>('SELECT video_id, title FROM video_translations WHERE video_id = ANY($1)', [ids('video')])) texts.get(t.video_id)?.texts.push(t.title);
    for (const k of THING_KINDS) for (const t of await thingWords(tx as unknown as Db, k, ids(k))) texts.set(`${k}:${t.id}`, { kind: k, texts: t.texts });
    for (const k of ['person', 'video', ...THING_KINDS]) await tx.query('DELETE FROM search_terms WHERE kind = $1 AND id = ANY($2)', [k, ids(k)]);
    const rows = [...texts].flatMap(([id, x]) => searchTerms(x.texts).map((term) => ({ kind: x.kind, id: id.includes(':') ? id.slice(id.indexOf(':') + 1) : id, term })));
    if (rows.length) await tx.query('INSERT INTO search_terms (kind, id, term) SELECT * FROM unnest($1::text[], $2::text[], $3::text[]) ON CONFLICT DO NOTHING', [rows.map((r) => r.kind), rows.map((r) => r.id), rows.map((r) => r.term)]);
    return list.length;
  });
}
export async function sweepSearch(ctx: AppContext): Promise<void> {
  for (let i = 0; i < 20 && (await readWaiting(ctx.db, 1000)) === 1000; i++);
}

/** Someone reading out every name one search at a time is slowed down. In this copy's memory only. */
const asked = new Map<string, number[]>();
function tooMany(userId: string, now: number): boolean {
  const lately = (asked.get(userId) ?? []).filter((t) => now - t < 60_000);
  if (lately.length < PER_MINUTE) lately.push(now);
  else return true;
  if (asked.size > 20_000) asked.clear();
  asked.set(userId, lately);
  return false;
}
export const resetSearchMemory = () => asked.clear();

export function searchModule(ctx: AppContext) {
  const db = ctx.db;
  return async (app: FastifyInstance) => {
    app.get('/v1/me/findable', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      if (!me) return reply;
      return reply.send({ ok: true, on: (await db.query<{ findable: boolean }>('SELECT findable FROM users WHERE id = $1', [me]))[0]?.findable !== false });
    });
    app.post<{ Body: { on?: unknown } }>('/v1/me/findable', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      if (!me) return reply;
      if (typeof req.body?.on !== 'boolean') return fail(reply, 'invalid', 'Choose on or off.');
      await db.query('UPDATE users SET findable = $2 WHERE id = $1', [me, req.body.on]);
      return reply.send({ ok: true, on: req.body.on });
    });

    app.post<{ Body: { words?: unknown; lang?: unknown } }>('/v1/search', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      if (!me) return reply;
      const typed = typeof req.body?.words === 'string' ? req.body.words.trim().slice(0, 80) : '';
      const q = wordsOf(typed).join(' ').slice(0, TERM);
      if (q.length < SEARCH_WORDS_FROM) return reply.send({ ok: true, people: [], videos: [], things: [], more: { people: false, videos: false, things: [] } });
      if (tooMany(me, ctx.now().getTime())) return fail(reply, 'rateLimited', 'That is a lot of searches in a short time. Wait a moment, then try again.', { retryAfter: 60 });
      await readWaiting(db, 200);
      const start = `${q}%`;

      // People: finished signing up and age-checked, so names made only to look like someone don't fill the list. The
      // people you keep up with come first inside each step, then by name.
      const found = await db.query<{ id: string; keep: boolean }>(
        `SELECT u.id, EXISTS (SELECT 1 FROM keep_up k WHERE k.user_id = $1 AND k.creator_id = u.id) AS keep
           FROM users u JOIN usernames n ON n.owner_id = u.id AND n.status = 'current'
          WHERE u.id IN (SELECT id FROM search_terms WHERE kind = 'person' AND term LIKE $2)
            AND u.id <> $1 AND u.age_checked_at IS NOT NULL AND u.findable AND ${notHidden('u.id')}
            AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = $1 AND b.blocked_id = u.id) OR (b.blocker_id = u.id AND b.blocked_id = $1))
          ORDER BY keep DESC, lower(coalesce(u.display_name, n.name)), u.id LIMIT ${READ}`,
        [me, start],
      );
      const keep = new Map(found.map((r) => [r.id, r.keep]));
      // A whole @username typed always finds its person, the old name of someone who changed it too.
      const whole = /^@?[a-z0-9._]{2,30}$/i.test(typed) ? Object.values(await linkable(db, me, [`@${typed.replace(/^@/, '')}`]))[0] : undefined;
      const exact = whole ? (await db.query<{ owner_id: string }>("SELECT owner_id FROM usernames WHERE name = $1 AND status = 'current' AND owner_id <> $2", [whole, me]))[0]?.owner_id : undefined;
      const who = await people(db, [...new Set([...found.map((r) => r.id), ...(exact ? [exact] : [])])], ctx.now());
      if (exact && !keep.has(exact)) keep.set(exact, (await db.query('SELECT 1 FROM keep_up WHERE user_id = $1 AND creator_id = $2', [me, exact])).length > 0);
      const matched = findMatches(found.map((r) => who.get(r.id)!), q, { name: (p) => p.displayName ?? p.username ?? '', also: (p) => [p.username, p.nameScript] });
      const persons = exact ? [who.get(exact)!, ...matched.filter((p) => p.userId !== exact)] : matched;

      // Videos: newest first inside each step, only those this person may watch now.
      const rows = await db.query<Post>(
        `SELECT v.* FROM video_posts v
          WHERE v.id IN (SELECT id FROM search_terms WHERE kind = 'video' AND term LIKE $2)
            AND v.status = 'posted' AND v.format <> 'yarns' AND v.visibility IN ('everyone', 'connected') AND v.owner_id <> $1
            AND NOT ($1 = ANY(v.except_ids))
            AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = $1 AND b.blocked_id = v.owner_id) OR (b.blocker_id = v.owner_id AND b.blocked_id = $1))
            AND NOT EXISTS (SELECT 1 FROM video_hidden h WHERE h.user_id = $1 AND h.target = v.id)
          ORDER BY v.posted_at DESC, v.id LIMIT ${READ}`,
        [me, start],
      );
      const close = new Map<string, boolean>();
      const mayWatch: Post[] = [];
      for (const v of rows) {
        if (v.visibility === 'connected') {
          if (!close.has(v.owner_id)) close.set(v.owner_id, await keepUpsOnly(db, me, v.owner_id));
          if (!close.get(v.owner_id) && !(await keptForKeepUps(db, me, v.id, v.owner_id))) continue;
        }
        mayWatch.push(v);
      }
      const other = new Map<string, string[]>();
      for (const t of await db.query<{ video_id: string; title: string | null }>('SELECT video_id, title FROM video_translations WHERE video_id = ANY($1)', [mayWatch.map((v) => v.id)])) if (t.title) other.set(t.video_id, [...(other.get(t.video_id) ?? []), t.title]);
      const videos = findMatches(mayWatch, q, { name: (v) => v.title ?? '', also: (v) => [...(other.get(v.id) ?? []), v.topic, ...(v.hashtags ?? [])] });
      const makers = await people(db, [...new Set(videos.slice(0, SHOWN).map((v) => v.owner_id))], ctx.now());
      const rest = await findThings(ctx, me, q, SHOWN, READ);
      const home = (await db.query<{ country: string | null }>('SELECT country FROM users WHERE id = $1', [me]))[0]?.country ?? null;
      const blog = await findPosts(ctx, home, q, typeof req.body.lang === 'string' && /^[a-z]{2,3}$/.test(req.body.lang) ? req.body.lang : null, SHOWN);
      return reply.send({
        ok: true,
        things: [...rest.things, ...blog.posts.map((p) => ({ kind: 'post' as const, id: p.slug, name: p.title, by: null, place: null, at: p.at }))],
        people: persons.slice(0, SHOWN).map((p) => ({ userId: p.userId, username: p.username, displayName: p.displayName, nameScript: p.nameScript, country: p.country, keepingUp: keep.get(p.userId) === true })),
        videos: videos.slice(0, SHOWN).map((v) => ({ id: v.id, format: v.format, title: v.title, topic: v.topic ?? null, hashtags: v.hashtags ?? [], seconds: Math.round(Number(v.seconds)), wide: v.width > v.height, country: v.country, by: makers.get(v.owner_id)?.displayName ?? makers.get(v.owner_id)?.username ?? null })),
        more: { people: persons.length > SHOWN, videos: videos.length > SHOWN, things: [...rest.more, ...(blog.more ? ['post' as const] : [])] },
      });
    });
  };
}
