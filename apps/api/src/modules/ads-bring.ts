import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { newId, type PriceBand } from '@yuhshi/contracts';
import { languageCodes } from '@yuhshi/registers';
import { ads as R, adFormat, bringAmounts, bringAreas, bringBid, bringFormats, bringSearchWords, isBringThing, leastDaily, lowestCents, maySecond, MILLI, secondLimit, shapesOf, type BringThing } from '@yuhshi/registers/ads';
import { areaDays, areaWords, dayTotal, raised, secondOf } from '../ad-limits';
import { AD, adPicture, dayOf, missing, moneyOf, newKey, settleAd, thingOf, type Ad } from '../ads';
import { requireSession } from '../auth';
import { watchRaise } from '../ads-running';
import { bandOf } from '../billing-plans';
import { orgPeople, roleIn } from '../orgs';
import { fail, type AppContext } from '../server';
import { requireStaffRole } from '../staff';
import { notify } from './notifications';
import { people } from './posts';
import { cleanText } from './spaces';

/**
 * Bring it to people (registers/ads.v1.json bring, areas, second; owner, 2026-12-25): one button on what someone made.
 * One ad takes every format that fits, with one amount a day for all of them; each format is an ad of its own behind it,
 * so every rule and check for ads holds without an exception. And a business's second person for a big daily amount.
 */
const L = R.limits;
const DAY = 86_400_000;
const HEADLINE = 40;
const LISTING_SUBJECT: Record<string, string> = { books: 'books', 'music-audio': 'music', software: 'software' };
type Runner = { userId: string; sessionId: string; orgId: string; band: PriceBand; country: string | null; role: 'owner' | 'admin' };

/** This person, when they may look after this business's ads: its owner or an admin. */
export async function adRunner(ctx: AppContext, req: FastifyRequest, reply: FastifyReply, orgId: unknown): Promise<Runner | null> {
  const s = await requireSession(ctx.db, ctx.now(), req, reply);
  if (!s) return null;
  const role = typeof orgId === 'string' ? await roleIn(ctx.db, orgId, s.userId) : null;
  if (role !== 'owner' && role !== 'admin') return fail(reply, 'notFound', 'There is nothing here.'), null;
  const u = (await ctx.db.query<{ country: string | null }>('SELECT country FROM users WHERE id = $1', [s.userId]))[0]!;
  return { userId: s.userId, sessionId: s.sessionId, orgId: orgId as string, band: bandOf(u.country), country: u.country, role };
}

export function adsBringModule(ctx: AppContext) {
  const { db } = ctx;
  return async (app: FastifyInstance) => {
    const formatsOf = (id: string) => db.query<Ad>(`SELECT ${AD} FROM ads a WHERE a.bring_id = $1 AND a.state <> 'gone' ORDER BY a.created_at, a.id`, [id]);
    type Bring = { id: string; org_id: string; name: string; daily_cents: number; paused: boolean; bring_kind: BringThing; bring_thing: string };
    const bringById = async (id: string): Promise<Bring | null> => (await db.query<Bring>('SELECT id, org_id, name, daily_cents, paused, bring_kind, bring_thing FROM ad_campaigns WHERE id = $1 AND bring_kind IS NOT NULL', [id]))[0] ?? null;
    /** The one ad of this thing that is still going, if there is one. */
    const goingFor = async (orgId: string, kind: string, id: string): Promise<string | null> =>
      (await db.query<{ id: string }>("SELECT c.id FROM ad_campaigns c WHERE c.org_id = $1 AND c.bring_kind = $2 AND c.bring_thing = $3 AND EXISTS (SELECT 1 FROM ads a WHERE a.bring_id = c.id AND a.state IN ('running', 'team', 'checking', 'fix')) ORDER BY c.created_at DESC LIMIT 1", [orgId, kind, id]))[0]?.id ?? null;

    /** Where one ad stands, in one word: what most needs its maker first, then the best news. */
    const stands = (all: readonly Ad[]): Ad['state'] => (['fix', 'declined', 'running', 'team', 'checking', 'draft', 'ended'] as const).find((s) => all.some((a) => a.state === s)) ?? 'ended';
    async function view(b: Bring) {
      const all = await formatsOf(b.id);
      const now = ctx.now();
      const n = (await db.query<{ views: string | number; clicks: string | number; milli: string | number; today: string | number }>('SELECT coalesce(sum(d.views), 0) AS views, coalesce(sum(d.clicks), 0) AS clicks, coalesce(sum(d.milli), 0) AS milli, coalesce(sum(d.milli) FILTER (WHERE d.day = $2::date), 0) AS today FROM ad_days d JOIN ads a ON a.id = d.ad_id WHERE a.bring_id = $1', [b.id, dayOf(now)]))[0]!;
      const reached = Number((await db.query<{ n: string | number }>('SELECT count(DISTINCT r.who) AS n FROM ad_reach r JOIN ads a ON a.id = r.ad_id WHERE a.bring_id = $1', [b.id]))[0]?.n ?? 0);
      const byPlace = await db.query<{ place: string; views: string | number; clicks: string | number }>('SELECT d.place, sum(d.views) AS views, sum(d.clicks) AS clicks FROM ad_place_days d JOIN ads a ON a.id = d.ad_id WHERE a.bring_id = $1 GROUP BY d.place ORDER BY sum(d.views) DESC', [b.id]);
      return {
        id: b.id, orgId: b.org_id, title: b.name, thing: { kind: b.bring_kind, id: b.bring_thing }, dailyCents: b.daily_cents, paused: b.paused, state: stands(all), endsOn: all.reduce<string | null>((x, a) => (a.ends_on && (!x || dayOf(a.ends_on) > x) ? dayOf(a.ends_on) : x), null),
        formats: all.map((a) => ({ id: a.id, format: a.format, state: a.state, shapes: adFormat(a.format).headline ? shapesOf(a.format) : [], areas: bringAreas([a.format]) })),
        results: { views: Number(n.views), clicks: Number(n.clicks), reached: reached === 0 || reached >= R.few ? reached : null, spentCents: Math.round(Number(n.milli) / MILLI), todayCents: Math.round(Number(n.today) / MILLI), byPlace: byPlace.map((p) => ({ place: p.place, views: Number(p.views), clicks: Number(p.clicks) })) },
      };
    }
    async function forBring(req: FastifyRequest, reply: FastifyReply): Promise<{ m: Runner; b: Bring } | null> {
      const b = await bringById((req.params as { id: string }).id);
      const m = await adRunner(ctx, req, reply, b?.org_id ?? 'none');
      return m && b ? { m, b } : null;
    }
    /** What is to be brought to people: their own, and open to everyone. */
    async function mine(reply: FastifyReply, userId: string, kind: unknown, id: unknown): Promise<{ kind: BringThing; id: string; title: string } | null> {
      if (!isBringThing(kind) || typeof id !== 'string') return fail(reply, 'invalid', 'Choose what to bring to people.', { field: 'thing' }), null;
      const t = await thingOf(db, kind, kind === 'shop' ? userId : id, ctx.now());
      if (!t || t.owner !== userId) return fail(reply, 'notFound', 'Only what you made yourself can be brought to people here.'), null;
      if (!t.live) return fail(reply, 'conflict', 'Everyone has to be able to open it first. Publish it, then come back.', { field: 'thing' }), null;
      return { kind, id: kind === 'shop' ? userId : id, title: t.title.replace(/\s+/g, ' ').trim() };
    }
    const subjectOf = async (kind: BringThing, id: string): Promise<string> => {
      const c = kind === 'listing' ? (await db.query<{ category: string }>('SELECT category FROM market_listings WHERE id = $1', [id]))[0]?.category : null;
      return (c && LISTING_SUBJECT[c]) || R.bring.subjects[kind];
    };

    // What the button needs to know before anything is made: the formats, their areas and the amounts.
    app.get<{ Querystring: { org?: string; kind?: string; id?: string } }>('/v1/ads/bring', async (req, reply) => {
      const m = await adRunner(ctx, req, reply, req.query.org);
      if (!m) return reply;
      const t = await mine(reply, m.userId, req.query.kind, req.query.id);
      if (!t) return reply;
      const words = bringSearchWords(t.title).length;
      const own = bringFormats(t.kind, false, words);
      const photo = bringFormats(t.kind, true, words).filter((f) => !own.includes(f));
      const going = await goingFor(m.orgId, t.kind, t.id);
      const b = going ? await bringById(going) : null;
      return reply.header('cache-control', 'private, no-store').send({
        ok: true, title: t.title, headline: [...t.title].slice(0, HEADLINE).join('').trim(), own: { formats: own, areas: bringAreas(own) }, photo: { formats: photo, areas: bringAreas(photo).filter((p) => !bringAreas(own).includes(p)) }, areas: await areaWords(db, ctx.now()),
        amounts: bringAmounts(m.band), leastDaily: leastDaily(m.band), mostDaily: L.dailyMaxCents, tap: { low: lowestCents('clicks'), high: bringBid }, leftCents: Math.floor((await moneyOf(db, m.orgId, ctx.now())).leftMilli / MILLI), going: b ? await view(b) : null, test: ctx.environment === 'test',
      });
    });

    app.post<{ Body: { org?: unknown; thing?: { kind?: unknown; id?: unknown }; dailyCents?: unknown; days?: unknown; where?: unknown; lang?: unknown; photo?: unknown; headline?: unknown; words?: unknown } }>('/v1/ads/bring', async (req, reply) => {
      const m = await adRunner(ctx, req, reply, req.body?.org);
      if (!m) return reply;
      const b = req.body ?? {};
      const t = await mine(reply, m.userId, b.thing?.kind, b.thing?.id);
      if (!t) return reply;
      const daily = b.dailyCents;
      if (typeof daily !== 'number' || !Number.isInteger(daily) || daily < leastDaily(m.band) || daily > L.dailyMaxCents) return fail(reply, 'invalid', `Choose from $${(leastDaily(m.band) / 100).toFixed(2)} to $${(L.dailyMaxCents / 100).toFixed(0)} a day.`, { field: 'dailyCents' });
      if (!R.bring.days.includes(b.days as number)) return fail(reply, 'invalid', 'Choose how many days.', { field: 'days' });
      if (b.where !== 'everywhere' && b.where !== 'mine') return fail(reply, 'invalid', 'Choose where people see it.', { field: 'where' });
      if (b.where === 'mine' && !m.country) return fail(reply, 'conflict', 'Choose your country in Settings first.', { field: 'where' });
      const photo = b.photo === true && R.bring.photoThings.includes(t.kind);
      const headline = cleanText(b.headline ?? '', HEADLINE).replace(/\s+/g, ' ');
      const words = cleanText(b.words ?? '', R.bring.wordsMax).replace(/\s+/g, ' ');
      if (photo && (!headline || [...headline].length > HEADLINE)) return fail(reply, 'invalid', `Write a headline of up to ${HEADLINE} characters.`, { field: 'headline' });
      if (photo && (!words || [...words].length > R.bring.wordsMax)) return fail(reply, 'invalid', `Write a few words, up to ${R.bring.wordsMax} characters.`, { field: 'words' });
      const now = ctx.now();
      const at = now.toISOString();
      const search = bringSearchWords(t.title);
      const formats = bringFormats(t.kind, photo, search.length);
      const subject = await subjectOf(t.kind, t.id);
      const lang = (languageCodes as readonly unknown[]).includes(b.lang) ? b.lang : 'en';
      const id = newId('adCampaign', now.getTime());
      const name = [...(t.title || 'My ad')].slice(0, L.nameMax).join('');
      // One at a time for a business, so two taps can't make it twice.
      const said = await db.transaction(async (tx): Promise<{ message: string; field?: string } | null> => {
        await tx.query('SELECT 1 FROM orgs WHERE id = $1 FOR UPDATE', [m.orgId]);
        if ((await tx.query("SELECT 1 FROM ad_campaigns c WHERE c.org_id = $1 AND c.bring_kind = $2 AND c.bring_thing = $3 AND EXISTS (SELECT 1 FROM ads a WHERE a.bring_id = c.id AND a.state IN ('running', 'team', 'checking', 'fix'))", [m.orgId, t.kind, t.id])).length) return { message: 'This is already on its way to people. Look after it in YuhAds.', field: 'going' };
        // One that was started and never sent is left behind; this one takes its place.
        const left = await tx.query<{ id: string }>("SELECT c.id FROM ad_campaigns c WHERE c.org_id = $1 AND c.bring_kind = $2 AND c.bring_thing = $3 AND NOT EXISTS (SELECT 1 FROM ads a WHERE a.bring_id = c.id AND a.state <> 'gone' AND a.sent_at IS NOT NULL)", [m.orgId, t.kind, t.id]);
        for (const c of left) await remove(tx, c.id, at);
        if ((await tx.query("SELECT 1 FROM ads WHERE org_id = $1 AND state NOT IN ('gone', 'ended')", [m.orgId])).length + formats.length > L.adsPerBusiness) return { message: `A business can have up to ${L.adsPerBusiness} ads, and each format counts as one. Delete some first.` };
        if ((await tx.query('SELECT 1 FROM ad_campaigns WHERE org_id = $1', [m.orgId])).length >= R.campaigns.perBusiness) return { message: `A business can have up to ${R.campaigns.perBusiness} campaigns. Delete one first.` };
        await tx.query('INSERT INTO ad_campaigns (id, org_id, name, goal, daily_cents, bring_kind, bring_thing, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8)', [id, m.orgId, name, t.kind === 'app' ? 'installs' : t.kind === 'listing' || t.kind === 'shop' ? 'sales' : 'traffic', daily, t.kind, t.id, at]);
        const set = newId('adSet', now.getTime());
        await tx.query('INSERT INTO ad_sets (id, campaign_id, name, created_at) VALUES ($1, $2, $3, $4)', [set, id, name, at]);
        // The formats are one ad, so they have one secret key: a person counts once for all of them, and never beyond them.
        const key = newKey();
        let n = 0;
        for (const f of formats) {
          const own = !!adFormat(f).own;
          await tx.query(
            `INSERT INTO ads (id, org_id, maker_id, name, format, thing_kind, thing_id, headline, words, lang, subject, search_words, countries, pay_by, bid_cents, daily_cents, starts_on, ends_on, key, campaign_id, set_id, bring_id, button, created_at, updated_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 'clicks', $14, $15, $16::date, $17::date, $18, $19, $20, $19, $21, $22, $22)`,
            [newId('ad', now.getTime() + n++), m.orgId, m.userId, name, f, t.kind, t.id, own ? t.title : headline, own ? '' : words, lang, subject, f === 'search' ? search : [], b.where === 'mine' ? [m.country] : [], bringBid, daily, dayOf(now), dayOf(new Date(now.getTime() + ((b.days as number) - 1) * DAY)), key, id, set,
              adFormat(f).button ? ((R.bring.buttons as Record<string, string>)[t.kind] ?? 'learnMore') : null, new Date(now.getTime() + n).toISOString()]);
        }
        return null;
      });
      if (said) return fail(reply, 'conflict', said.message, said.field ? { field: said.field } : undefined);
      return reply.status(201).send({ ok: true, bring: await view((await bringById(id))!) });
    });

    /** Its ads stop and are cleared by the clock; its campaign goes now. */
    async function remove(tx: Pick<typeof db, 'query'>, id: string, at: string): Promise<void> {
      await tx.query("UPDATE ads SET state = 'gone', key = NULL, updated_at = $2 WHERE campaign_id = $1", [id, at]);
      await tx.query('DELETE FROM ad_campaigns WHERE id = $1', [id]);
    }

    /** Every format goes through every check on its own; one that has to change never holds the others up. */
    async function sendAll(all: readonly Ad[]): Promise<{ field: string } | null> {
      const ready: Ad[] = [];
      for (const a of all) {
        if (a.state === 'running' || a.state === 'team' || a.state === 'checking') continue;
        const pic = adFormat(a.format).headline ? await adPicture(db, a.id) : null;
        const left = missing(a, !!pic && pic.status !== 'refused');
        if (left.length) return { field: left[0]! };
        ready.push(a);
      }
      const at = ctx.now().toISOString();
      for (const a of ready) {
        await db.query("UPDATE ads SET state = 'checking', reason = NULL, note = NULL, sent_at = $2, updated_at = $2 WHERE id = $1", [a.id, at]);
        await settleAd(ctx, (await db.query<Ad>(`SELECT ${AD} FROM ads a WHERE a.id = $1`, [a.id]))[0]!);
      }
      return null;
    }
    app.post<{ Params: { id: string } }>('/v1/ads/bring/:id/send', async (req, reply) => {
      const x = await forBring(req, reply);
      if (!x) return reply;
      const left = await sendAll(await formatsOf(x.b.id));
      if (left) return fail(reply, 'conflict', left.field === 'picture' ? 'The photo is missing, or it can’t be used. Choose another one.' : 'Something is still missing in this ad.', left);
      {
        await raised(db, x.m.orgId, x.m.userId);
        await watchRaise(ctx, x.m.orgId, x.m);
      }
      return reply.send({ ok: true, bring: await view(x.b), second: await secondView(x.m) });
    });
    app.get<{ Params: { id: string } }>('/v1/ads/bring/:id', async (req, reply) => {
      const x = await forBring(req, reply);
      return x ? reply.send({ ok: true, bring: await view(x.b) }) : reply;
    });
    // More days, for all its formats at once: from its last day, or from today once it ended.
    app.post<{ Params: { id: string }; Body: { days?: unknown } }>('/v1/ads/bring/:id/days', async (req, reply) => {
      const x = await forBring(req, reply);
      if (!x) return reply;
      if (!R.bring.days.includes(req.body?.days as number)) return fail(reply, 'invalid', 'Choose how many days.', { field: 'days' });
      const now = ctx.now();
      const all = await formatsOf(x.b.id);
      const last = all.reduce((d, a) => (a.ends_on && dayOf(a.ends_on) > d ? dayOf(a.ends_on) : d), dayOf(new Date(now.getTime() - DAY)));
      const until = dayOf(new Date(Date.parse(last) + (req.body!.days as number) * DAY));
      if (until > dayOf(new Date(now.getTime() + L.aheadDays * DAY))) return fail(reply, 'conflict', `An ad can be planned up to ${L.aheadDays} days ahead.`, { field: 'days' });
      await db.query("UPDATE ads SET ends_on = $2::date, state = CASE WHEN state = 'ended' THEN 'draft' ELSE state END, updated_at = $3 WHERE bring_id = $1 AND state <> 'gone'", [x.b.id, until, now.toISOString()]);
      const ended = new Set(all.filter((a) => a.state === 'ended').map((a) => a.id));
      const left = await sendAll((await formatsOf(x.b.id)).filter((a) => ended.has(a.id)));
      if (left) return fail(reply, 'conflict', 'Something is missing in this ad now. Open its formats to see what.', left);
      if (ended.size) {
        await raised(db, x.m.orgId, x.m.userId);
        await watchRaise(ctx, x.m.orgId, x.m);
      }
      return reply.send({ ok: true, bring: await view(x.b) });
    });
    app.delete<{ Params: { id: string } }>('/v1/ads/bring/:id', async (req, reply) => {
      const x = await forBring(req, reply);
      if (!x) return reply;
      await db.transaction((tx) => remove(tx, x.b.id, ctx.now().toISOString()));
      return reply.send({ ok: true });
    });

    // ---- A second person for a big daily amount (registers/ads.v1.json second) ----

    const others = async (orgId: string, userId: string) => (await orgPeople(db, orgId)).filter((p) => p.state === 'in' && p.role !== 'member' && p.user_id !== userId);
    async function secondView(m: Runner) {
      const s = await secondOf(db, m.orgId);
      const total = await dayTotal(db, m.orgId);
      const limit = secondLimit(s?.from_cents ?? null, s?.ok_cents ?? null);
      const asked = !!s?.ask_by && s.ask_cents !== null && limit !== null && s.ask_cents > limit;
      const who = asked ? (await people(db, [s!.ask_by!], ctx.now())).get(s!.ask_by!) : null;
      return { fromCents: s?.from_cents ?? null, limitCents: limit, totalCents: total, over: limit !== null && total > limit, mayChoose: m.role === 'owner', others: (await others(m.orgId, m.userId)).length > 0,
        ask: asked ? { cents: s!.ask_cents!, by: who?.displayName ?? who?.username ?? null, mine: s!.ask_by === m.userId, mayAnswer: maySecond(m.userId, s!.ask_by, s!.raisers) } : null };
    }
    app.get<{ Querystring: { org?: string } }>('/v1/ads/second', async (req, reply) => {
      const m = await adRunner(ctx, req, reply, req.query.org);
      return m ? reply.send({ ok: true, second: await secondView(m) }) : reply;
    });
    app.put<{ Body: { org?: unknown; fromCents?: unknown } }>('/v1/ads/second', async (req, reply) => {
      const m = await adRunner(ctx, req, reply, req.body?.org);
      if (!m) return reply;
      if (m.role !== 'owner') return fail(reply, 'forbidden', 'Only the owner of the business can change this.');
      const c = req.body?.fromCents ?? null;
      if (c !== null && (typeof c !== 'number' || !Number.isInteger(c) || c < R.second.fromMin || c > R.second.fromMax)) return fail(reply, 'invalid', `Choose from $${R.second.fromMin / 100} to $${(R.second.fromMax / 100).toLocaleString('en-US')} a day.`, { field: 'fromCents' });
      if (c !== null && !(await others(m.orgId, m.userId)).length) return fail(reply, 'conflict', 'There is no second person yet. Ask someone into your team as an admin first.', { field: 'others' });
      // A new amount starts afresh: what was agreed or asked under the last one no longer counts.
      await db.query('INSERT INTO ad_second (org_id, from_cents) VALUES ($1, $2) ON CONFLICT (org_id) DO UPDATE SET from_cents = $2, ok_cents = NULL, ok_by = NULL, ask_cents = NULL, ask_by = NULL, ask_at = NULL, raisers = \'{}\'', [m.orgId, c]);
      return reply.send({ ok: true, second: await secondView(m) });
    });
    app.post<{ Body: { org?: unknown } }>('/v1/ads/second/ask', async (req, reply) => {
      const m = await adRunner(ctx, req, reply, req.body?.org);
      if (!m) return reply;
      const v = await secondView(m);
      if (!v.over) return fail(reply, 'conflict', 'Your ads are within the amount already agreed.');
      const to = await others(m.orgId, m.userId);
      if (!to.length) return fail(reply, 'conflict', 'There is no second person yet. Ask someone into your team as an admin first.', { field: 'others' });
      const now = ctx.now();
      await db.query('UPDATE ad_second SET ask_cents = $2, ask_by = $3, ask_at = $4 WHERE org_id = $1', [m.orgId, v.totalCents, m.userId, now.toISOString()]);
      for (const p of to) await notify(db, { userId: p.user_id, kind: 'ad-second', subject: `ads-second:${m.orgId}:${now.getTime()}`, now });
      return reply.send({ ok: true, second: await secondView(m) });
    });
    app.post<{ Body: { org?: unknown; yes?: unknown; cents?: unknown } }>('/v1/ads/second/answer', async (req, reply) => {
      const m = await adRunner(ctx, req, reply, req.body?.org);
      if (!m) return reply;
      const v = await secondView(m);
      const { yes, cents } = req.body ?? {};
      if (typeof yes !== 'boolean') return fail(reply, 'invalid', 'Choose yes or no.');
      // The amount they read is sent back, so nobody says yes to a number that changed meanwhile.
      if (!v.ask || v.ask.cents !== cents) return fail(reply, 'conflict', 'This changed since you opened it. Load it again and read it once more.');
      if (yes && !v.ask.mayAnswer) return fail(reply, 'forbidden', 'Someone else has to say yes: you asked for this, or you raised it yourself.');
      const now = ctx.now();
      const done = await db.query<{ ask_by: string | null }>(
        `UPDATE ad_second s SET ask_cents = NULL, ask_by = NULL, ask_at = NULL${yes ? ", ok_cents = $2, ok_by = $3, raisers = '{}'" : ''} FROM (SELECT ask_by FROM ad_second WHERE org_id = $1 FOR UPDATE) was WHERE s.org_id = $1 AND s.ask_cents = $2 AND $3::text IS NOT NULL RETURNING was.ask_by`, [m.orgId, cents, m.userId]);
      if (!done.length) return fail(reply, 'conflict', 'Someone has just answered this.');
      if (done[0]!.ask_by && done[0]!.ask_by !== m.userId) await notify(db, { userId: done[0]!.ask_by, kind: 'ad-second', subject: `ads-second:${m.orgId}:${now.getTime()}`, now });
      return reply.send({ ok: true, second: await secondView(m) });
    });

    // ---- Staff: how full each area is ----
    app.get('/internal/v1/ads/areas', async (req, reply) => {
      if (!(await requireStaffRole(ctx, req, reply, 'content'))) return reply;
      return reply.header('cache-control', 'no-store').send({ ok: true, days: R.areas.days, areas: await areaDays(db, ctx.now()) });
    });
  };
}
