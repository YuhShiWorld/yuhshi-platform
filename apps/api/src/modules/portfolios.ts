import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { isId, newId } from '@yuhshi/contracts';
import { ORIGIN, reportReason, safety } from '@yuhshi/registers';
import { PORTFOLIO_AUDIENCES, PORTFOLIO_THINGS, pieceProblem, portfolioPath, portfolios as R, type PieceDraft, type PortfolioAudience, type PortfolioThing } from '@yuhshi/registers/portfolios';
import { work } from '@yuhshi/registers/work';
import { sizeFor } from '@yuhshi/scan';
import { thingOf } from '../ads';
import { requireSession } from '../auth';
import { readLang, sayIn } from '../market/words';
import { addPiecePicture, dropPictures, mayOpen, picturesOf, piecesOf, portfolioOf, shownPieces, thingFor, type Piece, type PiecePicture, type Portfolio } from '../portfolios';
import { fail, type AppContext } from '../server';
import { requireStaffRole } from '../staff';
import { notify } from './notifications';
import { offPlatform, people } from './posts';
import { blockedWith, cleanText } from './spaces';

/**
 * Portfolios (registers/portfolios.v1.json): a page of someone's best work. Its owner makes every piece; nobody else sees
 * it until they say who may. Words pass the same checks as elsewhere, pictures YuhShi's own scan, and people can report a
 * piece, which a person at YuhShi then looks at.
 */
const ROLE = 'content';
const NOTHING = 'This portfolio isn’t here.';
const CONTACT = 'A portfolio can’t share phone numbers, addresses, other apps, links or payment details. People reach you on YuhShi.';
const KINDS = new Set(work.categories.map((c) => c.id));
const iso = (d: string | Date | null) => (d ? new Date(d).toISOString() : null);
type Body = Record<string, unknown>;

export function portfoliosModule(ctx: AppContext) {
  const { db } = ctx;
  return async (app: FastifyInstance) => {
    async function who(req: FastifyRequest, reply: FastifyReply) {
      const s = await requireSession(db, ctx.now(), req, reply);
      return s ? ((await db.query<{ id: string; age_checked_at: string | Date | null }>('SELECT id, age_checked_at FROM users WHERE id = $1', [s.userId]))[0] ?? null) : null;
    }
    /** Someone making theirs: an age-checked adult. */
    async function maker(req: FastifyRequest, reply: FastifyReply) {
      const m = await who(req, reply);
      if (!m) return null;
      if (!m.age_checked_at) return fail(reply, 'ageCheckNeeded', 'Check your age first. Portfolios are for adults.'), null;
      return m;
    }
    const nameOf = async (userId: string) => (await db.query<{ name: string }>("SELECT name FROM usernames WHERE owner_id = $1 AND status = 'current'", [userId]))[0]?.name ?? null;

    // ---- Your own ----

    async function mine(m: { id: string; age_checked_at: string | Date | null }) {
      const p = await portfolioOf(db, m.id);
      const rows = await piecesOf(db, m.id);
      const pics = await picturesOf(db, rows.map((r) => r.id));
      const name = await nameOf(m.id);
      const pieces = [];
      for (const r of rows) {
        const thing = r.thing_kind && r.thing_id ? await thingOf(db, r.thing_kind, r.thing_id, ctx.now()) : null;
        const pictures = r.pictures.map((id) => pics.find((x) => x.id === id)).filter((x): x is PiecePicture => !!x);
        pieces.push({
          id: r.id, title: r.title, about: r.about, part: r.part, year: r.year, off: r.off_reason,
          pictures: pictures.map((x) => ({ id: x.id, width: x.width, height: x.height, shown: x.status === 'shown' })),
          thing: r.thing_kind ? { kind: r.thing_kind, id: r.thing_id, title: thing?.title ?? '', open: Boolean(thing?.live && thing.owner === m.id) } : null,
          // What others would find: a picture that passed, or something that is open.
          shown: !r.off_reason && (pictures.some((x) => x.status === 'shown') || Boolean(thing?.live && thing.owner === m.id)),
        });
      }
      return {
        ok: true, ageChecked: Boolean(m.age_checked_at),
        portfolio: { line: p?.line ?? '', about: p?.about ?? '', kinds: p?.kinds ?? [], audience: p?.audience ?? 'me', onSite: p?.on_site ?? false, wordsOff: p?.words_off ?? null, link: p && name && p.on_site && p.audience === 'everyone' ? `${ORIGIN}${portfolioPath(name)}` : null },
        pieces,
      };
    }
    app.get('/v1/portfolios/mine', async (req, reply) => {
      const m = await who(req, reply);
      return m ? reply.send(await mine(m)) : reply;
    });
    app.put<{ Body: Body }>('/v1/portfolios/mine', async (req, reply) => {
      const m = await maker(req, reply);
      if (!m) return reply;
      const b = req.body ?? {};
      const was = await portfolioOf(db, m.id);
      const line = 'line' in b ? cleanText(b.line, R.words.lineMax + 1).replace(/\s+/g, ' ') : (was?.line ?? '');
      const about = 'about' in b ? cleanText(b.about, R.words.aboutMax + 1) : (was?.about ?? '');
      if ([...line].length > R.words.lineMax) return fail(reply, 'invalid', `Keep it under ${R.words.lineMax} characters.`, { field: 'line' });
      if ([...about].length > R.words.aboutMax) return fail(reply, 'invalid', `Keep it under ${R.words.aboutMax} characters.`, { field: 'about' });
      if (offPlatform(line)) return fail(reply, 'invalid', CONTACT, { field: 'line' });
      if (offPlatform(about)) return fail(reply, 'invalid', CONTACT, { field: 'about' });
      const kinds = 'kinds' in b ? (Array.isArray(b.kinds) ? [...new Set(b.kinds)] : null) : (was?.kinds ?? []);
      if (!kinds || kinds.length > R.kindsMax || !kinds.every((k) => KINDS.has(k as string))) return fail(reply, 'invalid', `Choose up to ${R.kindsMax} kinds of work.`, { field: 'kinds' });
      const audience = 'audience' in b ? b.audience : (was?.audience ?? 'me');
      if (!PORTFOLIO_AUDIENCES.includes(audience as PortfolioAudience)) return fail(reply, 'invalid', 'Choose who can see it.', { field: 'audience' });
      if ('onSite' in b && typeof b.onSite !== 'boolean') return fail(reply, 'invalid', 'Say on or off.', { field: 'onSite' });
      if (b.onSite === true && audience !== 'everyone') return fail(reply, 'conflict', 'Let everyone on YuhShi see it first.', { field: 'onSite' });
      // Fewer people may see it: it leaves yuhshi.com with that, and comes back only when its owner says so again.
      const onSite = audience === 'everyone' && ('onSite' in b ? (b.onSite as boolean) : (was?.on_site ?? false));
      const at = ctx.now().toISOString();
      const changed = line !== was?.line || about !== was?.about;
      await db.query(
        `INSERT INTO portfolios (user_id, line, about, kinds, audience, on_site, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $7)
         ON CONFLICT (user_id) DO UPDATE SET line = $2, about = $3, kinds = $4, audience = $5, on_site = $6, words_off = CASE WHEN $8 THEN NULL ELSE portfolios.words_off END, updated_at = $7`,
        [m.id, line, about, kinds, audience, onSite, at, changed],
      );
      return reply.send(await mine(m));
    });

    /** Things of theirs that everyone can open and that aren't in it yet. */
    app.get('/v1/portfolios/things', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const q = (sql: string) => db.query<{ id: string }>(`${sql} LIMIT 60`, [m.id]);
      const from: Record<PortfolioThing, Promise<Array<{ id: string }>>> = {
        video: q("SELECT id FROM video_posts WHERE owner_id = $1 AND status = 'posted' AND visibility = 'everyone' AND format IN ('glints', 'sagas') ORDER BY posted_at DESC"),
        listing: q('SELECT id FROM market_listings WHERE owner_id = $1 AND live IS NOT NULL ORDER BY updated_at DESC'),
        app: q('SELECT id FROM store_apps WHERE owner_id = $1 AND live IS NOT NULL ORDER BY created_at DESC'),
        service: q('SELECT id FROM work_services WHERE owner_id = $1 AND live IS NOT NULL ORDER BY created_at DESC'),
        course: q("SELECT id FROM learn_courses WHERE teacher_id = $1 AND status = 'open' AND deleted_at IS NULL ORDER BY updated_at DESC"),
      };
      const has = new Set((await piecesOf(db, m.id)).map((p) => `${p.thing_kind}:${p.thing_id}`));
      const things = [];
      for (const kind of PORTFOLIO_THINGS)
        for (const { id } of await from[kind]) {
          const t = has.has(`${kind}:${id}`) ? null : await thingOf(db, kind, id, ctx.now());
          if (t?.live) things.push({ kind, id, title: t.title });
        }
      return reply.send({ ok: true, things });
    });

    const ownPiece = async (m: { id: string }, id: string) => (isId(id, 'portfolioPiece') ? ((await db.query<Piece>('SELECT * FROM portfolio_pieces WHERE id = $1 AND user_id = $2', [id, m.id]))[0] ?? null) : null);
    /** What someone typed, clean; or an answered problem. */
    function words(b: Body, was: PieceDraft, reply: FastifyReply): PieceDraft | null {
      const year = !('year' in b) ? was.year : b.year === null || b.year === '' ? null : Number(b.year);
      const d: PieceDraft = {
        title: 'title' in b ? cleanText(b.title, R.words.titleMax + 1).replace(/\s+/g, ' ') : was.title, about: 'about' in b ? cleanText(b.about, R.words.pieceMax + 1) : was.about,
        part: 'part' in b ? cleanText(b.part, R.words.partMax + 1).replace(/\s+/g, ' ') : was.part, year,
      };
      const thisYear = ctx.now().getUTCFullYear();
      const bad = pieceProblem(d, thisYear);
      if (bad) return fail(reply, 'invalid', bad.why === 'short' ? 'Give it a name.' : bad.why === 'year' ? `Write a year from ${R.firstYear} to ${thisYear}.` : `Keep it under ${bad.field === 'title' ? R.words.titleMax : bad.field === 'part' ? R.words.partMax : R.words.pieceMax} characters.`, { field: bad.field }), null;
      for (const field of ['title', 'part', 'about'] as const) if (offPlatform(d[field])) return fail(reply, 'invalid', CONTACT, { field }), null;
      return d;
    }
    app.post<{ Body: Body }>('/v1/portfolios/pieces', async (req, reply) => {
      const m = await maker(req, reply);
      if (!m) return reply;
      const b = req.body ?? {};
      const t = b.thing as { kind?: unknown; id?: unknown } | null | undefined;
      let thing: { kind: PortfolioThing; id: string; title: string } | null = null;
      if (t) {
        const kind = PORTFOLIO_THINGS.includes(t.kind as PortfolioThing) ? (t.kind as PortfolioThing) : null;
        thing = kind && typeof t.id === 'string' ? await thingFor(db, { user_id: m.id, thing_kind: kind, thing_id: t.id }, m.id, ctx.now()) : null;
        if (!thing) return fail(reply, 'invalid', 'Everyone has to be able to open it on YuhShi first.', { field: 'thing' });
      }
      const d = words(b, { title: thing ? [...thing.title.replace(/\s+/g, ' ').trim()].slice(0, R.words.titleMax).join('') : '', about: '', part: '', year: null }, reply);
      if (!d) return reply;
      const id = newId('portfolioPiece', ctx.now().getTime());
      const at = ctx.now().toISOString();
      const why = await db.transaction(async (tx) => {
        await tx.query("INSERT INTO portfolios (user_id, created_at, updated_at) VALUES ($1, $2, $2) ON CONFLICT (user_id) DO NOTHING", [m.id, at]);
        // One change at a time for one person, so two phones can't pass the most there may be.
        await tx.query('SELECT 1 FROM portfolios WHERE user_id = $1 FOR UPDATE', [m.id]);
        const rows = await piecesOf(tx as never, m.id);
        if (rows.length >= R.piecesMax) return 'full';
        if (thing && rows.some((r) => r.thing_kind === thing!.kind && r.thing_id === thing!.id)) return 'there';
        // The newest comes first; its owner moves it where they like.
        await tx.query('INSERT INTO portfolio_pieces (id, user_id, title, about, part, year, thing_kind, thing_id, place, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $10)', [id, m.id, d.title, d.about, d.part, d.year, thing?.kind ?? null, thing?.id ?? null, Math.min(0, ...rows.map((r) => r.place)) - 1, at]);
        return null;
      });
      if (why) return fail(reply, 'conflict', why === 'full' ? `A portfolio holds up to ${R.piecesMax} pieces. Take one out first.` : 'This is in your portfolio already.');
      return reply.send({ ...(await mine(m)), added: id });
    });
    app.put<{ Params: { id: string }; Body: Body }>('/v1/portfolios/pieces/:id', async (req, reply) => {
      const m = await maker(req, reply);
      if (!m) return reply;
      const p = await ownPiece(m, req.params.id);
      if (!p) return fail(reply, 'notFound', 'This piece isn’t in your portfolio any more.');
      const d = words(req.body ?? {}, p, reply);
      if (!d) return reply;
      const asked = Array.isArray(req.body?.pictures) ? (req.body.pictures as unknown[]) : p.pictures;
      const pictures = [...new Set(asked)].filter((x): x is string => p.pictures.includes(x as string));
      const gone = p.pictures.filter((x) => !pictures.includes(x));
      // Taken down pieces come back when their owner has changed them; people can report them again.
      const changed = d.title !== p.title || d.about !== p.about || d.part !== p.part || gone.length > 0;
      await db.query('UPDATE portfolio_pieces SET title = $2, about = $3, part = $4, year = $5, pictures = $6, off_reason = CASE WHEN $7 THEN NULL ELSE off_reason END, updated_at = $8 WHERE id = $1', [p.id, d.title, d.about, d.part, d.year, pictures, changed, ctx.now().toISOString()]);
      if (gone.length) await dropPictures(ctx, { ids: gone });
      return reply.send(await mine(m));
    });
    app.delete<{ Params: { id: string } }>('/v1/portfolios/pieces/:id', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const p = await ownPiece(m, req.params.id);
      if (p) {
        await db.query('DELETE FROM portfolio_pieces WHERE id = $1', [p.id]);
        await dropPictures(ctx, { pieceId: p.id });
      }
      return reply.send(await mine(m));
    });
    app.put<{ Body: { ids?: unknown } }>('/v1/portfolios/order', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const rows = await piecesOf(db, m.id);
      const ids = Array.isArray(req.body?.ids) ? (req.body.ids as unknown[]) : [];
      if (new Set(ids).size !== rows.length || !rows.every((r) => ids.includes(r.id))) return fail(reply, 'conflict', 'Your portfolio changed. Load it again and move the piece once more.');
      await db.query('UPDATE portfolio_pieces p SET place = o.n FROM unnest($2::text[]) WITH ORDINALITY AS o (id, n) WHERE p.id = o.id AND p.user_id = $1', [m.id, ids]);
      return reply.send(await mine(m));
    });
    app.post<{ Params: { id: string }; Body: { data?: unknown } }>('/v1/portfolios/pieces/:id/pictures', { bodyLimit: 640 * 1024 }, async (req, reply) => {
      const m = await maker(req, reply);
      if (!m) return reply;
      const p = await ownPiece(m, req.params.id);
      if (!p) return fail(reply, 'notFound', 'This piece isn’t in your portfolio any more.');
      if (p.pictures.length >= R.picturesMax) return fail(reply, 'invalid', `You can add up to ${R.picturesMax} pictures.`, { field: 'pictures' });
      const added = await addPiecePicture(ctx, p, req.body?.data);
      if ('message' in added) return fail(reply, 'invalid', added.message, { field: 'pictures' });
      const there = await db.query('UPDATE portfolio_pieces SET pictures = array_append(pictures, $2), updated_at = $3 WHERE id = $1 AND cardinality(pictures) < $4 RETURNING 1', [p.id, added.id, ctx.now().toISOString(), R.picturesMax]);
      if (!there.length) await dropPictures(ctx, { ids: [added.id] });
      return reply.send(await mine(m));
    });

    // ---- Someone's ----

    /** The person and their portfolio, for someone who may open it. The same words whatever the reason, so nobody learns of a block. */
    async function seen(req: FastifyRequest, reply: FastifyReply) {
      const m = await who(req, reply);
      if (!m) return null;
      const { id } = req.params as { id: string };
      const p = isId(id, 'user') && (id === m.id || !(await blockedWith(db, m.id)).has(id)) ? await portfolioOf(db, id) : null;
      const by = p && (await mayOpen(db, p, m.id)) ? (await people(db, [id], ctx.now())).get(id) : undefined;
      if (!p || !by || (!by.username && !by.displayName)) return fail(reply, 'notFound', NOTHING), null;
      return { m, p, by };
    }
    app.get('/v1/portfolios/:id', async (req, reply) => {
      const x = await seen(req, reply);
      if (!x) return reply;
      const { p, by, m } = x;
      const pieces = await shownPieces(db, p.user_id, m.id, ctx.now());
      const off = p.words_off !== null;
      return reply.send({ ok: true, portfolio: { userId: p.user_id, by: { userId: by.userId, username: by.username, displayName: by.displayName, country: by.country }, mine: p.user_id === m.id, line: off ? '' : p.line, about: off ? '' : p.about, kinds: p.kinds, pieces } });
    });
    /** Whether there is one to open, for the button beside what someone offers; an empty one isn't worth a door. */
    app.get('/v1/portfolios/:id/here', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const { id } = req.params as { id: string };
      const p = isId(id, 'user') && !(await blockedWith(db, m.id)).has(id) ? await portfolioOf(db, id) : null;
      return reply.send({ ok: true, here: Boolean(p && (await mayOpen(db, p, m.id)) && (await shownPieces(db, id, m.id, ctx.now())).length) });
    });
    async function sendPicture(reply: FastifyReply, p: PiecePicture | undefined, w: string | undefined, cache: string) {
      const file = p && (await ctx.files.get(`${p.storage_key}${sizeFor(p.sizes.split(',').map(Number), Number(w) || 640)}.webp`));
      if (!file) return fail(reply, 'notFound', 'There is nothing here.');
      return reply.header('content-type', 'image/webp').header('x-content-type-options', 'nosniff').header('x-robots-tag', 'noindex, noimageindex').header('cache-control', cache).send(Buffer.from(file.bytes));
    }
    app.get<{ Params: { id: string; pid: string }; Querystring: { w?: string } }>('/v1/portfolios/:id/pictures/:pid', async (req, reply) => {
      const x = await seen(req, reply);
      if (!x) return reply;
      const own = x.p.user_id === x.m.id;
      const p = (await db.query<PiecePicture>(`SELECT p.* FROM portfolio_pictures p JOIN portfolio_pieces i ON i.id = p.piece_id AND p.id = ANY(i.pictures) WHERE p.id = $1 AND p.user_id = $2 AND ${own ? "p.status NOT IN ('refused', 'escalated')" : "p.status = 'shown' AND i.off_reason IS NULL"}`, [req.params.pid, x.p.user_id]))[0];
      return sendPicture(reply, p, req.query.w, 'private, max-age=600');
    });
    // Its words in the reader's language (rule 40); names of pieces stay as written.
    app.post<{ Params: { id: string }; Body: { to?: unknown } }>('/v1/portfolios/:id/translate', async (req, reply) => {
      const x = await seen(req, reply);
      if (!x) return reply;
      const to = readLang(req.body?.to);
      if (!to) return fail(reply, 'invalid', 'Choose a language.', { field: 'to' });
      const { p, m } = x;
      const pieces = await shownPieces(db, p.user_id, m.id, ctx.now());
      const groups = [...(p.words_off === null ? [{ id: p.user_id, texts: { line: p.line, about: p.about }, keep: [] as string[] }] : []), ...pieces.map((i) => ({ id: i.id, texts: { about: i.about, part: i.part }, keep: [i.title] }))];
      return reply.send({ ok: true, said: await sayIn(ctx, m.id, to, groups.map((g) => ({ ...g, kind: 'market-listings' as const, owner: p.user_id }))) });
    });
    app.post<{ Params: { id: string }; Body: { reason?: unknown; note?: unknown; piece?: unknown } }>('/v1/portfolios/:id/report', async (req, reply) => {
      const x = await seen(req, reply);
      if (!x) return reply;
      if (x.p.user_id === x.m.id) return fail(reply, 'invalid', 'You can’t report your own portfolio.');
      const reason = reportReason(String(req.body?.reason ?? ''));
      if (!reason) return fail(reply, 'invalid', 'Choose why you are reporting this.', { field: 'reason' });
      const piece = typeof req.body?.piece === 'string' ? (await db.query<{ id: string }>('SELECT id FROM portfolio_pieces WHERE id = $1 AND user_id = $2', [req.body.piece, x.p.user_id]))[0] : null;
      if (req.body?.piece && !piece) return fail(reply, 'notFound', 'This piece isn’t here any more.');
      const note = cleanText(req.body?.note, safety.noteMaxChars) || null;
      const reportId = newId('report');
      await db.query("INSERT INTO reports (id, reporter_id, target_id, subject_kind, subject_id, reason, note, queue, created_at) VALUES ($1, $2, $3, 'portfolio', $4, $5, $6, $7, $8)", [reportId, x.m.id, x.p.user_id, piece?.id ?? x.p.user_id, reason.id, note, reason.queue, ctx.now().toISOString()]);
      return reply.send({ ok: true, reportId });
    });

    // ---- yuhshi.com/@username/portfolio: only while it is on, and never the country, the real name or a price ----

    async function onSite(name: string): Promise<{ p: Portfolio; username: string } | null> {
      const owner = (await db.query<{ owner_id: string }>('SELECT owner_id FROM usernames WHERE lower(name) = $1', [name.replace(/^@/, '').toLowerCase()]))[0]?.owner_id;
      const p = owner ? await portfolioOf(db, owner) : null;
      const username = p && (await mayOpen(db, p, null)) ? await nameOf(p.user_id) : null;
      return p && username ? { p, username } : null;
    }
    app.get<{ Params: { name: string } }>('/v1/public/people/:name/portfolio', async (req, reply) => {
      const x = await onSite(req.params.name);
      if (!x) return fail(reply, 'notFound', NOTHING);
      if (x.username.toLowerCase() !== req.params.name.replace(/^@/, '').toLowerCase()) return reply.send({ ok: true, moved: portfolioPath(x.username) });
      const by = (await people(db, [x.p.user_id], ctx.now())).get(x.p.user_id);
      const off = x.p.words_off !== null;
      const pieces = await shownPieces(db, x.p.user_id, null, ctx.now());
      return reply.header('cache-control', `public, max-age=${R.onSite.cacheSeconds}`).send({
        ok: true, index: R.onSite.indexed,
        portfolio: { username: x.username, displayName: by?.displayName ?? null, line: off ? '' : x.p.line, about: off ? '' : x.p.about, kinds: x.p.kinds, pieces: pieces.map((i) => ({ title: i.title, about: i.about, part: i.part, year: i.year, pictures: i.pictures, on: i.thing?.kind ?? null })) },
      });
    });
    app.get<{ Params: { name: string; pid: string }; Querystring: { w?: string } }>('/v1/public/people/:name/portfolio/pictures/:pid', async (req, reply) => {
      const x = await onSite(req.params.name);
      const p = x ? (await db.query<PiecePicture>("SELECT p.* FROM portfolio_pictures p JOIN portfolio_pieces i ON i.id = p.piece_id AND p.id = ANY(i.pictures) WHERE p.id = $1 AND p.user_id = $2 AND p.status = 'shown' AND i.off_reason IS NULL", [req.params.pid, x.p.user_id]))[0] : undefined;
      return sendPicture(reply, p, req.query.w, `public, max-age=${R.onSite.cacheSeconds}`);
    });

    // ---- The Console: pictures the check wasn't sure of, and what people reported ----

    async function desk(staff: string) {
      const waiting = await db.query<PiecePicture & { title: string }>("SELECT p.*, i.title FROM portfolio_pictures p JOIN portfolio_pieces i ON i.id = p.piece_id AND p.id = ANY(i.pictures) WHERE p.status = 'held' ORDER BY p.created_at LIMIT 60");
      const told = await db.query<{ subject_id: string; target_id: string }>(
        `SELECT DISTINCT r.subject_id, r.target_id FROM reports r LEFT JOIN portfolio_pieces i ON i.id = r.subject_id LEFT JOIN portfolios p ON p.user_id = r.subject_id
          WHERE r.subject_kind = 'portfolio' AND ((i.id IS NOT NULL AND i.off_reason IS NULL AND (i.decided_at IS NULL OR r.created_at > i.decided_at)) OR (p.user_id IS NOT NULL AND p.words_off IS NULL AND (p.decided_at IS NULL OR r.created_at > p.decided_at))) LIMIT 60`);
      const by = await people(db, [...waiting.map((p) => p.user_id), ...told.map((t) => t.target_id)], ctx.now());
      const reported = [];
      for (const t of told) {
        const i = (await db.query<Piece>('SELECT * FROM portfolio_pieces WHERE id = $1', [t.subject_id]))[0];
        const p = i ? null : await portfolioOf(db, t.subject_id);
        if (!i && !p) continue;
        const since = iso((i ?? p)!.decided_at);
        reported.push({
          id: t.subject_id, owner: by.get(t.target_id)?.username ?? null, at: iso((i ?? p)!.updated_at), piece: i ? { title: i.title, part: i.part, year: i.year, about: i.about, pictures: (await picturesOf(db, [i.id])).filter((x) => i.pictures.includes(x.id)).map((x) => x.id), on: i.thing_kind } : null, words: p ? { line: p.line, about: p.about } : null,
          reports: await db.query<{ reason: string; note: string | null }>("SELECT reason, note FROM reports WHERE subject_kind = 'portfolio' AND subject_id = $1 AND ($2::timestamptz IS NULL OR created_at > $2) ORDER BY created_at DESC LIMIT 20", [t.subject_id, since]), canAct: t.target_id !== staff,
        });
      }
      const steps = await db.query<{ subject: string; did: string; reason: string | null; by_id: string | null; at: string | Date }>('SELECT * FROM portfolio_decisions ORDER BY id DESC LIMIT 30');
      const did = await people(db, steps.map((s) => s.by_id).filter((x): x is string => !!x), ctx.now());
      return { ok: true, pictures: waiting.map((p) => ({ id: p.id, title: p.title, why: p.reason, owner: by.get(p.user_id)?.username ?? null, at: iso(p.created_at), canAct: p.user_id !== staff })), reported, reasons: R.reasons, steps: steps.map((s) => ({ did: s.did, reason: s.reason, by: s.by_id ? (did.get(s.by_id)?.username ?? null) : null, at: iso(s.at) })) };
    }
    app.get('/internal/v1/portfolios', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, ROLE);
      return staff ? reply.header('cache-control', 'no-store').send(await desk(staff)) : reply;
    });
    app.get<{ Params: { pid: string }; Querystring: { w?: string } }>('/internal/v1/portfolios/pictures/:pid', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, ROLE);
      if (!staff) return reply;
      return sendPicture(reply, (await db.query<PiecePicture>("SELECT * FROM portfolio_pictures WHERE id = $1 AND status NOT IN ('refused', 'escalated')", [req.params.pid]))[0], req.query.w, 'no-store');
    });
    const step = (tx: Pick<typeof db, 'query'>, subject: string, did: string, reason: string | null, staff: string) => tx.query('INSERT INTO portfolio_decisions (subject, did, reason, by_id, at) VALUES ($1, $2, $3, $4, $5)', [subject, did, reason, staff, ctx.now().toISOString()]);
    app.post<{ Params: { pid: string }; Body: { did?: unknown } }>('/internal/v1/portfolios/pictures/:pid', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, ROLE);
      if (!staff) return reply;
      const did = req.body?.did;
      if (did !== 'show' && did !== 'refuse') return fail(reply, 'invalid', 'Choose what to do.');
      const p = (await db.query<PiecePicture>("SELECT * FROM portfolio_pictures WHERE id = $1 AND status = 'held'", [req.params.pid]))[0];
      if (!p) return fail(reply, 'conflict', 'This picture has moved on. Load the page again.');
      if (p.user_id === staff) return fail(reply, 'forbidden', 'Someone else has to look at your own picture.');
      if (did === 'show') await db.query("UPDATE portfolio_pictures SET status = 'shown', reason = NULL WHERE id = $1 AND status = 'held'", [p.id]);
      else {
        await db.query('UPDATE portfolio_pieces SET pictures = array_remove(pictures, $2) WHERE id = $1', [p.piece_id, p.id]);
        await dropPictures(ctx, { ids: [p.id] });
        await notify(db, { userId: p.user_id, kind: 'portfolio-answered', subject: `portfolio:${p.id}`, now: ctx.now() });
      }
      await step(db, p.piece_id, did === 'show' ? 'show-picture' : 'refuse-picture', null, staff);
      return reply.send(await desk(staff));
    });
    app.post<{ Params: { id: string }; Body: { did?: unknown; reason?: unknown; at?: unknown } }>('/internal/v1/portfolios/:id', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, ROLE);
      if (!staff) return reply;
      const { did, reason, at: read } = req.body ?? {};
      if (did !== 'keep' && did !== 'take-down') return fail(reply, 'invalid', 'Choose what to do.');
      if (did === 'take-down' && !R.reasons.includes(reason as string)) return fail(reply, 'invalid', 'Choose the reason.', { field: 'reason' });
      const table = isId(req.params.id, 'portfolioPiece') ? { name: 'portfolio_pieces', key: 'id', off: 'off_reason' } : { name: 'portfolios', key: 'user_id', off: 'words_off' };
      const x = (await db.query<{ user_id: string; updated_at: string | Date }>(`SELECT user_id, updated_at FROM ${table.name} WHERE ${table.key} = $1`, [req.params.id]))[0];
      if (!x) return fail(reply, 'notFound', 'This isn’t there any more.');
      if (x.user_id === staff) return fail(reply, 'forbidden', 'Someone else has to look at your own portfolio.');
      // Only what was read is decided: its owner may have changed it since.
      if (read !== iso(x.updated_at)) return fail(reply, 'conflict', 'It changed. Load the page again and read it once more.');
      const now = ctx.now();
      await db.transaction(async (tx) => {
        await tx.query(`UPDATE ${table.name} SET decided_at = $2, ${table.off} = $3 WHERE ${table.key} = $1`, [req.params.id, now.toISOString(), did === 'take-down' ? reason : null]);
        await step(tx, req.params.id, did, did === 'take-down' ? (reason as string) : null, staff);
        // Its owner hears that something was taken down and why, never that someone reported what was fine.
        if (did === 'take-down') await notify(tx, { userId: x.user_id, kind: 'portfolio-answered', subject: `portfolio:${now.getTime()}`, now });
      });
      return reply.send(await desk(staff));
    });
  };
}
