import { modeOf, notHidden } from '../profile-mode';
import type { FastifyInstance } from 'fastify';
import type { Db } from '@yuhshi/db';
import { formatsOf, isCode, itemPath, links as L, type ItemKind } from '@yuhshi/registers/links';
import { mentionsIn } from '@yuhshi/registers/video';
import { requireUser } from '../auth';
import { fail, type AppContext } from '../server';
import { publicDrop } from './drops';
import { people, postFor, thumbnailFile, type Post } from './posts';

/**
 * Tappable @mentions and the web address system (owner, 2026-12-09; registers/addresses.v1.json items).
 * An @username links only when it finds a person who hasn't blocked the viewer (and whom the viewer hasn't blocked);
 * a recent old handle still finds the right person. Public lookups give only what is already public.
 */

/** The @handles in these words that open a profile for this viewer, each mapped to the person's current username. */
export async function linkable(db: Db, viewerId: string, texts: readonly (string | null | undefined)[]): Promise<Record<string, string>> {
  const names = [...new Set(texts.flatMap((t) => (t ? mentionsIn(t) : [])))];
  if (!names.length) return {};
  const rows = await db.query<{ name: string; current: string | null }>(
    `SELECT n.name, c.name AS current FROM usernames n
       JOIN usernames c ON c.owner_id = n.owner_id AND c.status = 'current'
      WHERE lower(n.name) = ANY($2)
        AND ${notHidden('n.owner_id')}
        AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = $1 AND b.blocked_id = n.owner_id) OR (b.blocker_id = n.owner_id AND b.blocked_id = $1))`,
    [viewerId, names],
  );
  return Object.fromEntries(rows.filter((r) => r.current).map((r) => [r.name.toLowerCase(), r.current!]));
}


/**
 * Whether a shared link may carry a picture from the video (owner, 2026-12-30): only one posted to everyone that is its
 * creator's alone. A YuhYarn is gone after a day, while other apps keep a link's picture; in a video from a call or a
 * YuhDuet someone else is seen too. Those show words only.
 */
const pictured = (v: Pick<Post, 'format' | 'status' | 'visibility' | 'source'>) => v.status === 'posted' && v.visibility === 'everyone' && ['glints', 'sagas'].includes(v.format) && !v.source;

export function linksModule(ctx: AppContext) {
  return async (app: FastifyInstance) => {
    // A person from an @username (old handles too): never someone blocked either way.
    app.get<{ Params: { name: string } }>('/v1/people/by-username/:name', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const found = await linkable(ctx.db, userId, [`@${req.params.name.replace(/^@/, '')}`]);
      const current = Object.values(found)[0];
      if (!current) return fail(reply, 'notFound', 'There is nobody here with that name.');
      const owner = (await ctx.db.query<{ owner_id: string }>("SELECT owner_id FROM usernames WHERE name = $1 AND status = 'current'", [current]))[0]!.owner_id;
      const who = (await people(ctx.db, [owner], ctx.now())).get(owner) ?? null;
      const keepingUp = (await ctx.db.query('SELECT 1 FROM keep_up WHERE user_id = $1 AND creator_id = $2', [userId, owner])).length > 0;
      return reply.send({ ok: true, person: who, keepingUp, self: owner === userId });
    });

    // Public: what a shared link may show (the site builds the page and its link preview from this only).
    // Public: a YuhPub's page. Only the title and who is live, never a picture, a number or a word of the chat. Once it is
    // over it says so for a day, then the address is gone.
    app.get<{ Params: { code: string } }>('/v1/public/items/live/:code', async (req, reply) => {
      const code = req.params.code.toLowerCase();
      const s = isCode(code) ? (await ctx.db.query<{ host_id: string; title: string | null; audience: string; started_at: string | Date; ended_at: string | Date | null }>('SELECT host_id, title, audience, started_at, ended_at FROM pub_streams WHERE code = $1', [code]))[0] : undefined;
      if (!s || s.audience !== 'public') return fail(reply, 'notFound', 'There is nothing here.');
      const over = s.ended_at ? ctx.now().getTime() - new Date(s.ended_at).getTime() : null;
      if (over !== null && over > (L.kinds.find((k) => k.id === 'live') as { goneAfterHours: number }).goneAfterHours * 3_600_000) return reply.status(410).send({ ok: false, code: 'gone', message: 'This was removed.' });
      const who = (await people(ctx.db, [s.host_id], ctx.now())).get(s.host_id);
      return reply.header('cache-control', 'no-store').send({ ok: true, kind: 'live', code, private: false, title: s.title, creator: who ? { displayName: who.displayName, username: who.username } : null, ended: over !== null, index: false, canonical: itemPath('live', { code }) });
    });

    app.get<{ Params: { kind: string; code: string } }>('/v1/public/items/:kind/:code/still', async (req, reply) => {
      const code = req.params.code.toLowerCase();
      const id = formatsOf(req.params.kind).length && isCode(code) ? (await ctx.db.query<{ id: string }>('SELECT id FROM video_posts WHERE code = $1', [code]))[0]?.id : undefined;
      const v = id ? await postFor(ctx.db, id) : null;
      const file = v && formatsOf(req.params.kind).includes(v.format) && pictured(v) ? await thumbnailFile(ctx, v, null, 1280) : null;
      if (!file) return fail(reply, 'notFound', 'There is nothing here.');
      return reply.header('content-type', file.contentType).header('cache-control', 'no-store').header('x-content-type-options', 'nosniff').header('x-robots-tag', 'noimageindex').send(Buffer.from(file.bytes));
    });

    app.get<{ Params: { kind: string; code: string } }>('/v1/public/items/:kind/:code', async (req, reply) => {
      const kind = req.params.kind as ItemKind;
      const formats = formatsOf(kind);
      const code = req.params.code.toLowerCase();
      // A whole call kept as a drop: a YuhSet or G-YuhSet, or a dropped YuhHop or YuhPub.
      const d = (kind === 'set' || kind === 'drop') && isCode(code) ? await publicDrop(ctx, code) : null;
      if (d?.gone) return reply.status(410).send({ ok: false, code: 'gone', message: 'This was removed.' });
      if (d) return reply.header('cache-control', 'no-store').send(d.private ? { ok: true, kind, code, private: true, canonical: d.path } : { ok: true, kind, code, private: false, from: d.from, title: d.title, creator: d.starter, index: false, canonical: d.path });
      if (!formats.length || !isCode(code)) return fail(reply, 'notFound', 'There is nothing here.');
      const v = (await ctx.db.query<{ id: string; owner_id: string; status: string; visibility: Post['visibility']; title: string | null; format: string; posted_at: string | Date | null; searchable: boolean; except_ids: string[]; paid_by: string | null; source: NonNullable<Post['source']> | null; width: number; height: number }>('SELECT id, owner_id, status, visibility, title, format, posted_at, searchable, except_ids, paid_by, source, width, height FROM video_posts WHERE code = $1', [code]))[0];
      if (!v || !formats.includes(v.format)) return fail(reply, 'notFound', 'There is nothing here.');
      // Removed answers 410 Gone so search engines drop it quickly; a YuhYarn is gone after 24 hours.
      const yarnGone = v.format === 'yarns' && v.posted_at && ctx.now().getTime() - new Date(v.posted_at).getTime() > (L.kinds.find((k) => k.id === 'yarn') as { goneAfterHours: number }).goneAfterHours * 3_600_000;
      if (['deleted', 'removed'].includes(v.status) || yarnGone) return reply.status(410).send({ ok: false, code: 'gone', message: 'This was removed.' });
      // Anything not posted to Everyone stays private: a link only opens it inside the app, for people allowed to see it.
      if (v.status !== 'posted' || v.visibility !== 'everyone') return reply.send({ ok: true, kind, code, private: true, canonical: itemPath(kind, { code }) });
      const who = (await people(ctx.db, [v.owner_id], ctx.now())).get(v.owner_id);
      return reply.send({
        ok: true,
        kind,
        code,
        private: false,
        title: v.title,
        format: v.format,
        // For the link's picture: the creator's flag, and a frame of the video where it may show one.
        ...(who?.country ? { flag: who.country } : {}),
        ...(pictured(v) ? { still: { wide: Number(v.width) > Number(v.height) } } : {}),
        ...(v.paid_by ? { paidBy: v.paid_by } : {}),
        creator: who ? { displayName: who.displayName, username: who.username } : null,
        // Hidden from search unless the creator turns it on; videos stay noindex by default (rule 15).
        index: v.searchable && !(L.search.alwaysNoindex as readonly string[]).includes(kind),
        canonical: itemPath(kind, { code }),
      });
    });

    // Public: a profile address (yuhshi.com/@username). Old handles answer with the current one so the site redirects.
    app.get<{ Params: { name: string } }>('/v1/public/people/:name', async (req, reply) => {
      const name = req.params.name.replace(/^@/, '').toLowerCase();
      const row = (await ctx.db.query<{ owner_id: string; status: string }>('SELECT owner_id, status FROM usernames WHERE lower(name) = $1', [name]))[0];
      if (!row) return fail(reply, 'notFound', 'There is nobody here with that name.');
      const current = (await ctx.db.query<{ name: string }>("SELECT name FROM usernames WHERE owner_id = $1 AND status = 'current'", [row.owner_id]))[0]?.name;
      if (!current) return fail(reply, 'notFound', 'There is nobody here with that name.');
      // Private, unlisted for a while, or hidden: the page is closed, and it reads the same as a name nobody has.
      const m = await modeOf(ctx.db, row.owner_id, ctx.now());
      if (m.private || m.now === 'hidden') return fail(reply, 'notFound', 'There is nobody here with that name.');
      if (current.toLowerCase() !== name) return reply.send({ ok: true, moved: current });
      const who = (await people(ctx.db, [row.owner_id], ctx.now())).get(row.owner_id);
      // Only the name people see and the username: never the real name, country or anything private.
      return reply.send({ ok: true, displayName: who?.displayName ?? null, username: current, index: L.people.index });
    });
  };
}
