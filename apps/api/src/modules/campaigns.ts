import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { isId, newId } from '@yuhshi/contracts';
import { appendToStream, type Db } from '@yuhshi/db';
import { isCountryCode } from '@yuhshi/geo';
import { languageCodes, reportReason } from '@yuhshi/registers';
import { briefFlags, campaign as R, campaignCost, campaignFee, campaignKept, daySponsorFrom, isCampaignCategory, isCampaignPost } from '@yuhshi/registers/campaign';
import { requireSession } from '../auth';
import { ads as ADS, rightsDay } from '@yuhshi/registers/ads';
import { endLentAds } from '../ads';
import { addVideo, applyEnds, CAMPAIGN, campaignById, closeCampaign, lentOf, looksAfter, movedPlace, onBrandSide, placeById, settlePosting, taken, takeVideos, TAKES, videosOf, WORKING, type Campaign, type Place } from '../campaigns';
import { serveStored } from '../large-files';
import { cancelOrder, orderById, receive, recordStep, type Order } from '../market/orders';
import { orgById } from '../orgs';
import { fail, type AppContext } from '../server';
import { requireStaffRole } from '../staff';
import { pausedForReview } from './exchanges';
import { notify } from './notifications';
import { applyVideoOp, offPlatform, people } from './posts';
import { blockedWith, cleanText } from './spaces';

/**
 * YuhCampaign (registers/campaign.v1.json): briefs a business posts, creators who apply, the one page a business and a
 * creator share while the work is made, and the staff who check every brief. Owners and admins look after a business's
 * briefs. Nothing here ever says how many people applied, watched or liked.
 */
const ROLE = 'content';
const DAY = 86_400_000;
const B = R.brief;
const REASONS = R.reasons as string[];
const CLEAR = 'can’t share phone numbers, addresses, other apps, links or payment details. Everything stays in YuhCampaign.';
const iso = (d: string | Date | null) => (d ? new Date(d).toISOString() : null);
const dayOf = (d: Date) => d.toISOString().slice(0, 10);
const inList = (v: unknown, ok: (x: unknown) => boolean, max: number): string[] | null => (Array.isArray(v) && v.length <= max && v.every(ok) ? [...new Set(v as string[])] : null);
/** The first words of something longer, stopped after a whole word. */
const opening = (t: string): string => {
  const one = [...t.replace(/\s+/g, ' ').trim()];
  if (one.length <= 100) return one.join('');
  const cut = one.slice(0, 100).join('');
  return `${cut.includes(' ') ? cut.slice(0, cut.lastIndexOf(' ')) : cut}…`;
};
type Member = { id: string; country: string | null; languages: string[]; age_checked_at: string | Date | null; plan: string };

export function campaignsModule(ctx: AppContext) {
  const { db } = ctx;
  return async (app: FastifyInstance) => {
    const none = (reply: FastifyReply) => (fail(reply, 'notFound', 'There is nothing here.'), null);
    async function who(req: FastifyRequest, reply: FastifyReply): Promise<Member | null> {
      const s = await requireSession(db, ctx.now(), req, reply);
      return s ? ((await db.query<Member>('SELECT id, country, languages, age_checked_at, pass_plan AS plan FROM users WHERE id = $1', [s.userId]))[0] ?? null) : null;
    }
    const checked = async (userId: string) => (await db.query('SELECT 1 FROM market_sellers WHERE user_id = $1 AND approved_at IS NOT NULL AND paused_at IS NULL', [userId])).length > 0;
    const isOpen = (c: Campaign) => c.state === 'open' && applyEnds(c) > ctx.now();
    const card = async (c: Campaign, m: Member) => ({
      id: c.id, orgId: c.org_id, brand: c.brand, logo: c.org_id ? ((await db.query<{ id: string }>("SELECT id FROM profile_photos WHERE live_id = $1 AND kind = 'logo' AND status = 'shown' ORDER BY created_at DESC LIMIT 1", [c.org_id]))[0]?.id ?? null) : null,
      title: c.title, line: opening(c.brief), lang: c.lang, category: c.category, post: { kind: c.post_kind, count: c.post_count, days: c.post_days }, changes: c.changes, countries: c.countries, languages: c.languages, payCents: c.pay_cents, youGetCents: campaignKept(c.pay_cents, m.plan), applyBy: c.apply_by,
      place: (await db.query<{ id: string; state: string }>('SELECT id, state FROM campaign_places WHERE campaign_id = $1 AND user_id = $2', [c.id, m.id]))[0] ?? null,
    });

    // ---- Looking ----

    /** Briefs this person can apply to: their country, not across a block, with a place left. */
    app.get<{ Querystring: { category?: string; after?: string } }>('/v1/campaigns', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const blocked = await blockedWith(db, m.id);
      const rows = (await db.query<Campaign & { taken: string | number }>(`SELECT ${CAMPAIGN}, (SELECT count(*) FROM campaign_places p WHERE p.campaign_id = campaigns.id AND p.state IN (${TAKES.map((s) => `'${s}'`).join(', ')})) AS taken FROM campaigns WHERE state = 'open' AND org_id IS NOT NULL AND apply_by >= $1::date ORDER BY opened_at DESC, id DESC LIMIT 1000`, [dayOf(ctx.now())]))
        .filter((c) => Number(c.taken) < c.places && !(c.maker_id && blocked.has(c.maker_id)) && (!c.countries.length || (m.country !== null && c.countries.includes(m.country))) && (!req.query.category || c.category === req.query.category));
      const fits = (c: Campaign) => (c.countries.length ? 1 : 0) + (c.languages.some((l) => m.languages.includes(l)) ? 1 : 0);
      const sorted = rows.map((c, i) => ({ c, i })).sort((a, b) => fits(b.c) - fits(a.c) || a.i - b.i).map((x) => x.c);
      const from = req.query.after ? sorted.findIndex((c) => c.id === req.query.after) + 1 : 0;
      const brands = await db.query<{ id: string }>("SELECT org_id AS id FROM org_people WHERE user_id = $1 AND state = 'in' AND role IN ('owner', 'admin') LIMIT 1", [m.id]);
      return reply.send({ ok: true, items: await Promise.all(sorted.slice(from, from + 24).map((c) => card(c, m))), more: sorted.length > from + 24, brand: brands.length > 0 });
    });

    /** What this person applied to and makes, with everything there is to post and by when. */
    app.get('/v1/campaigns/mine', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const rows = await db.query<Place>("SELECT * FROM campaign_places WHERE user_id = $1 AND state <> 'withdrawn' ORDER BY moved_at DESC, id DESC LIMIT 300", [m.id]);
      const items = [];
      for (const p of rows) {
        const c = (await db.query<Campaign>(`SELECT ${CAMPAIGN} FROM campaigns WHERE id = $1`, [p.campaign_id]))[0]!;
        const o = p.order_id ? await orderById(db, p.order_id) : null;
        items.push({ id: p.id, campaignId: c.id, title: c.title, brand: c.brand, state: p.state, step: o?.step ?? null, post: { kind: c.post_kind, count: c.post_count }, dueAt: iso(p.due_at), late: Boolean(p.late_at), youGetCents: o?.seller_gets ?? campaignKept(c.pay_cents, m.plan), isNew: p.creator_new, at: iso(p.moved_at) });
      }
      return reply.send({ ok: true, items });
    });

    /** Their own videos: up to 3 to show with an application, or the ones made for a campaign. */
    app.get<{ Querystring: { place?: string } }>('/v1/campaigns/videos', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const p = req.query.place ? await placeById(db, req.query.place) : null;
      const c = p?.user_id === m.id ? await campaignById(db, p.campaign_id) : null;
      const rows = c
        ? await db.query("SELECT id, coalesce(title, description, '') AS title, format, seconds, visibility FROM video_posts WHERE owner_id = $1 AND format = $2 AND status IN ('checking', 'held', 'review', 'posted') AND created_at >= $3 AND id NOT IN (SELECT video_id FROM campaign_videos) ORDER BY created_at DESC LIMIT 60", [m.id, c.post_kind, new Date(p!.created_at).toISOString()])
        : await db.query("SELECT id, coalesce(title, description, '') AS title, format, seconds, visibility FROM video_posts WHERE owner_id = $1 AND format IN ('glints', 'sagas') AND status = 'posted' AND visibility = 'everyone' ORDER BY posted_at DESC LIMIT 60", [m.id]);
      return reply.send({ ok: true, videos: rows.map((v) => ({ id: v.id, title: v.title, format: v.format, seconds: Math.round(Number(v.seconds)), everyone: v.visibility === 'everyone' })) });
    });

    // ---- A business's briefs ----

    async function forOrg(req: FastifyRequest, reply: FastifyReply, orgId: unknown): Promise<Member | null> {
      const m = await who(req, reply);
      if (!m) return null;
      return typeof orgId === 'string' && (await looksAfter(db, orgId, m.id)) ? m : none(reply);
    }
    async function forBrief(req: FastifyRequest, reply: FastifyReply): Promise<{ m: Member; c: Campaign } | null> {
      const c = await campaignById(db, (req.params as { id: string }).id);
      const m = await forOrg(req, reply, c?.org_id ?? null);
      return m && c ? { m, c } : null;
    }
    const missing = (c: Campaign) => [c.title.length < B.titleMin && 'title', c.brief.length < B.wordsMin && 'brief', applyEnds(c) <= ctx.now() && 'applyBy'].filter((x): x is string => !!x);
    async function brandView(c: Campaign, m: Member) {
      const fresh = (await db.query("SELECT 1 FROM campaign_places WHERE campaign_id = $1 AND brand_new AND state <> 'withdrawn' LIMIT 1", [c.id])).length > 0;
      const used = await taken(db, c.id);
      return { ...(await card(c, m)), brief: c.brief, places: c.places, placesLeft: Math.max(0, c.places - used), feeCents: campaignFee(c.pay_cents), costCents: campaignCost(c.pay_cents), state: c.state, over: c.state === 'open' && applyEnds(c) <= ctx.now(), reason: c.reason, note: c.note, missing: missing(c), isNew: fresh, canChange: ['draft', 'team', 'declined'].includes(c.state) || (c.state === 'open' && !(await db.query('SELECT 1 FROM campaign_places WHERE campaign_id = $1 LIMIT 1', [c.id])).length) };
    }
    const sendBrief = async (reply: FastifyReply, id: string, m: Member) => reply.send({ ok: true, brief: await brandView((await campaignById(db, id))!, m) });

    app.get<{ Querystring: { org?: string } }>('/v1/campaigns/brand', async (req, reply) => {
      const m = await forOrg(req, reply, req.query.org);
      if (!m) return reply;
      const rows = await db.query<Campaign>(`SELECT ${CAMPAIGN} FROM campaigns WHERE org_id = $1 AND state <> 'gone' ORDER BY created_at DESC, id DESC LIMIT 200`, [req.query.org]);
      return reply.send({ ok: true, orgId: req.query.org, name: (await orgById(db, req.query.org!))!.name, daySponsorFrom, test: ctx.environment === 'test', briefs: await Promise.all(rows.map((c) => brandView(c, m))) });
    });

    function read(b: Record<string, unknown>): { set: Record<string, unknown> } | { field: string; message: string } {
      const set: Record<string, unknown> = {};
      const no = (field: string, message: string) => ({ field, message });
      const whole = (v: unknown, min: number, max: number) => Number.isInteger(v) && Number(v) >= min && Number(v) <= max;
      for (const [key, max] of [['title', B.titleMax], ['brief', B.wordsMax]] as const) {
        if (b[key] === undefined) continue;
        const t = cleanText(b[key], max);
        if ([...t].length > max) return no(key, `Keep it under ${max} characters.`);
        if (offPlatform(t)) return no(key, `A brief ${CLEAR}`);
        set[key] = key === 'title' ? t.replace(/\s+/g, ' ') : t;
      }
      if (b.lang !== undefined) {
        if (!(languageCodes as readonly unknown[]).includes(b.lang)) return no('lang', 'Choose the language the brief is written in.');
        set.lang = b.lang;
      }
      if (b.category !== undefined) {
        if (!isCampaignCategory(b.category)) return no('category', 'Choose what it is about.');
        set.category = b.category;
      }
      if (b.postKind !== undefined) {
        if (!isCampaignPost(b.postKind)) return no('postKind', 'Choose what they post.');
        set.post_kind = b.postKind;
      }
      if (b.postCount !== undefined) {
        if (!whole(b.postCount, 1, R.post.maxEach)) return no('postCount', `Choose 1 to ${R.post.maxEach}.`);
        set.post_count = b.postCount;
      }
      if (b.postDays !== undefined) {
        if (!R.post.days.includes(b.postDays as number)) return no('postDays', 'Choose how long they have.');
        set.post_days = b.postDays;
      }
      if (b.changes !== undefined) {
        if (!whole(b.changes, 0, R.changesMax)) return no('changes', `Choose 0 to ${R.changesMax}.`);
        set.changes = b.changes;
      }
      if (b.places !== undefined) {
        if (!whole(b.places, R.places.min, R.places.max)) return no('places', `Write how many creators, ${R.places.min} to ${R.places.max}.`);
        set.places = b.places;
      }
      if (b.payCents !== undefined) {
        if (!whole(b.payCents, R.pay.minCents, R.pay.maxCents)) return no('payCents', `Write an amount from $${R.pay.minCents / 100} to $${(R.pay.maxCents / 100).toLocaleString('en-US')}.`);
        set.pay_cents = b.payCents;
      }
      if (b.applyBy !== undefined) {
        const today = ctx.now().getTime();
        const ok = typeof b.applyBy === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.applyBy) && !Number.isNaN(Date.parse(b.applyBy)) && dayOf(new Date(b.applyBy)) === b.applyBy && b.applyBy > dayOf(new Date(today)) && b.applyBy <= dayOf(new Date(today + R.applyDays.max * DAY));
        if (!ok) return no('applyBy', `Choose a day from tomorrow, up to ${R.applyDays.max} days ahead.`);
        set.apply_by = b.applyBy;
      }
      if (b.countries !== undefined) {
        const l = inList(b.countries, (x) => typeof x === 'string' && isCountryCode(x), 248);
        if (!l) return no('countries', 'Choose countries from the list.');
        set.countries = l;
      }
      if (b.languages !== undefined) {
        const l = inList(b.languages, (x) => (languageCodes as readonly unknown[]).includes(x), 20);
        if (!l) return no('languages', 'Choose up to 20 languages from the list.');
        set.languages = l;
      }
      return { set };
    }
    app.post<{ Body: Record<string, unknown> }>('/v1/campaigns', async (req, reply) => {
      const m = await forOrg(req, reply, req.body?.org);
      if (!m) return reply;
      if (!m.age_checked_at) return fail(reply, 'ageCheckNeeded', 'Check your age first. Paid work between people on YuhShi is for adults.');
      const org = (await orgById(db, req.body.org as string))!;
      if ((await db.query("SELECT 1 FROM campaigns WHERE org_id = $1 AND state NOT IN ('closed', 'gone')", [org.id])).length >= B.openPerBusiness) return fail(reply, 'rateLimited', `A business can have up to ${B.openPerBusiness} briefs at a time. Close one first.`);
      const r = read(req.body);
      if ('field' in r) return fail(reply, 'invalid', r.message, { field: r.field });
      const now = ctx.now();
      const id = newId('campaign', now.getTime());
      const row = { lang: 'en', category: 'other', post_kind: 'glints', post_count: 1, post_days: 14, changes: 1, pay_cents: 5000, places: 1, apply_by: dayOf(new Date(now.getTime() + 14 * DAY)), ...r.set, id, org_id: org.id, maker_id: m.id, brand: org.name, created_at: now.toISOString(), updated_at: now.toISOString() };
      const cols = Object.keys(row);
      await db.query(`INSERT INTO campaigns (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')})`, Object.values(row));
      reply.status(201);
      return sendBrief(reply, id, m);
    });
    app.put<{ Params: { id: string }; Body: Record<string, unknown> }>('/v1/campaigns/:id', async (req, reply) => {
      const x = await forBrief(req, reply);
      if (!x) return reply;
      const r = read(req.body ?? {});
      if ('field' in r) return fail(reply, 'invalid', r.message, { field: r.field });
      // People applied to what it said. Until then it can change, and is checked again.
      const cols = Object.keys(r.set);
      const done = await db.query(`UPDATE campaigns SET ${cols.map((k, i) => `${k} = $${i + 3}, `).join('')} state = 'draft', reason = NULL, note = NULL, updated_at = $2 WHERE id = $1 AND (state IN ('draft', 'team', 'declined') OR (state = 'open' AND NOT EXISTS (SELECT 1 FROM campaign_places p WHERE p.campaign_id = campaigns.id))) RETURNING id`, [x.c.id, ctx.now().toISOString(), ...Object.values(r.set)]);
      if (!done.length) return fail(reply, 'conflict', 'Creators have applied to this brief, so it can’t change. Close it and make a new one.');
      return sendBrief(reply, x.c.id, x.m);
    });
    app.post<{ Params: { id: string } }>('/v1/campaigns/:id/send', async (req, reply) => {
      const x = await forBrief(req, reply);
      if (!x) return reply;
      if (x.c.state !== 'draft' && x.c.state !== 'declined') return fail(reply, 'conflict', 'This brief is already sent.');
      const need = missing(x.c);
      if (need.length) return fail(reply, 'invalid', need[0] === 'applyBy' ? 'Choose a later last day to apply.' : 'Finish the parts marked below first.', { field: need[0]! });
      const now = ctx.now().toISOString();
      await db.query("UPDATE campaigns SET state = 'team', reason = NULL, note = NULL, brand = (SELECT name FROM orgs WHERE id = org_id), sent_at = $2, updated_at = $2 WHERE id = $1", [x.c.id, now]);
      return sendBrief(reply, x.c.id, x.m);
    });
    app.post<{ Params: { id: string } }>('/v1/campaigns/:id/close', async (req, reply) => {
      const x = await forBrief(req, reply);
      if (!x) return reply;
      if (x.c.state === 'open') await db.transaction((tx) => closeCampaign(tx, ctx.now(), x.c.id));
      return sendBrief(reply, x.c.id, x.m);
    });
    app.delete<{ Params: { id: string } }>('/v1/campaigns/:id', async (req, reply) => {
      const x = await forBrief(req, reply);
      if (!x) return reply;
      if (!['draft', 'team', 'declined'].includes(x.c.state)) return fail(reply, 'conflict', 'Close this brief instead: creators have seen it.');
      await db.query("UPDATE campaigns SET state = 'gone', title = '', brief = '', updated_at = $2 WHERE id = $1", [x.c.id, ctx.now().toISOString()]);
      return reply.send({ ok: true });
    });
    /** Who applied and who is making something, for the business. Never a creator's numbers. */
    app.get<{ Params: { id: string } }>('/v1/campaigns/:id/creators', async (req, reply) => {
      const x = await forBrief(req, reply);
      if (!x) return reply;
      const blocked = await blockedWith(db, x.m.id);
      const rows = (await db.query<Place>("SELECT * FROM campaign_places WHERE campaign_id = $1 AND state <> 'withdrawn' ORDER BY created_at, id", [x.c.id])).filter((p) => p.order_id || !blocked.has(p.user_id));
      const by = await people(db, rows.map((p) => p.user_id), ctx.now());
      return reply.send({ ok: true, brief: await brandView(x.c, x.m), creators: rows.map((p) => ({ id: p.id, state: p.state, person: by.get(p.user_id) ?? null, line: opening(p.words), dueAt: iso(p.due_at), late: Boolean(p.late_at), isNew: p.brand_new })) });
    });

    // ---- One brief, for creators ----

    app.get<{ Params: { id: string } }>('/v1/campaigns/:id', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const c = await campaignById(db, req.params.id);
      if (!c) return none(reply) ?? reply;
      const mine = (await db.query('SELECT 1 FROM campaign_places WHERE campaign_id = $1 AND user_id = $2', [c.id, m.id])).length > 0;
      const own = c.org_id ? await looksAfter(db, c.org_id, m.id) : false;
      if (!own && !mine && (c.state !== 'open' || (c.maker_id && (await blockedWith(db, m.id)).has(c.maker_id)))) return none(reply) ?? reply;
      const why = !isOpen(c) ? 'closed' : (await taken(db, c.id)) >= c.places ? 'full' : own ? 'own' : c.countries.length && !(m.country && c.countries.includes(m.country)) ? 'country' : !m.age_checked_at ? 'age' : !(await checked(m.id)) ? 'checks' : null;
      return reply.send({ ok: true, brief: { ...(await card(c, m)), brief: c.brief, cannot: why, own } });
    });
    app.post<{ Params: { id: string }; Body: { words?: unknown; samples?: unknown } }>('/v1/campaigns/:id/apply', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const c = await campaignById(db, req.params.id);
      if (!c || !c.org_id || (c.maker_id && (await blockedWith(db, m.id)).has(c.maker_id))) return none(reply) ?? reply;
      if (!isOpen(c) || (await taken(db, c.id)) >= c.places) return fail(reply, 'conflict', 'This brief is closed to new creators.');
      if (await looksAfter(db, c.org_id, m.id)) return fail(reply, 'invalid', 'This is your own business’s brief.');
      if (c.countries.length && !(m.country && c.countries.includes(m.country))) return fail(reply, 'forbidden', 'This brief is for creators in other countries.');
      if (!m.age_checked_at) return fail(reply, 'ageCheckNeeded', 'Check your age first. Paid work between people on YuhShi is for adults.');
      if (!(await checked(m.id))) return fail(reply, 'forbidden', 'Finish the seller checks first, so you can be paid.', { field: 'checks' });
      if (await pausedForReview(db, m.id)) return fail(reply, 'forbidden', 'This is paused while a person reviews your account.');
      const words = cleanText(req.body?.words, R.apply.wordsMax);
      if (words.length < R.apply.wordsMin) return fail(reply, 'invalid', 'Say a little more about what you would make.', { field: 'words' });
      if ([...words].length > R.apply.wordsMax) return fail(reply, 'invalid', `Keep it under ${R.apply.wordsMax} characters.`, { field: 'words' });
      if (offPlatform(words)) return fail(reply, 'invalid', `Your application ${CLEAR}`, { field: 'words' });
      const samples = inList(req.body?.samples ?? [], (x) => typeof x === 'string', R.apply.samples);
      if (!samples || (await db.query("SELECT id FROM video_posts WHERE id = ANY($1) AND owner_id = $2 AND status = 'posted' AND visibility = 'everyone'", [samples, m.id])).length !== samples.length) return fail(reply, 'invalid', `Choose up to ${R.apply.samples} of your own videos that everyone can watch.`, { field: 'samples' });
      const before = (await db.query<Place>('SELECT * FROM campaign_places WHERE campaign_id = $1 AND user_id = $2', [c.id, m.id]))[0];
      if (before && before.state !== 'withdrawn') return fail(reply, 'conflict', 'You have already applied to this brief.');
      if (Number((await db.query<{ n: string | number }>("SELECT count(*) AS n FROM campaign_places WHERE user_id = $1 AND state = 'applied'", [m.id]))[0]!.n) >= R.apply.openAtOnce) return fail(reply, 'rateLimited', `You can wait for ${R.apply.openAtOnce} answers at a time.`);
      const now = ctx.now();
      const id = before?.id ?? newId('campaignPlace', now.getTime());
      await db.transaction(async (tx) => {
        if (before) await tx.query("UPDATE campaign_places SET state = 'applied', words = $2, samples = $3, created_at = $4 WHERE id = $1", [id, words, samples, now.toISOString()]);
        else await tx.query('INSERT INTO campaign_places (id, campaign_id, user_id, words, samples, moved_at, created_at) VALUES ($1, $2, $3, $4, $5, $6, $6)', [id, c.id, m.id, words, samples, now.toISOString()]);
        await movedPlace(tx, now, { id }, { userId: m.id, side: 'creator' }, { event: 'applied' });
      });
      reply.status(201);
      return reply.send({ ok: true, placeId: id });
    });
    app.post<{ Params: { id: string }; Body: { reason?: unknown } }>('/v1/campaigns/:id/report', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      // A brief, or what was said in a place: only its two sides can report that.
      const isPlace = isId(req.params.id, 'campaignPlace');
      const p = isPlace ? await placeById(db, req.params.id) : null;
      const c = await campaignById(db, p?.campaign_id ?? req.params.id);
      const brand = c ? await onBrandSide(db, c, m.id, p) : false;
      if (!c || (isPlace && (!p || (p.user_id !== m.id && !brand))) || (!isPlace && brand)) return none(reply) ?? reply;
      const reason = reportReason(String(req.body?.reason ?? ''));
      if (!reason) return fail(reply, 'invalid', 'Choose why you are reporting this.', { field: 'reason' });
      const target = p && brand ? p.user_id : c.maker_id;
      const reportId = newId('report');
      await db.query('INSERT INTO reports (id, reporter_id, target_id, subject_kind, subject_id, reason, note, queue, created_at) VALUES ($1, $2, $3, $4, $5, $6, NULL, $7, $8)', [reportId, m.id, target, isPlace ? 'campaign-place' : 'campaign', req.params.id, reason.id, reason.queue, ctx.now().toISOString()]);
      return reply.send({ ok: true, reportId });
    });

    // ---- One creator in one campaign: the page both sides share ----

    type Side = { m: Member; p: Place; c: Campaign; o: Order | null; brand: boolean };
    async function side(req: FastifyRequest, reply: FastifyReply, only?: 'brand' | 'creator'): Promise<Side | null> {
      const m = await who(req, reply);
      if (!m) return null;
      const p = await placeById(db, (req.params as { id: string }).id);
      const c = p && (await db.query<Campaign>(`SELECT ${CAMPAIGN} FROM campaigns WHERE id = $1`, [p.campaign_id]))[0];
      if (!p || !c) return none(reply);
      const brand = p.user_id !== m.id && (await onBrandSide(db, c, m.id, p));
      if (!brand && p.user_id !== m.id) return none(reply);
      if (brand && p.state === 'withdrawn') return none(reply);
      if (only && (only === 'brand') !== brand) return fail(reply, 'forbidden', 'This is for the other side.'), null;
      return { m, p, c, o: p.order_id ? await orderById(db, p.order_id) : null, brand };
    }
    const by = (x: Side) => ({ userId: x.m.id, side: x.brand ? ('brand' as const) : ('creator' as const) });
    const answered = (p: Place) => p.state === 'shown' && p.shown_at !== null && ctx.now().getTime() - new Date(p.shown_at).getTime() >= R.answerDays * DAY;
    async function placeView(x: Side) {
      const p = (await placeById(db, x.p.id))!;
      const o = p.order_id ? await orderById(db, p.order_id) : null;
      const notes = await db.query<{ id: string; user_id: string | null; by_brand: boolean; event: string | null; words: string; at: string | Date }>('SELECT * FROM campaign_notes WHERE place_id = $1 ORDER BY at DESC, id DESC LIMIT 200', [p.id]);
      const over = ['done', 'no', 'withdrawn', 'stopped'].includes(p.state);
      const made = await videosOf(db, p.id);
      const samples = p.samples.length ? await db.query<{ id: string; title: string; format: string; aspect: number }>("SELECT id, coalesce(title, description, '') AS title, format, (width::real / height)::real AS aspect FROM video_posts WHERE id = ANY($1) AND status = 'posted' AND visibility = 'everyone'", [p.samples]) : [];
      const blocked = x.brand ? (await blockedWith(db, x.m.id)).has(p.user_id) : Boolean(x.c.maker_id && (await blockedWith(db, x.m.id)).has(x.c.maker_id));
      return {
        id: p.id, campaign: { ...(await card(x.c, x.m)), brief: x.c.brief, open: isOpen(x.c), placesLeft: x.brand ? Math.max(0, x.c.places - (await taken(db, x.c.id))) : null }, role: x.brand ? 'brand' : 'creator', person: (await people(db, [p.user_id], ctx.now())).get(p.user_id) ?? null,
        words: p.words, samples, state: p.state, dueAt: iso(p.due_at), late: Boolean(p.late_at), changesLeft: x.c.changes - p.changes_used, mayPost: p.state === 'ok' || answered(p), answerBy: p.shown_at ? new Date(new Date(p.shown_at).getTime() + R.answerDays * DAY).toISOString() : null,
        videos: await Promise.all(made.map(async (v) => { const y = await lentOf(db, v.id); return { ...v, /** Whether it may be asked for as an ad, and how that stands. */ mayAd: mayLend(x.c, p, v), ...(y ? { ad: { state: y.state, until: y.until } } : {}) }; })), step: o?.step ?? null, money: o?.money ?? null, reviewUntil: iso(o?.review_until ?? null), orderId: x.brand && o?.buyer_id !== x.m.id ? null : (o?.id ?? null), number: o?.number ?? null,
        ...(x.brand ? { costCents: campaignCost(x.c.pay_cents), feeCents: campaignFee(x.c.pay_cents) } : { youGetCents: o?.seller_gets ?? campaignKept(x.c.pay_cents, x.m.plan) }),
        maySelfStop: x.brand ? p.state === 'chosen' && (!made.length || Boolean(p.late_at)) : ['chosen', 'shown', 'ok', 'posting'].includes(p.state),
        closedToWords: blocked || (over && ctx.now().getTime() - new Date(p.moved_at).getTime() > 30 * DAY),
        notes: notes.reverse().map((n) => ({ id: n.id, mine: n.user_id === x.m.id, by: n.event && n.user_id === null ? null : n.by_brand ? 'brand' : 'creator', event: n.event, words: n.words, at: iso(n.at) })),
      };
    }
    /** Posted for everyone, of a kind and length an ad can play, for a business that still exists. */
    const mayLend = (c: Campaign, p: Pick<Place, 'state'>, v: { up: boolean; format: string; seconds: number }) => !!c.org_id && (p.state === 'posted' || p.state === 'done') && v.up && v.format === 'glints' && v.seconds < ADS.cut.longest + 1;
    const sendPlace = async (reply: FastifyReply, x: Side) => reply.send({ ok: true, place: await placeView(x) });
    /** Moves a place on only when it still is where the person saw it. */
    async function move(x: Side, from: readonly string[], sql: string, event: string, words = '', more: unknown[] = []): Promise<boolean> {
      return db.transaction(async (tx) => {
        const ok = await tx.query(`UPDATE campaign_places SET ${sql} WHERE id = $1 AND state = ANY($2) RETURNING id`, [x.p.id, from, ...more]);
        if (ok.length) await movedPlace(tx, ctx.now(), x.p, by(x), { event, words });
        return ok.length > 0;
      });
    }
    const late = (reply: FastifyReply) => fail(reply, 'conflict', 'This has moved on. Look again.');
    type PlaceReq = { Params: { id: string }; Body: Record<string, unknown> };

    app.get<{ Params: { id: string } }>('/v1/campaigns/places/:id', async (req, reply) => {
      const x = await side(req, reply);
      if (!x) return reply;
      await db.query(`UPDATE campaign_places SET ${x.brand ? 'brand_new' : 'creator_new'} = false WHERE id = $1`, [x.p.id]);
      return sendPlace(reply, x);
    });
    app.post<PlaceReq>('/v1/campaigns/places/:id/withdraw', async (req, reply) => {
      const x = await side(req, reply, 'creator');
      if (!x) return reply;
      // Taken back quietly: the business only stops seeing it.
      if (!(await db.query("UPDATE campaign_places SET state = 'withdrawn', moved_at = $2 WHERE id = $1 AND state = 'applied' RETURNING id", [x.p.id, ctx.now().toISOString()])).length) return late(reply);
      return sendPlace(reply, x);
    });
    app.post<PlaceReq>('/v1/campaigns/places/:id/no', async (req, reply) => {
      const x = await side(req, reply, 'brand');
      if (!x) return reply;
      return (await move(x, ['applied'], "state = 'no'", 'not-chosen')) ? sendPlace(reply, x) : late(reply);
    });
    app.post<PlaceReq>('/v1/campaigns/places/:id/say', async (req, reply) => {
      const x = await side(req, reply);
      if (!x) return reply;
      if ((await placeView(x)).closedToWords) return fail(reply, 'conflict', 'You can’t write here any more.');
      const words = cleanText(req.body?.words, R.talk.wordsMax);
      if (!words) return fail(reply, 'invalid', 'Write something first.', { field: 'words' });
      if ([...words].length > R.talk.wordsMax) return fail(reply, 'invalid', `Keep it under ${R.talk.wordsMax} characters.`, { field: 'words' });
      if (offPlatform(words)) return fail(reply, 'invalid', `Messages here ${CLEAR}`, { field: 'words' });
      await db.transaction((tx) => movedPlace(tx, ctx.now(), x.p, by(x), { words }));
      return sendPlace(reply, x);
    });

    app.post<PlaceReq>('/v1/campaigns/places/:id/videos', async (req, reply) => {
      const x = await side(req, reply, 'creator');
      if (!x) return reply;
      if (x.p.state !== 'chosen' && x.p.state !== 'ok') return late(reply);
      const v = (await db.query<{ id: string }>("SELECT id FROM video_posts WHERE id = $1 AND owner_id = $2 AND format = $3 AND created_at >= $4 AND status IN ('checking', 'held', 'review', 'posted') AND id NOT IN (SELECT video_id FROM campaign_videos)", [String(req.body?.video ?? ''), x.m.id, x.c.post_kind, new Date(x.p.created_at).toISOString()]))[0];
      if (!v) return fail(reply, 'invalid', 'Choose one of your own videos, made for this campaign.', { field: 'video' });
      if ((await videosOf(db, x.p.id)).length >= x.c.post_count) return fail(reply, 'conflict', 'Everything asked for is added. Take one out first.');
      const now = ctx.now();
      await db.transaction(async (tx) => {
        // The label is on from here, also while only the two sides can see it.
        await addVideo(tx, now, x.p.id, v.id, x.c.brand);
        await tx.query("UPDATE campaign_places SET state = 'chosen' WHERE id = $1", [x.p.id]);
        if (x.o) await recordStep(tx, now, x.o.id, 'in-progress', 'seller', x.m.id);
      });
      return sendPlace(reply, x);
    });
    app.delete<{ Params: { id: string; vid: string } }>('/v1/campaigns/places/:id/videos/:vid', async (req, reply) => {
      const x = await side(req, reply, 'creator');
      if (!x) return reply;
      if (x.p.state !== 'chosen') return late(reply);
      await db.transaction((tx) => takeVideos(tx, x.p.id, [req.params.vid]));
      return sendPlace(reply, x);
    });
    /** The business watches what was made for it before everyone can. */
    app.get<{ Params: { id: string; vid: string; what: string } }>('/v1/campaigns/places/:id/videos/:vid/:what', async (req, reply) => {
      const x = await side(req, reply);
      if (!x) return reply;
      const v = (await db.query<{ status: string; copies: { main: { key: string; type: string }; still?: { key: string } } }>('SELECT v.status, v.copies FROM campaign_videos y JOIN video_posts v ON v.id = y.video_id WHERE y.place_id = $1 AND v.id = $2', [x.p.id, req.params.vid]))[0];
      // Only what passed YuhShi's checks, and only once the creator has shown it.
      if (!v?.copies?.main || !['posted', 'review'].includes(v.status) || (x.brand && x.p.state === 'chosen')) return none(reply) ?? reply;
      const f = req.params.what === 'still' ? (v.copies.still ? { key: v.copies.still.key, type: 'image/jpeg' } : null) : req.params.what === 'file' ? v.copies.main : null;
      return (f ? await serveStored(req, reply, ctx.files, f.key, f.type) : null) ?? none(reply) ?? reply;
    });
    app.post<PlaceReq>('/v1/campaigns/places/:id/show', async (req, reply) => {
      const x = await side(req, reply, 'creator');
      if (!x) return reply;
      const made = await videosOf(db, x.p.id);
      if (made.length < x.c.post_count) return fail(reply, 'conflict', 'Add everything the brief asks for first.');
      if (made.some((v) => !['posted', 'review'].includes(v.status))) return fail(reply, 'conflict', made.some((v) => v.status === 'removed') ? 'One of the videos was removed. Take it out and add another.' : 'A video is still being checked. Try again in a few minutes.');
      return (await move(x, ['chosen'], "state = 'shown', shown_at = $3", 'shown', '', [ctx.now().toISOString()])) ? sendPlace(reply, x) : late(reply);
    });
    app.post<PlaceReq>('/v1/campaigns/places/:id/ok', async (req, reply) => {
      const x = await side(req, reply, 'brand');
      if (!x) return reply;
      return (await move(x, ['shown'], "state = 'ok'", 'looks-good')) ? sendPlace(reply, x) : late(reply);
    });
    app.post<PlaceReq>('/v1/campaigns/places/:id/changes', async (req, reply) => {
      const x = await side(req, reply, 'brand');
      if (!x) return reply;
      if (x.p.changes_used >= x.c.changes) return fail(reply, 'conflict', 'The rounds of changes in this brief are used up.');
      const words = cleanText(req.body?.words, 1000);
      if (words.length < 5 || words.length > 1000) return fail(reply, 'invalid', 'Say what should change.', { field: 'words' });
      if (offPlatform(words)) return fail(reply, 'invalid', `What should change ${CLEAR}`, { field: 'words' });
      // New days for the changes, never fewer than what was left.
      const due = new Date(Math.max(new Date(x.p.due_at ?? 0).getTime(), ctx.now().getTime() + R.answerDays * DAY)).toISOString();
      return (await move(x, ['shown'], "state = 'chosen', shown_at = NULL, late_at = NULL, changes_used = changes_used + 1, due_at = $3", 'changes', words, [due])) ? sendPlace(reply, x) : late(reply);
    });
    /** Everyone can watch them now, each with its label. */
    app.post<PlaceReq>('/v1/campaigns/places/:id/post', async (req, reply) => {
      const x = await side(req, reply, 'creator');
      if (!x) return reply;
      if (x.p.state !== 'ok' && !answered(x.p)) return fail(reply, 'conflict', 'Wait until the business has looked.');
      const made = await videosOf(db, x.p.id);
      if (made.length < x.c.post_count) return fail(reply, 'conflict', 'Add everything the brief asks for first.');
      const now = ctx.now();
      const refused = await db.transaction(async (tx) => {
        for (const v of made.filter((y) => y.visibility !== 'everyone')) {
          const r = await applyVideoOp(ctx, tx, x.m.id, { type: 'video.visibility_changed', subject: v.id, payload: { visibility: 'everyone' }, opId: newId('event', now.getTime()) } as never);
          if ('refused' in r) throw new Refused((r.refused as { message?: string }).message ?? 'A video can’t be made public right now.');
          await appendToStream(tx, v.id, { id: newId('event', now.getTime()), type: 'video.visibility_changed', occurredAt: now.toISOString(), actor: { kind: 'user', id: x.m.id }, subject: v.id, payload: r.payload });
        }
        await tx.query("UPDATE campaign_places SET state = 'posting' WHERE id = $1", [x.p.id]);
        await settlePosting(tx, now, x.p.id);
        return null;
      }).catch((e: unknown) => {
        if (e instanceof Refused) return e.message;
        throw e;
      });
      return refused ? fail(reply, 'conflict', refused) : sendPlace(reply, x);
    });
    // ---- A creator's video as an ad (registers/ads.v1.json creators): asked for by the business, never without the creator's yes ----

    const daysOk = (v: unknown, latest: string): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && v >= rightsDay(ctx.now()) && v <= latest;
    const madeOf = async (x: Side, vid: string) => (await videosOf(db, x.p.id)).find((v) => v.id === vid) ?? null;
    app.post<{ Params: { id: string; vid: string }; Body: { until?: unknown } }>('/v1/campaigns/places/:id/videos/:vid/ad', async (req, reply) => {
      const x = await side(req, reply, 'brand');
      if (!x) return reply;
      const v = await madeOf(x, req.params.vid);
      if (!v) return none(reply) ?? reply;
      if (!mayLend(x.c, x.p, v)) return fail(reply, 'conflict', 'Only a video everyone can watch, of up to 3 minutes, can be an ad.');
      if ((await blockedWith(db, x.m.id)).has(x.p.user_id)) return none(reply) ?? reply;
      const now = ctx.now();
      if (!daysOk(req.body?.until, new Date(now.getTime() + ADS.creators.maxDays * DAY).toISOString().slice(0, 10))) return fail(reply, 'invalid', 'Choose a last day within a year.', { field: 'until' });
      const done = await db.transaction(async (tx) => {
        // Asked again only after a yes has ended: a no is a no.
        const r = await tx.query("INSERT INTO campaign_video_ads (video_id, place_id, org_id, creator_id, state, until, asked_at) VALUES ($1, $2, $3, $4, 'asked', $5, $6) ON CONFLICT (video_id) DO UPDATE SET state = 'asked', until = $5, asked_at = $6, answered_at = NULL WHERE campaign_video_ads.state = 'ended' RETURNING video_id", [v.id, x.p.id, x.c.org_id, x.p.user_id, req.body.until, now.toISOString()]);
        if (r.length) await movedPlace(tx, now, x.p, by(x), { event: 'ad-asked' });
        return r.length > 0;
      });
      return done ? sendPlace(reply, x) : late(reply);
    });
    app.post<{ Params: { id: string; vid: string }; Body: { yes?: unknown; until?: unknown } }>('/v1/campaigns/places/:id/videos/:vid/ad-answer', async (req, reply) => {
      const x = await side(req, reply, 'creator');
      if (!x) return reply;
      const y = await lentOf(db, req.params.vid);
      if (!y || y.place_id !== x.p.id) return none(reply) ?? reply;
      const now = ctx.now();
      const yes = req.body?.yes === true;
      const until = yes ? (req.body?.until ?? y.until) : y.until;
      // An earlier last day than was asked for is theirs to choose; a later one isn't needed.
      if (yes && !daysOk(until, y.until)) return fail(reply, 'invalid', 'Choose the day they asked for, or an earlier one.', { field: 'until' });
      const done = await db.transaction(async (tx) => {
        const r = await tx.query("UPDATE campaign_video_ads SET state = $2, until = $3, answered_at = $4 WHERE video_id = $1 AND state = 'asked' RETURNING video_id", [y.video_id, yes ? 'yes' : 'no', until, now.toISOString()]);
        if (r.length) await movedPlace(tx, now, x.p, by(x), { event: yes ? 'ad-yes' : 'ad-no' });
        return r.length > 0;
      });
      return done ? sendPlace(reply, x) : late(reply);
    });
    /** Taken back: every ad with the video stops at once. Before an answer, the business can take its question back too. */
    app.post<{ Params: { id: string; vid: string } }>('/v1/campaigns/places/:id/videos/:vid/ad-stop', async (req, reply) => {
      const x = await side(req, reply);
      if (!x) return reply;
      const y = await lentOf(db, req.params.vid);
      if (!y || y.place_id !== x.p.id) return none(reply) ?? reply;
      const now = ctx.now();
      const done = await db.transaction(async (tx) => {
        const r = await tx.query("UPDATE campaign_video_ads SET state = 'ended' WHERE video_id = $1 AND state = $2 RETURNING video_id", [y.video_id, x.brand ? 'asked' : 'yes']);
        if (!r.length) return false;
        if (!x.brand) await endLentAds(tx, now, [y.video_id]);
        await movedPlace(tx, now, x.p, by(x), { event: x.brand ? 'ad-unasked' : 'ad-stopped' });
        return true;
      });
      return done ? sendPlace(reply, x) : late(reply);
    });

    app.post<PlaceReq>('/v1/campaigns/places/:id/accept', async (req, reply) => {
      const x = await side(req, reply, 'brand');
      if (!x) return reply;
      if (x.p.state !== 'posted' || !x.o) return late(reply);
      // Any of the business's people who look after it can say so, for whoever paid.
      const r = await receive(ctx, x.o.id, x.o.buyer_id);
      if (!r.ok) return fail(reply, r.code, r.message);
      await move(x, ['posted'], "state = 'done'", 'accepted');
      return sendPlace(reply, x);
    });
    app.post<PlaceReq>('/v1/campaigns/places/:id/stop', async (req, reply) => {
      const x = await side(req, reply);
      if (!x) return reply;
      const v = await placeView(x);
      if (!v.maySelfStop || !x.o) return fail(reply, 'conflict', x.brand && WORKING.includes(x.p.state) ? 'They have started. You can ask for changes, or report a problem once it is posted.' : 'This can’t be stopped now.');
      const now = ctx.now();
      const done = await db.transaction(async (tx) => {
        if (!(await cancelOrder(tx, now, x.o!.id, x.brand ? 'buyer' : 'seller', x.m.id))) return false;
        await tx.query("UPDATE campaign_places SET state = 'stopped' WHERE id = $1", [x.p.id]);
        // Nothing was paid for in the end, so a video no longer says it was.
        await takeVideos(tx, x.p.id, (await videosOf(tx, x.p.id)).filter((y) => y.visibility !== 'everyone').map((y) => y.id));
        await movedPlace(tx, now, x.p, by(x), { event: 'stopped' });
        return true;
      });
      return done ? sendPlace(reply, x) : late(reply);
    });

    // ---- The Console: every brief before anyone sees it ----

    async function desk(staffId: string) {
      const rows = await db.query<Campaign>(`SELECT ${CAMPAIGN} FROM campaigns WHERE org_id IS NOT NULL AND (state = 'team' OR (state = 'open' AND EXISTS (SELECT 1 FROM reports r WHERE r.subject_kind = 'campaign' AND r.subject_id = campaigns.id AND r.created_at > coalesce(campaigns.decided_at, campaigns.created_at)))) ORDER BY (state = 'team') DESC, sent_at LIMIT 100`);
      const makers = await people(db, rows.map((r) => r.maker_id).filter((x): x is string => !!x), ctx.now());
      const items = [];
      for (const c of rows)
        items.push({
          id: c.id, business: c.brand, maker: c.maker_id ? (makers.get(c.maker_id)?.username ?? null) : null, state: c.state, title: c.title, brief: c.brief, lang: c.lang, category: c.category, postKind: c.post_kind, postCount: c.post_count, postDays: c.post_days, changes: c.changes, countries: c.countries, languages: c.languages, payCents: c.pay_cents, places: c.places, applyBy: c.apply_by, sentAt: iso(c.sent_at),
          flags: briefFlags(`${c.title}\n${c.brief}`), reports: await db.query<{ reason: string; note: string | null }>("SELECT reason, note FROM reports WHERE subject_kind = 'campaign' AND subject_id = $1 AND created_at > $2 ORDER BY created_at DESC LIMIT 20", [c.id, iso(c.decided_at) ?? iso(c.created_at)]), canAct: !(await db.query("SELECT 1 FROM org_people WHERE org_id = $1 AND user_id = $2", [c.org_id, staffId])).length,
        });
      const steps = await db.query<{ campaign_id: string; did: string; reason: string | null; note: string | null; by_id: string | null; at: string | Date }>('SELECT * FROM campaign_decisions ORDER BY id DESC LIMIT 30');
      const who2 = await people(db, steps.map((s) => s.by_id).filter((x): x is string => !!x), ctx.now());
      return { ok: true, items, reasons: REASONS, steps: steps.map((s) => ({ id: s.campaign_id, did: s.did, reason: s.reason, note: s.note, by: s.by_id ? (who2.get(s.by_id)?.username ?? null) : null, at: iso(s.at) })) };
    }
    app.get('/internal/v1/campaigns', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, ROLE);
      return staff ? reply.header('cache-control', 'no-store').send(await desk(staff)) : reply;
    });
    app.post<{ Params: { id: string }; Body: { did?: unknown; reason?: unknown; note?: unknown } }>('/internal/v1/campaigns/:id', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, ROLE);
      if (!staff) return reply;
      const c = await campaignById(db, req.params.id);
      const { did, reason } = req.body ?? {};
      const note = cleanText(req.body?.note, 500).slice(0, 500);
      if (!c?.org_id || (c.state !== 'team' && c.state !== 'open')) return fail(reply, 'conflict', 'This brief has moved on. Load the page again.');
      if ((await db.query('SELECT 1 FROM org_people WHERE org_id = $1 AND user_id = $2', [c.org_id, staff])).length) return fail(reply, 'forbidden', 'Someone else has to look at a brief of a business you are in.');
      if (did !== 'approve' && did !== 'decline') return fail(reply, 'invalid', 'Choose what to do.');
      if (did === 'decline' && !REASONS.includes(reason as string)) return fail(reply, 'invalid', 'Choose the reason.', { field: 'reason' });
      const now = ctx.now();
      const at = now.toISOString();
      await db.transaction(async (tx: Db) => {
        if (did === 'approve') await tx.query("UPDATE campaigns SET state = 'open', reason = NULL, note = NULL, decided_at = $2, opened_at = coalesce(opened_at, $2) WHERE id = $1", [c.id, at]);
        else if (c.state === 'team') await tx.query("UPDATE campaigns SET state = 'declined', reason = $2, note = $3, decided_at = $4 WHERE id = $1", [c.id, reason, note || null, at]);
        else {
          // Stopped after reports: nobody new can join; creators already chosen are paid as agreed.
          await closeCampaign(tx, now, c.id);
          await tx.query('UPDATE campaigns SET reason = $2, note = $3, decided_at = $4 WHERE id = $1', [c.id, reason, note || null, at]);
        }
        await tx.query('INSERT INTO campaign_decisions (campaign_id, did, reason, note, by_id, at) VALUES ($1, $2, $3, $4, $5, $6)', [c.id, did === 'decline' && c.state === 'open' ? 'stop' : did, did === 'decline' ? reason : null, note || null, staff, at]);
        if (c.maker_id) await notify(tx, { userId: c.maker_id, kind: 'campaign-answered', subject: `${c.id}:${now.getTime()}`, now });
      });
      return reply.send(await desk(staff));
    });
  };
}

class Refused extends Error {}
