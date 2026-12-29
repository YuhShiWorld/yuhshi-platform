import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { isId, newId } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { ORIGIN, reportReason, safety } from '@yuhshi/registers';
import { stops } from '@yuhshi/registers/checks';
import { exhibitions as R, isDay, lastClosing, lastOpening, showChecks, showPath, standing, type Answer } from '@yuhshi/registers/exhibitions';
import { sizeFor } from '@yuhshi/scan';
import { requireSession } from '../auth';
import { readLang, sayIn } from '../market/words';
import { mayOpen, picturesOf, piecesOf, portfolioOf, type Piece, type PiecePicture } from '../portfolios';
import { fail, type AppContext } from '../server';
import { requireStaffRole } from '../staff';
import { mutualsOf } from './calls-shared';
import { notify } from './notifications';
import { offPlatform, people } from './posts';
import { blockedWith, cleanText } from './spaces';

/**
 * Exhibitions (registers/exhibitions.v1.json): works from portfolios, put together by one person. A maker's yes hangs a
 * work and their no takes it down at once; a person at YuhShi reads every exhibition before anyone sees it, and visitors
 * keep the last approved one while a change waits.
 */
type Live = { title: string; about: string; opens: string; closes: string | null; works: Array<{ id: string; label: string }> };
type Show = { id: string; owner_id: string; title: string; about: string; opens: string; closes: string | null; on_site: boolean; state: 'draft' | 'waiting' | 'approved' | 'returned'; live: Live | null; reason: string | null; note: string | null; decided_at: string | Date | null; sent_at: string | Date | null; updated_at: string | Date };
type Work = { exhibition_id: string; piece_id: string; maker_id: string; label: string; place: number; answer: Answer; site_ok: boolean };
type Body = Record<string, unknown>;
const NOTHING = 'This exhibition isn’t here.';
const CONTACT = 'An exhibition can’t share phone numbers, addresses, other apps, links or payment details.';
const MOVED = 'This changed since you opened it. Load it again and look once more.';
const iso = (d: string | Date | null) => (d ? new Date(d).toISOString() : null);
// Days as they are written, whatever the database's own clock.
const SHOW = "id, owner_id, title, about, to_char(opens, 'YYYY-MM-DD') AS opens, to_char(closes, 'YYYY-MM-DD') AS closes, on_site, state, live, reason, note, decided_at, sent_at, updated_at";

export function exhibitionsModule(ctx: AppContext) {
  const { db } = ctx;
  const today = () => ctx.now().toISOString().slice(0, 10);
  const showOf = async (id: string) => (isId(id, 'exhibition') ? ((await db.query<Show>(`SELECT ${SHOW} FROM exhibitions WHERE id = $1`, [id]))[0] ?? null) : null);
  const worksOf = (q: Pick<Db, 'query'>, id: string) => q.query<Work>('SELECT * FROM exhibition_works WHERE exhibition_id = $1 ORDER BY place, piece_id', [id]);

  /** The works with something to look at: the piece still stands in its maker's portfolio, and its maker isn't hidden. */
  async function hung(ids: string[]) {
    const rows = ids.length ? await db.query<Piece>("SELECT p.* FROM portfolio_pieces p WHERE p.id = ANY($1) AND p.off_reason IS NULL AND NOT EXISTS (SELECT 1 FROM profile_modes m WHERE m.user_id = p.user_id AND m.state = 'hidden')", [ids]) : [];
    const pics = await picturesOf(db, rows.map((r) => r.id));
    return new Map(rows.map((p) => [p.id, { p, pictures: p.pictures.map((x) => pics.find((y) => y.id === x && y.status === 'shown')).filter((x): x is PiecePicture => !!x).map((x) => ({ id: x.id, width: x.width, height: x.height })) }] as const).filter(([, x]) => x.pictures.length));
  }
  /** What a visitor walks through; null viewer: someone on yuhshi.com. */
  async function walk(x: Show, viewerId: string | null) {
    const rows = new Map((await worksOf(db, x.id)).filter((k) => k.answer === 'yes' && (viewerId !== null || k.site_ok)).map((k) => [k.piece_id, k]));
    const at = await hung([...rows.keys()]);
    const away = new Set([...(viewerId ? await blockedWith(db, viewerId) : []), ...(await blockedWith(db, x.owner_id))]);
    const list = (x.live?.works ?? []).filter((k) => rows.has(k.id) && at.has(k.id) && !away.has(rows.get(k.id)!.maker_id));
    const who = await people(db, [x.owner_id, ...list.map((k) => rows.get(k.id)!.maker_id)], ctx.now());
    const by = (id: string) => {
      const p = who.get(id);
      return viewerId === null ? { username: p?.username ?? null } : { userId: id, username: p?.username ?? null, displayName: p?.displayName ?? null, country: p?.country ?? null };
    };
    return { by: by(x.owner_id), works: list.map((k) => { const { p, pictures } = at.get(k.id)!; return { id: p.id, title: p.title, about: p.about, part: p.part, year: p.year, label: k.label, pictures, by: by(p.user_id) }; }) };
  }

  async function who(req: FastifyRequest, reply: FastifyReply) {
    const s = await requireSession(db, ctx.now(), req, reply);
    return s ? ((await db.query<{ id: string; age_checked_at: string | Date | null }>('SELECT id, age_checked_at FROM users WHERE id = $1', [s.userId]))[0] ?? null) : null;
  }

  return async (app: FastifyInstance) => {
    // ---- Visiting ----

    app.get('/v1/exhibitions', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const away = await blockedWith(db, m.id);
      const rows = (await db.query<Show>(`SELECT ${SHOW} FROM exhibitions WHERE live IS NOT NULL AND coalesce(live->>'closes', '9999') >= $1 ORDER BY live->>'opens' DESC, id LIMIT $2`, [today(), R.listMax])).filter((x) => !away.has(x.owner_id));
      const out = [];
      for (const x of rows) {
        const w = await walk(x, m.id);
        const now = standing(x.live!, today());
        // Too few works left after someone took theirs back: it rests until the curator adds more.
        if (w.works.length < R.works.min) continue;
        out.push({ id: x.id, title: x.live!.title, opens: x.live!.opens, closes: x.live!.closes, now, by: w.by, cover: now === 'open' ? { piece: w.works[0]!.id, picture: w.works[0]!.pictures[0]!.id } : null });
      }
      return reply.send({ ok: true, open: out.filter((x) => x.now === 'open'), coming: out.filter((x) => x.now === 'coming').reverse() });
    });

    // ---- Your own, and what others ask you ----

    async function mine(m: { id: string; age_checked_at: string | Date | null }) {
      const rows = await db.query<Show>(`SELECT ${SHOW} FROM exhibitions WHERE owner_id = $1 ORDER BY updated_at DESC, id`, [m.id]);
      const shows = [];
      for (const x of rows) {
        const works = await worksOf(db, x.id);
        const at = await hung(works.map((k) => k.piece_id));
        const names = await people(db, works.map((k) => k.maker_id), ctx.now());
        const left = x.live ? (await walk(x, m.id)).works.length : 0;
        shows.push({
          id: x.id, title: x.title, about: x.about, opens: x.opens, closes: x.closes, onSite: x.on_site, state: x.state, reason: x.reason, note: x.note, at: iso(x.updated_at),
          now: x.live ? (standing(x.live, today()) === 'over' ? 'over' : left < R.works.min ? 'few' : standing(x.live, today())) : null,
          link: x.on_site && x.live ? `${ORIGIN}${showPath(x.id)}` : null,
          works: works.map((k) => {
            const a = at.get(k.piece_id);
            return { id: k.piece_id, label: k.label, answer: k.answer, title: a?.p.title ?? '', gone: !a, picture: a && k.answer !== 'no' ? a.pictures[0]!.id : null, mine: k.maker_id === m.id, by: { userId: k.maker_id, username: names.get(k.maker_id)?.username ?? null, displayName: names.get(k.maker_id)?.displayName ?? null } };
          }),
        });
      }
      const asked = await db.query<Work & { title: string; owner_id: string; on_site: boolean; piece: string; about: string; opens: string; closes: string | null }>(
        "SELECT k.*, x.title, x.about, x.owner_id, x.on_site, to_char(x.opens, 'YYYY-MM-DD') AS opens, to_char(x.closes, 'YYYY-MM-DD') AS closes, p.title AS piece FROM exhibition_works k JOIN exhibitions x ON x.id = k.exhibition_id JOIN portfolio_pieces p ON p.id = k.piece_id WHERE k.maker_id = $1 AND x.owner_id <> $1 AND k.answer <> 'no' ORDER BY k.answer DESC, k.asked_at DESC", [m.id]);
      const away = await blockedWith(db, m.id);
      const by = await people(db, asked.map((a) => a.owner_id), ctx.now());
      return {
        ok: true, ageChecked: Boolean(m.age_checked_at), today: today(), shows,
        asked: asked.filter((a) => !away.has(a.owner_id)).map((a) => ({ id: a.exhibition_id, piece: a.piece_id, work: a.piece, label: a.label, title: a.title, about: a.about, opens: a.opens, closes: a.closes, onSite: a.on_site, answer: a.answer, by: { userId: a.owner_id, username: by.get(a.owner_id)?.username ?? null, displayName: by.get(a.owner_id)?.displayName ?? null } })),
      };
    }
    app.get('/v1/exhibitions/mine', async (req, reply) => {
      const m = await who(req, reply);
      return m ? reply.send(await mine(m)) : reply;
    });
    /** Works that may be asked for: your own, or someone's you both keep up with whose portfolio you may open. */
    async function hangable(m: { id: string }, from: string): Promise<Piece[]> {
      if (from !== m.id) {
        if (!isId(from, 'user') || (await blockedWith(db, m.id)).has(from) || !(await mutualsOf(db, m.id)).includes(from)) return [];
        const p = await portfolioOf(db, from);
        if (!p || !(await mayOpen(db, p, m.id))) return [];
      }
      const rows = await piecesOf(db, from);
      const at = await hung(rows.map((r) => r.id));
      return rows.filter((r) => at.has(r.id));
    }
    app.get<{ Querystring: { from?: string } }>('/v1/exhibitions/works', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const from = req.query.from ?? m.id;
      const rows = await hangable(m, from);
      const at = await hung(rows.map((r) => r.id));
      // Whose portfolios there are to look in: people kept up with both ways, and only ones with something to hang.
      const others = [];
      if (from === m.id) for (const id of (await mutualsOf(db, m.id)).slice(0, 200)) if ((await hangable(m, id)).length) others.push(id);
      const names = await people(db, others, ctx.now());
      return reply.send({ ok: true, works: rows.map((r) => ({ id: r.id, title: r.title, part: r.part, picture: at.get(r.id)!.pictures[0]!.id })), people: others.map((id) => ({ userId: id, username: names.get(id)?.username ?? null, displayName: names.get(id)?.displayName ?? null })) });
    });

    app.put<{ Params: { id: string }; Body: Body }>('/v1/exhibitions/:id', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      if (!m.age_checked_at) return fail(reply, 'ageCheckNeeded', 'Check your age first. Exhibitions are made by adults.');
      const b = req.body ?? {};
      const fresh = req.params.id === 'new';
      const x = fresh ? null : await showOf(req.params.id);
      if (!fresh && x?.owner_id !== m.id) return fail(reply, 'notFound', NOTHING);
      if (x && b.at !== iso(x.updated_at)) return fail(reply, 'conflict', MOVED);
      const title = cleanText(b.title, R.words.titleMax + 1).replace(/\s+/g, ' ');
      const about = cleanText(b.about, R.words.aboutMax + 1);
      const opens = b.opens;
      const closes = b.closes ?? null;
      if ([...title].length > R.words.titleMax) return fail(reply, 'invalid', `Keep it under ${R.words.titleMax} characters.`, { field: 'title' });
      if ([...about].length > R.words.aboutMax) return fail(reply, 'invalid', `Keep it under ${R.words.aboutMax} characters.`, { field: 'about' });
      // An exhibition that is open already keeps its first day.
      if (!isDay(opens) || opens > lastOpening(today()) || (opens < today() && opens !== x?.opens)) return fail(reply, 'invalid', 'Choose a day from today on.', { field: 'opens' });
      if (closes !== null && (!isDay(closes) || closes < opens || closes > lastClosing(opens))) return fail(reply, 'invalid', 'Choose a last day after it opens, within a year.', { field: 'closes' });
      const onSite = b.onSite === true;
      const asked = (Array.isArray(b.works) ? b.works : []) as Array<{ id?: unknown; label?: unknown }>;
      const works = asked.map((k) => ({ id: String(k?.id ?? ''), label: cleanText(k?.label, R.words.labelMax + 1) }));
      if (works.length > R.works.max || new Set(works.map((k) => k.id)).size !== works.length) return fail(reply, 'invalid', `An exhibition holds up to ${R.works.max} works.`, { field: 'works' });
      if (works.some((k) => [...k.label].length > R.words.labelMax)) return fail(reply, 'invalid', `Keep a label under ${R.words.labelMax} characters.`, { field: 'works' });
      if (offPlatform(title)) return fail(reply, 'invalid', CONTACT, { field: 'title' });
      if (offPlatform(about)) return fail(reply, 'invalid', CONTACT, { field: 'about' });
      if (works.some((k) => offPlatform(k.label))) return fail(reply, 'invalid', CONTACT, { field: 'works' });
      const had = new Map((x ? await worksOf(db, x.id) : []).map((k) => [k.piece_id, k]));
      const added = works.filter((k) => !had.has(k.id)).map((k) => k.id);
      const owners = new Map((added.length ? await db.query<{ id: string; user_id: string }>('SELECT id, user_id FROM portfolio_pieces WHERE id = ANY($1)', [added]) : []).map((p) => [p.id, p.user_id]));
      const may = new Map<string, Set<string>>();
      for (const owner of new Set(owners.values())) may.set(owner, new Set((await hangable(m, owner)).map((p) => p.id)));
      if (added.some((id) => !owners.has(id) || !may.get(owners.get(id)!)?.has(id))) return fail(reply, 'invalid', 'One of these works can’t be added any more. Take it out.', { field: 'works' });
      const id = x?.id ?? newId('exhibition', ctx.now().getTime());
      const at = new Date(Math.max(ctx.now().getTime(), x ? new Date(x.updated_at).getTime() + 1 : 0)).toISOString();
      const why = await db.transaction(async (tx) => {
        await tx.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [m.id]);
        if (!x) {
          if ((await tx.query<{ n: number }>('SELECT count(*)::int AS n FROM exhibitions WHERE owner_id = $1', [m.id]))[0]!.n >= R.perCurator) return 'full';
          await tx.query('INSERT INTO exhibitions (id, owner_id, title, about, opens, closes, on_site, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8)', [id, m.id, title, about, opens, closes, onSite, at]);
        } else if (!(await tx.query("UPDATE exhibitions SET title = $3, about = $4, opens = $5, closes = $6, on_site = $7, state = 'draft', updated_at = $8 WHERE id = $1 AND updated_at = $2 RETURNING id", [id, iso(x.updated_at), title, about, opens, closes, onSite, at])).length) return 'moved';
        await tx.query('DELETE FROM exhibition_works WHERE exhibition_id = $1 AND NOT (piece_id = ANY($2))', [id, works.map((k) => k.id)]);
        const ask = new Set<string>();
        for (const [place, k] of works.entries()) {
          const was = had.get(k.id);
          const maker = was?.maker_id ?? owners.get(k.id)!;
          const own = maker === m.id;
          // yuhshi.com is a wider door than the maker said yes to: asked again, and not shown until they answer.
          const again = !!was && !own && was.answer === 'yes' && onSite && !was.site_ok;
          const answer: Answer = own ? 'yes' : !was || again ? 'waiting' : was.answer;
          if (!own && (!was || again)) ask.add(maker);
          await tx.query('INSERT INTO exhibition_works (exhibition_id, piece_id, maker_id, label, place, answer, site_ok, asked_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT (exhibition_id, piece_id) DO UPDATE SET label = $4, place = $5, answer = $6, site_ok = $7, asked_at = CASE WHEN $6 = \'waiting\' AND exhibition_works.answer <> \'waiting\' THEN $8 ELSE exhibition_works.asked_at END', [id, k.id, maker, k.label, place, answer, own || Boolean(was?.site_ok), at]);
        }
        for (const maker of ask) await notify(tx, { userId: maker, kind: 'show-asked', subject: `${id}:${at}`, actorId: m.id, now: ctx.now() });
        return null;
      });
      if (why) return fail(reply, 'conflict', why === 'full' ? `You can have up to ${R.perCurator} exhibitions. Delete one first.` : MOVED);
      return reply.send({ ...(await mine(m)), saved: id });
    });
    app.post<{ Params: { id: string }; Body: { at?: unknown; seen?: unknown } }>('/v1/exhibitions/:id/send', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const x = await showOf(req.params.id);
      if (x?.owner_id !== m.id) return fail(reply, 'notFound', NOTHING);
      if (x.state === 'waiting') return reply.send(await mine(m));
      if (req.body?.at !== iso(x.updated_at)) return fail(reply, 'conflict', MOVED);
      const works = await worksOf(db, x.id);
      const at = await hung(works.map((k) => k.piece_id));
      const seen = Array.isArray(req.body?.seen) ? req.body.seen.filter((s): s is string => typeof s === 'string') : [];
      const stop = stops(showChecks({ ...x, works: works.filter((k) => at.has(k.piece_id)) }, today()), seen)[0];
      if (stop) return fail(reply, 'invalid', `${stop.words} ${stop.fix}`, { field: stop.field ?? stop.id });
      const now = ctx.now().toISOString();
      if (!(await db.query("UPDATE exhibitions SET state = 'waiting', reason = NULL, note = NULL, sent_at = $3 WHERE id = $1 AND updated_at = $2 RETURNING id", [x.id, iso(x.updated_at), now])).length) return fail(reply, 'conflict', MOVED);
      return reply.send(await mine(m));
    });
    app.delete<{ Params: { id: string } }>('/v1/exhibitions/:id', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      if (isId(req.params.id, 'exhibition')) await db.query('DELETE FROM exhibitions WHERE id = $1 AND owner_id = $2', [req.params.id, m.id]);
      return reply.send(await mine(m));
    });
    /** The maker's answer, which they can change at any time. A no is never told as a message: the work just isn't there. */
    app.post<{ Params: { id: string; piece: string }; Body: { yes?: unknown } }>('/v1/exhibitions/:id/works/:piece/answer', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      if (typeof req.body?.yes !== 'boolean') return fail(reply, 'invalid', 'Say yes or no.');
      const x = await showOf(req.params.id);
      const done = x && x.owner_id !== m.id ? await db.query("UPDATE exhibition_works SET answer = $4, site_ok = $4 = 'yes' AND $5 WHERE exhibition_id = $1 AND piece_id = $2 AND maker_id = $3 AND answer <> 'no' RETURNING 1", [x.id, req.params.piece, m.id, req.body.yes ? 'yes' : 'no', x.on_site]) : [];
      if (!done.length) return fail(reply, 'notFound', 'This isn’t asked any more.');
      return reply.send(await mine(m));
    });

    // ---- One exhibition ----

    /** One this person may walk through. Its curator sees the approved one too, open or not. */
    async function seen(req: FastifyRequest, reply: FastifyReply) {
      const m = await who(req, reply);
      if (!m) return null;
      const x = await showOf((req.params as { id: string }).id);
      const own = x?.owner_id === m.id;
      if (!x?.live || (!own && ((await blockedWith(db, m.id)).has(x.owner_id) || standing(x.live, today()) !== 'open'))) return fail(reply, 'notFound', NOTHING), null;
      const w = await walk(x, m.id);
      if (w.works.length < R.works.min) return fail(reply, 'notFound', NOTHING), null;
      return { m, x, w, own };
    }
    app.get('/v1/exhibitions/:id', async (req, reply) => {
      const s = await seen(req, reply);
      return s ? reply.send({ ok: true, exhibition: { id: s.x.id, title: s.x.live!.title, about: s.x.live!.about, opens: s.x.live!.opens, closes: s.x.live!.closes, mine: s.own, ...s.w } }) : reply;
    });
    async function sendPicture(reply: FastifyReply, p: PiecePicture | undefined, w: string | undefined, cache: string) {
      const file = p && (await ctx.files.get(`${p.storage_key}${sizeFor(p.sizes.split(',').map(Number), Number(w) || 1280)}.webp`));
      if (!file) return fail(reply, 'notFound', 'There is nothing here.');
      return reply.header('content-type', 'image/webp').header('x-content-type-options', 'nosniff').header('cache-control', cache).send(Buffer.from(file.bytes));
    }
    const pictureOf = async (id: string) => (await db.query<PiecePicture>("SELECT * FROM portfolio_pictures WHERE id = $1 AND status = 'shown'", [id]))[0];
    // A picture is given to whoever may see the work: a visitor, its maker, the curator who asked for it or may ask.
    app.get<{ Params: { id: string; pid: string }; Querystring: { w?: string } }>('/v1/exhibitions/:id/pictures/:pid', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const p = await pictureOf(req.params.pid);
      const x = p ? await showOf(req.params.id) : null;
      const row = p && x ? (await worksOf(db, x.id)).find((k) => k.piece_id === p.piece_id) : undefined;
      let ok = p?.user_id === m.id || (p && row && x?.owner_id === m.id && row.answer !== 'no') || (p && req.params.id === 'new' && (await hangable(m, p.user_id)).some((q) => q.id === p.piece_id));
      if (!ok && p && row && x?.live && standing(x.live, today()) === 'open' && !(await blockedWith(db, m.id)).has(x.owner_id)) ok = (await walk(x, m.id)).works.some((k) => k.pictures.some((y) => y.id === p.id));
      return sendPicture(reply, ok ? p : undefined, req.query.w, 'private, max-age=600');
    });
    // The words in the reader's language (rule 40); names of works and of the exhibition stay as written.
    app.post<{ Params: { id: string }; Body: { to?: unknown } }>('/v1/exhibitions/:id/translate', async (req, reply) => {
      const s = await seen(req, reply);
      if (!s) return reply;
      const to = readLang(req.body?.to);
      if (!to) return fail(reply, 'invalid', 'Choose a language.', { field: 'to' });
      const keep = [s.x.live!.title, ...s.w.works.map((k) => k.title)];
      const groups = [{ id: s.x.id, owner: s.x.owner_id, texts: { about: s.x.live!.about } as Record<string, string>, keep }, ...s.w.works.flatMap((k) => [{ id: `${s.x.id}:${k.id}`, owner: s.x.owner_id, texts: { label: k.label }, keep }, { id: k.id, owner: k.by.userId!, texts: { about: k.about, part: k.part }, keep }])];
      return reply.send({ ok: true, said: await sayIn(ctx, s.m.id, to, groups.map((g) => ({ ...g, kind: 'market-listings' as const }))) });
    });
    app.post<{ Params: { id: string }; Body: { reason?: unknown; note?: unknown } }>('/v1/exhibitions/:id/report', async (req, reply) => {
      const s = await seen(req, reply);
      if (!s) return reply;
      if (s.own) return fail(reply, 'invalid', 'You can’t report your own exhibition.');
      const reason = reportReason(String(req.body?.reason ?? ''));
      if (!reason) return fail(reply, 'invalid', 'Choose why you are reporting this.', { field: 'reason' });
      const reportId = newId('report');
      await db.query("INSERT INTO reports (id, reporter_id, target_id, subject_kind, subject_id, reason, note, queue, created_at) VALUES ($1, $2, $3, 'exhibition', $4, $5, $6, $7, $8)", [reportId, s.m.id, s.x.owner_id, s.x.id, reason.id, cleanText(req.body?.note, safety.noteMaxChars) || null, reason.queue, ctx.now().toISOString()]);
      return reply.send({ ok: true, reportId });
    });

    // ---- yuhshi.com/exhibitions: only where the curator and every maker said so ----

    const cache = `public, max-age=${R.onSite.cacheSeconds}`;
    const onSite = async (x: Show | null) => {
      if (!x?.live || !x.on_site || standing(x.live, today()) !== 'open') return null;
      if ((await db.query("SELECT 1 FROM profile_modes WHERE user_id = $1 AND (private OR state = 'hidden')", [x.owner_id])).length) return null;
      const w = await walk(x, null);
      return w.works.length >= R.works.min ? w : null;
    };
    app.get('/v1/public/exhibitions', async (_req, reply) => {
      const items = [];
      for (const x of await db.query<Show>(`SELECT ${SHOW} FROM exhibitions WHERE live IS NOT NULL AND on_site ORDER BY live->>'opens' DESC, id LIMIT $1`, [R.listMax])) {
        const w = await onSite(x);
        if (w) items.push({ id: x.id, title: x.live!.title, closes: x.live!.closes, at: iso(x.decided_at), by: w.by, cover: w.works[0]!.pictures[0]! });
      }
      return reply.header('cache-control', cache).send({ ok: true, items });
    });
    app.get<{ Params: { id: string } }>('/v1/public/exhibitions/:id', async (req, reply) => {
      const x = await showOf(req.params.id);
      const w = await onSite(x);
      return w ? reply.header('cache-control', cache).send({ ok: true, exhibition: { id: x!.id, title: x!.live!.title, about: x!.live!.about, closes: x!.live!.closes, ...w } }) : fail(reply, 'notFound', NOTHING);
    });
    app.get<{ Params: { id: string; pid: string }; Querystring: { w?: string } }>('/v1/public/exhibitions/:id/pictures/:pid', async (req, reply) => {
      const w = await onSite(await showOf(req.params.id));
      const ok = w?.works.some((k) => k.pictures.some((p) => p.id === req.params.pid));
      return sendPicture(reply, ok ? await pictureOf(req.params.pid) : undefined, req.query.w, cache);
    });

    // ---- The Console: what waits to be read, and what people reported ----

    async function desk(staff: string) {
      const rows = await db.query<Show>(
        `SELECT ${SHOW} FROM exhibitions x WHERE state = 'waiting' OR (live IS NOT NULL AND EXISTS (SELECT 1 FROM reports r WHERE r.subject_kind = 'exhibition' AND r.subject_id = x.id AND (x.decided_at IS NULL OR r.created_at > x.decided_at))) ORDER BY sent_at LIMIT 60`);
      const items = [];
      for (const x of rows) {
        const works = (await worksOf(db, x.id)).filter((k) => k.answer === 'yes');
        const at = await hung(works.map((k) => k.piece_id));
        const names = await people(db, [x.owner_id, ...works.map((k) => k.maker_id)], ctx.now());
        const waiting = x.state === 'waiting';
        const show = waiting ? x : { ...x, ...x.live! };
        const label = new Map(waiting ? works.map((k) => [k.piece_id, k.label]) : x.live!.works.map((k) => [k.id, k.label]));
        items.push({
          id: x.id, at: iso(x.updated_at), waiting, changed: waiting && x.live !== null, title: show.title, about: show.about, opens: show.opens, closes: show.closes, onSite: x.on_site, owner: names.get(x.owner_id)?.username ?? null,
          canAct: x.owner_id !== staff && !works.some((k) => k.maker_id === staff),
          works: works.filter((k) => at.has(k.piece_id) && label.has(k.piece_id)).map((k) => { const a = at.get(k.piece_id)!; return { id: k.piece_id, title: a.p.title, part: a.p.part, about: a.p.about, label: label.get(k.piece_id)!, by: names.get(k.maker_id)?.username ?? null, pictures: a.pictures.map((p) => p.id) }; }),
          reports: await db.query<{ reason: string; note: string | null }>("SELECT reason, note FROM reports WHERE subject_kind = 'exhibition' AND subject_id = $1 AND ($2::timestamptz IS NULL OR created_at > $2) ORDER BY created_at LIMIT 20", [x.id, iso(x.decided_at)]),
        });
      }
      const steps = await db.query<{ did: string; title: string | null; reason: string | null; by: string | null; at: string | Date }>("SELECT s.did, x.title, s.reason, n.name AS by, s.at FROM exhibition_steps s LEFT JOIN exhibitions x ON x.id = s.exhibition_id LEFT JOIN usernames n ON n.owner_id = s.by_id AND n.status = 'current' ORDER BY s.n DESC LIMIT 20");
      return { ok: true, items, reasons: R.reasons, steps: steps.map((s) => ({ ...s, at: iso(s.at) })) };
    }
    app.get('/internal/v1/exhibitions', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, R.role as never);
      return staff ? reply.header('cache-control', 'no-store').send(await desk(staff)) : reply;
    });
    app.get<{ Params: { pid: string } }>('/internal/v1/exhibitions/pictures/:pid', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, R.role as never);
      if (!staff) return reply;
      const p = (await db.query<PiecePicture>("SELECT p.* FROM portfolio_pictures p JOIN exhibition_works k ON k.piece_id = p.piece_id AND k.answer = 'yes' WHERE p.id = $1 AND p.status = 'shown' LIMIT 1", [req.params.pid]))[0];
      return sendPicture(reply, p, '640', 'private, max-age=600');
    });
    app.post<{ Params: { id: string }; Body: { did?: unknown; at?: unknown; reason?: unknown; note?: unknown } }>('/internal/v1/exhibitions/:id', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, R.role as never);
      if (!staff) return reply;
      const x = await showOf(req.params.id);
      if (!x) return fail(reply, 'notFound', NOTHING);
      const works = await worksOf(db, x.id);
      if (x.owner_id === staff || works.some((k) => k.maker_id === staff)) return fail(reply, 'forbidden', 'You are in this exhibition, so someone else decides.');
      if (req.body?.at !== iso(x.updated_at)) return fail(reply, 'conflict', MOVED);
      const now = ctx.now().toISOString();
      const did = req.body?.did;
      const note = cleanText(req.body?.note, R.words.noteMax) || null;
      const reason = R.reasons.includes(String(req.body?.reason)) ? String(req.body?.reason) : null;
      let sql: string;
      let more: unknown[];
      if (did === 'approve' && x.state === 'waiting') {
        const at = await hung(works.map((k) => k.piece_id));
        const live: Live = { title: x.title, about: x.about, opens: x.opens, closes: x.closes, works: works.filter((k) => k.answer === 'yes' && at.has(k.piece_id)).map((k) => ({ id: k.piece_id, label: k.label })) };
        if (live.works.length < R.works.min) return fail(reply, 'conflict', 'A maker took a work back since it was sent. Send it back to the curator.');
        sql = "state = 'approved', live = $4, reason = NULL, note = NULL";
        more = [JSON.stringify(live)];
      } else if (did === 'keep' && x.live) {
        sql = 'note = note';
        more = [];
      } else if ((did === 'return' && x.state === 'waiting') || (did === 'take-down' && x.live)) {
        if (!reason) return fail(reply, 'invalid', 'Choose the reason. The curator reads it.', { field: 'reason' });
        sql = `state = 'returned', reason = $4, note = $5${did === 'take-down' ? ', live = NULL' : ''}`;
        more = [reason, note];
      } else return fail(reply, 'conflict', MOVED);
      const done = await db.transaction(async (tx) => {
        if (!(await tx.query(`UPDATE exhibitions SET ${sql}, decided_at = $3 WHERE id = $1 AND updated_at = $2 RETURNING id`, [x.id, iso(x.updated_at), now, ...more])).length) return false;
        await tx.query('INSERT INTO exhibition_steps (exhibition_id, did, reason, note, by_id, at) VALUES ($1, $2, $3, $4, $5, $6)', [x.id, did, reason, note, staff, now]);
        if (did !== 'keep') await notify(tx, { userId: x.owner_id, kind: 'show-answered', subject: `${x.id}:${now}`, now: ctx.now() });
        return true;
      });
      return done ? reply.send(await desk(staff)) : fail(reply, 'conflict', MOVED);
    });
  };
}
