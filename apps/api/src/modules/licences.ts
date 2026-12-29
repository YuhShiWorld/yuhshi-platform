/**
 * Licensing in YuhMarket (registers/market.v1.json licensing; owner, 2026-12-29; safety: apps/api/README.market.md): what is
 * sold for a use, a person's own licences and their proof page, and requests for a licence of its own between the person who
 * asks and the item's maker. Nobody else sees a request; how many ask or have a licence is never said.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { canLicense, bandOf, LICENCE_KINDS, licenceNumber, licensing as R, market as M, orderKindOf, pricesIn, SALE_WAYS, type LicencePlace, type LicenceTime, type Prices } from '@yuhshi/registers/market';
import { requireSession } from '../auth';
import { askById, closeAsk, RUNS, onlyRuns, type Ask, type Licence } from '../market/licences';
import { fail, type AppContext } from '../server';
import { pausedForReview } from './exchanges';
import { SHOWN } from './market';
import { notify } from './notifications';
import { offPlatform, people } from './posts';
import { blockedWith, cleanText } from './spaces';

const DAY = 86_400_000;
const PAGE = 24;
const iso = (d: string | Date | null) => (d ? new Date(d).toISOString() : null);
const NO_CONTACT = 'can’t share phone numbers, addresses, other apps, links or payment details.';
type Member = { id: string; age_checked_at: string | Date | null; country: string | null };
type Item = { id: string; owner_id: string; category: string; live: { title: string; category: string; prices: Prices; pictures: string[] } | null; takes_asks: boolean; only_licence: string | null; state: string; paused_at: string | Date | null; taken_down_at: string | Date | null };

export function licencesModule(ctx: AppContext) {
  const { db } = ctx;
  return async (app: FastifyInstance) => {
    async function who(req: FastifyRequest, reply: FastifyReply): Promise<Member | null> {
      const s = await requireSession(db, ctx.now(), req, reply);
      return s ? ((await db.query<Member>('SELECT id, age_checked_at, country FROM users WHERE id = $1', [s.userId]))[0] ?? null) : null;
    }
    const isShown = async (id: string) => (await db.query(`SELECT 1 FROM market_listings l WHERE l.id = $1 AND ${SHOWN}`, [id])).length > 0;
    const itemsOf = async (ids: string[]) => new Map((ids.length ? await db.query<Item>('SELECT * FROM market_listings WHERE id = ANY($1)', [[...new Set(ids)]]) : []).map((l) => [l.id, l]));
    /** The item as every line here shows it: its title, its picture and who made it. */
    async function thumbs(rows: Item[]) {
      const makers = await people(db, [...new Set(rows.map((l) => l.owner_id))], ctx.now());
      const firsts = rows.map((l) => l.live?.pictures[0]).filter((x): x is string => !!x);
      const pics = new Map((firsts.length ? await db.query<{ id: string; width: number; height: number }>("SELECT id, width, height FROM market_previews WHERE id = ANY($1) AND status = 'shown'", [firsts]) : []).map((p) => [p.id, p]));
      return new Map(
        rows.map((l) => {
          const s = makers.get(l.owner_id);
          const c = M.groups.flatMap((g) => g.categories).find((x) => x.id === l.live?.category);
          return [l.id, { id: l.id, title: l.live?.title ?? '', category: l.live?.category ?? l.category, preview: c?.preview ?? 'image', picture: pics.get(l.live?.pictures[0] ?? '') ?? null, seller: { userId: l.owner_id, username: s?.username ?? null, displayName: s?.displayName ?? null, country: s?.country ?? null } }];
        }),
      );
    }

    // What is sold for a use: newest first, at its price for that licence where this person lives.
    app.get<{ Querystring: { kind?: string; group?: string; before?: string } }>('/v1/market/licensing', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const kind = LICENCE_KINDS.find((k) => k === req.query.kind);
      if (!kind) return fail(reply, 'invalid', 'Choose what you will use it for.', { field: 'use' });
      const blocked = await blockedWith(db, m.id);
      const group = new Set<string>(M.groups.find((g) => g.id === req.query.group)?.categories.map((c) => c.id) ?? []);
      const all = (await db.query<Item>(`SELECT l.* FROM market_listings l WHERE ${SHOWN} ORDER BY l.listed_at DESC, l.id DESC LIMIT 2000`)).filter((l) => l.owner_id !== m.id && !blocked.has(l.owner_id) && (kind === 'own' ? l.takes_asks && canLicense(l.live!.category) : l.live!.prices[kind] !== undefined));
      // Only the groups that have something, so no choice leads to an empty page.
      const groups = M.groups.filter((g) => all.some((l) => g.categories.some((c) => c.id === l.live!.category))).map((g) => g.id);
      const rows = group.size ? all.filter((l) => group.has(l.live!.category)) : all;
      const from = req.query.before ? rows.findIndex((l) => l.id === req.query.before) + 1 : 0;
      const page = rows.slice(from, from + PAGE);
      const t = await thumbs(page);
      const band = bandOf(m.country);
      return reply.send({ ok: true, groups, more: rows.length > from + PAGE, items: page.map((l) => ({ ...t.get(l.id)!, price: kind === 'own' ? null : pricesIn(l.live!.prices, band)[kind]!, currency: M.listing.price.currency })) });
    });

    // ---- A person's own licences ----
    type Kept = Licence & { runs: boolean };
    const view = (c: Kept, item: unknown) => ({ id: c.id, number: c.number, kind: c.kind, item, what: c.what, place: c.place, length: c.length, only: c.only_one, videos: c.videos, at: iso(c.at), until: iso(c.until), runs: c.runs, shown: c.shown, named: c.named, orderId: c.order_id });
    app.get('/v1/market/licences', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const rows = await db.query<Kept>(`SELECT c.*, ${RUNS('$2')} AS runs FROM market_licences c WHERE c.holder_id = $1 ORDER BY c.at DESC, c.id DESC LIMIT 500`, [m.id, ctx.now().toISOString()]);
      const t = await thumbs([...(await itemsOf(rows.map((r) => r.listing_id))).values()]);
      return reply.send({ ok: true, licences: rows.map((c) => view(c, t.get(c.listing_id))) });
    });
    // Its proof page on or off, and its holder's public name on it.
    app.post<{ Params: { id: string }; Body: { shown?: unknown; named?: unknown } }>('/v1/market/licences/:id', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const b = req.body ?? {};
      const r = await db.query(`UPDATE market_licences c SET shown = coalesce($3, shown), named = CASE WHEN $3 = false THEN false ELSE coalesce($4, named) END WHERE c.id = $1 AND c.holder_id = $2 AND ${RUNS('$5')} RETURNING c.id`, [
        req.params.id, m.id, typeof b.shown === 'boolean' ? b.shown : null, typeof b.named === 'boolean' ? b.named : null, ctx.now().toISOString(),
      ]);
      return r.length ? reply.send({ ok: true }) : fail(reply, 'notFound', 'This licence has ended.');
    });
    /** yuhshi.com/licence/{number}. Off, ended, taken down and never made answer the same. */
    app.get<{ Params: { number: string } }>('/v1/public/licences/:number', async (req, reply) => {
      const number = licenceNumber(req.params.number);
      const c = number
        ? (await db.query<Licence>(`SELECT c.* FROM market_licences c JOIN market_listings l ON l.id = c.listing_id WHERE c.number = $1 AND c.shown AND NOT (l.taken_down_at IS NOT NULL AND l.state <> 'removed') AND ${RUNS('$2')}`, [number, ctx.now().toISOString()]))[0]
        : undefined;
      if (!c) return fail(reply, 'notFound', 'There is no licence to show here.');
      const l = (await itemsOf([c.listing_id])).get(c.listing_id)!;
      const names = await people(db, [l.owner_id, c.holder_id], ctx.now());
      return reply.header('cache-control', 'no-store').header('x-robots-tag', 'noindex').send({
        ok: true,
        licence: { number: c.number, kind: c.kind, title: l.live?.title ?? '', maker: names.get(l.owner_id)?.displayName ?? null, terms: c.terms, what: c.what, place: c.place, length: c.length, only: c.only_one, at: iso(c.at), until: iso(c.until), name: c.named ? (names.get(c.holder_id)?.displayName ?? null) : null },
      });
    });

    // ---- A licence of its own ----
    app.get<{ Params: { id: string } }>('/v1/market/items/:id/licence-asks', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const l = (await itemsOf([req.params.id])).get(req.params.id);
      if (!l?.live || !(await isShown(l.id)) || (await blockedWith(db, m.id)).has(l.owner_id)) return fail(reply, 'notFound', 'This item isn’t available.');
      const open = (await db.query<Ask>("SELECT * FROM market_licence_asks WHERE listing_id = $1 AND asker_id = $2 AND state IN ('asked', 'priced')", [l.id, m.id]))[0];
      return reply.send({ ok: true, item: (await thumbs([l])).get(l.id), takes: l.takes_asks && canLicense(l.live.category) && l.owner_id !== m.id, sound: M.groups.find((g) => g.id === 'music-audio')?.categories.some((c) => c.id === l.live!.category) ?? false, open: open?.id ?? null });
    });
    app.post<{ Params: { id: string }; Body: { what?: unknown; place?: unknown; length?: unknown; only?: unknown; videos?: unknown } }>('/v1/market/items/:id/licence-asks', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      if (!m.age_checked_at) return fail(reply, 'ageCheckNeeded', 'Check your age first. YuhMarket is for adults.');
      const l = (await itemsOf([req.params.id])).get(req.params.id);
      if (!l?.live || !(await isShown(l.id)) || (await blockedWith(db, m.id)).has(l.owner_id)) return fail(reply, 'notFound', 'This item isn’t available.');
      if (l.owner_id === m.id) return fail(reply, 'invalid', 'This is your own item.');
      if (!l.takes_asks || !canLicense(l.live.category)) return fail(reply, 'forbidden', 'This maker doesn’t take requests for this item.');
      if (await pausedForReview(db, m.id)) return fail(reply, 'forbidden', 'This is paused while a person reviews your account.');
      const b = req.body ?? {};
      const what = cleanText(b.what, R.own.whatMax);
      if (what.length < R.own.whatMin) return fail(reply, 'invalid', 'Say what it is for, in a sentence or two.', { field: 'what' });
      if (what.length > R.own.whatMax) return fail(reply, 'invalid', `Keep it under ${R.own.whatMax} characters.`, { field: 'what' });
      if (offPlatform(what)) return fail(reply, 'invalid', `What it is for ${NO_CONTACT}`, { field: 'what' });
      if (!R.own.places.includes(b.place as string)) return fail(reply, 'invalid', 'Choose where people will see it.', { field: 'place' });
      if (typeof b.length !== 'string' || !Object.hasOwn(R.own.times, b.length)) return fail(reply, 'invalid', 'Choose for how long.', { field: 'length' });
      if ((await db.query("SELECT 1 FROM market_licence_asks WHERE listing_id = $1 AND asker_id = $2 AND state IN ('asked', 'priced')", [l.id, m.id])).length) return fail(reply, 'conflict', 'You have already asked. Wait for the answer, or take it back.');
      const open = Number((await db.query<{ n: string | number }>("SELECT count(*) AS n FROM market_licence_asks WHERE asker_id = $1 AND state IN ('asked', 'priced')", [m.id]))[0]!.n);
      if (open >= R.own.openAsks) return fail(reply, 'rateLimited', `You can wait for ${R.own.openAsks} answers at a time. Close one first.`);
      const now = ctx.now();
      const id = newId('licenceAsk', now.getTime());
      await db.transaction(async (tx) => {
        await tx.query('INSERT INTO market_licence_asks (id, listing_id, asker_id, maker_id, what, place, length, only_one, videos, created_at, moved_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $10)', [id, l.id, m.id, l.owner_id, what, b.place as LicencePlace, b.length as LicenceTime, b.only === true, b.videos === true, now.toISOString()]);
        await notify(tx, { userId: l.owner_id, kind: 'licence-moved', subject: id, actorId: m.id, now });
      });
      return reply.status(201).send({ ok: true, id });
    });
    async function asksFor(rows: Ask[], me: string) {
      const t = await thumbs([...(await itemsOf(rows.map((r) => r.listing_id))).values()]);
      const others = await people(db, [...new Set(rows.flatMap((a) => [a.asker_id, a.maker_id]))], ctx.now());
      return rows.map((a) => {
        const role = a.asker_id === me ? ('asker' as const) : ('maker' as const);
        const o = others.get(role === 'asker' ? a.maker_id : a.asker_id);
        const over = a.state === 'priced' && new Date(a.good_until!) <= ctx.now();
        return {
          id: a.id, role, item: t.get(a.listing_id), other: { userId: role === 'asker' ? a.maker_id : a.asker_id, username: o?.username ?? null, displayName: o?.displayName ?? null, country: o?.country ?? null },
          what: a.what, place: a.place, length: a.length, only: a.only_one, videos: a.videos, state: over ? 'closed' : a.state, why: over ? 'price-ended' : a.closed_why, price: a.price, currency: M.listing.price.currency,
          gets: role === 'maker' && a.price ? Math.floor((a.price * 90) / 100) : null, goodUntil: iso(a.good_until), answerBy: iso(new Date(new Date(a.created_at).getTime() + R.own.answerDays * DAY)), licenceId: role === 'asker' ? a.licence_id : null, at: iso(a.created_at),
        };
      });
    }
    app.get<{ Querystring: { as?: string; item?: string } }>('/v1/market/licence-asks', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const blocked = await blockedWith(db, m.id);
      const rows = (await db.query<Ask>(`SELECT * FROM market_licence_asks WHERE ${req.query.as === 'maker' ? 'maker_id' : 'asker_id'} = $1 AND ($2::text IS NULL OR listing_id = $2) ORDER BY moved_at DESC, id DESC LIMIT 200`, [m.id, req.query.item ?? null])).filter((a) => !blocked.has(a.asker_id === m.id ? a.maker_id : a.asker_id));
      return reply.send({ ok: true, asks: await asksFor(rows, m.id) });
    });
    async function mine(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply): Promise<{ m: Member; a: Ask } | null> {
      const m = await who(req, reply);
      if (!m) return null;
      const a = await askById(db, req.params.id);
      const other = a && (a.asker_id === m.id ? a.maker_id : a.maker_id === m.id ? a.asker_id : null);
      if (!a || !other || (await blockedWith(db, m.id)).has(other)) return fail(reply, 'notFound', 'This request isn’t here.'), null;
      return { m, a };
    }
    const one = async (reply: FastifyReply, id: string, me: string) => reply.send({ ok: true, ask: (await asksFor([(await askById(db, id))!], me))[0] });
    app.get<{ Params: { id: string } }>('/v1/market/licence-asks/:id', async (req, reply) => {
      const x = await mine(req, reply);
      return x ? one(reply, x.a.id, x.m.id) : reply;
    });
    app.post<{ Params: { id: string }; Body: { price?: unknown } }>('/v1/market/licence-asks/:id/price', async (req, reply) => {
      const x = await mine(req, reply);
      if (!x) return reply;
      if (x.a.maker_id !== x.m.id) return fail(reply, 'forbidden', 'Only the item’s maker names the price.');
      const price = req.body?.price;
      if (typeof price !== 'number' || !Number.isInteger(price) || price < R.own.minCents || price > R.own.maxCents) return fail(reply, 'invalid', `Write a price from $${R.own.minCents / 100} to $${(R.own.maxCents / 100).toLocaleString('en-US')}.`, { field: 'price' });
      if (!(await isShown(x.a.listing_id))) return fail(reply, 'conflict', 'This item isn’t on sale. Put it back on sale first.');
      const now = ctx.now();
      const done = await db.transaction(async (tx) => {
        const r = await tx.query("UPDATE market_licence_asks SET state = 'priced', price = $2, good_until = $3, moved_at = $4 WHERE id = $1 AND state = 'asked' RETURNING id", [x.a.id, price, new Date(now.getTime() + R.own.quoteDays * DAY).toISOString(), now.toISOString()]);
        if (r.length) await notify(tx, { userId: x.a.asker_id, kind: 'licence-moved', subject: x.a.id, actorId: x.m.id, now });
        return r.length > 0;
      });
      return done ? one(reply, x.a.id, x.m.id) : fail(reply, 'conflict', 'This request has already been answered.');
    });
    app.post<{ Params: { id: string } }>('/v1/market/licence-asks/:id/no', async (req, reply) => {
      const x = await mine(req, reply);
      if (!x) return reply;
      const done = await db.transaction((tx) => closeAsk(tx, ctx.now(), x.a, x.a.maker_id === x.m.id ? 'maker-no' : 'asker-no', x.m.id));
      return done ? one(reply, x.a.id, x.m.id) : fail(reply, 'conflict', 'This request is already closed.');
    });

    // The maker's side of one item: whether people can ask, and whether someone is the only one now.
    async function own(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply): Promise<{ m: Member; l: Item } | null> {
      const m = await who(req, reply);
      if (!m) return null;
      const l = (await db.query<Item>("SELECT * FROM market_listings WHERE id = $1 AND owner_id = $2 AND state <> 'removed'", [req.params.id, m.id]))[0];
      return l ? { m, l } : (fail(reply, 'notFound', 'This item isn’t here.'), null);
    }
    const side = async (reply: FastifyReply, l: Item) => {
      const only = await onlyRuns(db, l.id, ctx.now());
      return reply.send({ ok: true, may: canLicense(l.live?.category ?? l.category), takes: l.takes_asks, only: only ? { until: iso(only.until) } : null, licence: SALE_WAYS.some((w) => orderKindOf(w) === 'licence' && l.live?.prices[w] !== undefined) });
    };
    app.get<{ Params: { id: string } }>('/v1/market/listings/:id/licensing', async (req, reply) => {
      const x = await own(req, reply);
      return x ? side(reply, x.l) : reply;
    });
    app.post<{ Params: { id: string }; Body: { takes?: unknown } }>('/v1/market/listings/:id/licensing', async (req, reply) => {
      const x = await own(req, reply);
      if (!x) return reply;
      if (!canLicense(x.l.live?.category ?? x.l.category)) return fail(reply, 'invalid', 'Items of this kind aren’t sold by licence.');
      await db.query('UPDATE market_listings SET takes_asks = $2 WHERE id = $1', [x.l.id, req.body?.takes === true]);
      return side(reply, { ...x.l, takes_asks: req.body?.takes === true });
    });
  };
}
