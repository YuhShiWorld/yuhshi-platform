import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { isId, newId } from '@yuhshi/contracts';
import { isCountryCode } from '@yuhshi/geo';
import { languageCodes } from '@yuhshi/registers';
import { meet } from '@yuhshi/registers/meet';
import { topicKey, topicName } from '@yuhshi/registers/topics';
import { TestImageScanner, type ImageScanner } from '@yuhshi/providers';
import { ads as R, adFormat, highestCents, isAdFormat, isAdPlace, leastDaily, missionFrom, lowestCents, MILLI, shapeOf, topicsOf, type AdPay, type AdThing } from '@yuhshi/registers/ads';
import { AD, adById, adPicture, checkAd, countShow, dayOf, giveBackUnused, houseCard, missing, moneyOf, newKey, pickAd, settleAd, thingOf, videoOf, type Ad } from '../ads';
import { labelsForText } from '@yuhshi/scan';
const offPlatform = (text: string) => labelsForText(text).some((l) => l === 'contact-details' || l === 'payment-details' || l === 'sensitive-numbers');
import { requireSession, requireUser } from '../auth';
import { bandOf } from '../billing-plans';
import { serveStored } from '../large-files';
import { sendPicture } from '../live-pictures';
import { orgById, roleIn } from '../orgs';
import { inspect } from '../pictures';
import { fail, type AppContext } from '../server';
import { requireStaffRole } from '../staff';
import { allowedUrl } from './link-previews';
import { notify } from './notifications';
import { removePhoto, uploadPicture } from './photos';
import { people } from './posts';
import { cleanText } from './spaces';

/**
 * YuhAds (registers/ads.v1.json): a business's ads, the money for them, the one ad a place asks for, and the staff who
 * look at what the checks can't be sure of. Owners and admins of a business look after its ads; its members don't see them.
 */
const ROLE = 'content';
const L = R.limits;
const DAY = 86_400_000;
const REASONS = R.reasons as string[];
const few = (n: number) => (n === 0 || n >= R.few ? n : null);

export function adsModule(ctx: AppContext) {
  const { db } = ctx;
  const scanner: ImageScanner = ctx.providers.imageScan ?? new TestImageScanner();
  return async (app: FastifyInstance) => {
    const none = (reply: FastifyReply) => (fail(reply, 'notFound', 'There is nothing here.'), null);
    /** This person, when they may look after this business's ads. */
    async function forOrg(req: FastifyRequest, reply: FastifyReply, orgId: unknown): Promise<{ userId: string; orgId: string; band: ReturnType<typeof bandOf> } | null> {
      const s = await requireSession(db, ctx.now(), req, reply);
      if (!s) return null;
      const role = typeof orgId === 'string' ? await roleIn(db, orgId, s.userId) : null;
      if (role !== 'owner' && role !== 'admin') return none(reply);
      const u = (await db.query<{ country: string | null }>('SELECT country FROM users WHERE id = $1', [s.userId]))[0]!;
      return { userId: s.userId, orgId: orgId as string, band: bandOf(u.country) };
    }
    async function forAd(req: FastifyRequest, reply: FastifyReply): Promise<{ userId: string; ad: Ad; band: ReturnType<typeof bandOf> } | null> {
      const ad = await adById(db, (req.params as { id: string }).id);
      const m = await forOrg(req, reply, ad?.org_id ?? 'none');
      return m && ad ? { userId: m.userId, ad, band: m.band } : null;
    }

    async function view(a: Ad, userId: string) {
      const now = ctx.now();
      const moving = a.video_id ? await videoOf(db, a, a.video_id) : null;
      const pic = adFormat(a.format).headline ? await adPicture(db, a.id) : null;
      const thing = a.thing_kind && a.thing_kind !== 'link' && a.thing_id ? await thingOf(db, a.thing_kind, a.thing_id, now) : null;
      const n = (await db.query<{ views: string | number; clicks: string | number; milli: string | number; today: string | number; done: string | number; sales: string | number }>('SELECT coalesce(sum(done), 0) AS done, coalesce(sum(sales), 0) AS sales, coalesce(sum(views), 0) AS views, coalesce(sum(clicks), 0) AS clicks, coalesce(sum(milli), 0) AS milli, coalesce(sum(milli) FILTER (WHERE day = $2::date), 0) AS today FROM ad_days WHERE ad_id = $1', [a.id, dayOf(now)]))[0]!;
      const reached = Number((await db.query<{ n: string | number }>('SELECT count(DISTINCT who) AS n FROM ad_reach WHERE ad_id = $1', [a.id]))[0]?.n ?? 0);
      return {
        id: a.id, orgId: a.org_id, name: a.name, format: a.format, thing: a.thing_kind ? { kind: a.thing_kind, id: a.thing_id, title: thing?.title ?? null, live: a.thing_kind === 'link' ? true : (thing?.live ?? false) } : null, link: a.link,
        headline: a.headline, words: a.words, lang: a.lang, subject: a.subject, searchWords: a.search_words, countries: a.countries, languages: a.languages, topics: a.topics, payBy: a.pay_by, bidCents: a.bid_cents, dailyCents: a.daily_cents,
        startsOn: dayOf(a.starts_on), endsOn: a.ends_on ? dayOf(a.ends_on) : null, state: a.state, paused: a.paused, checks: a.checks, reason: a.reason, note: a.note, mine: a.maker_id === userId, tag: a.tag, reward: a.reward,
        video: a.video_id ? { id: a.video_id, title: moving?.title ?? null, seconds: moving?.seconds ?? 0, live: moving?.live ?? false } : null,
        picture: pic && pic.status !== 'refused' && pic.status !== 'escalated' ? pic.id : null, pictureRefused: pic?.status === 'refused',
        missing: missing(a, !!pic && pic.status !== 'refused'),
        results: { done: Number(n.done), views: Number(n.views), clicks: Number(n.clicks), reached: few(reached), /** Sales inside YuhShi after a tap, from few on, never who. */ sales: few(Number(n.sales)), asks: Number((await db.query<{ n: string | number }>('SELECT count(*) AS n FROM ad_asks WHERE ad_id = $1 AND answer IS NULL', [a.id]))[0]?.n ?? 0), spentCents: Math.round(Number(n.milli) / MILLI), todayCents: Math.round(Number(n.today) / MILLI) },
      };
    }
    const send = async (reply: FastifyReply, id: string, userId: string) => reply.send({ ok: true, ad: await view((await adById(db, id))!, userId) });

    // ---- A business's ads ----

    app.get<{ Querystring: { org?: string } }>('/v1/ads', async (req, reply) => {
      const m = await forOrg(req, reply, req.query.org);
      if (!m) return reply;
      const now = ctx.now();
      const from = dayOf(new Date(now.getTime() - (R.reachDays - 1) * DAY));
      const rows = await db.query<Ad>(`SELECT ${AD} FROM ads a WHERE a.org_id = $1 AND a.state <> 'gone' ORDER BY a.created_at DESC, a.id DESC`, [m.orgId]);
      const t = (await db.query<{ views: string | number; clicks: string | number; milli: string | number; done: string | number }>('SELECT coalesce(sum(d.done), 0) AS done, coalesce(sum(d.views), 0) AS views, coalesce(sum(d.clicks), 0) AS clicks, coalesce(sum(d.milli), 0) AS milli FROM ad_days d JOIN ads a ON a.id = d.ad_id WHERE a.org_id = $1 AND d.day >= $2::date', [m.orgId, from]))[0]!;
      // One person counts once for each ad: codes of two ads can't be compared, on purpose.
      const reached = Number((await db.query<{ n: string | number }>('SELECT count(*) AS n FROM (SELECT DISTINCT r.ad_id, r.who FROM ad_reach r JOIN ads a ON a.id = r.ad_id WHERE a.org_id = $1) x', [m.orgId]))[0]?.n ?? 0);
      // A result is a tap, or a sponsored mission someone finished.
      const results = Number(t.clicks) + Number(t.done);
      const cents = Number(t.milli) / MILLI;
      const bal = await moneyOf(db, m.orgId, now);
      return reply.send({
        ok: true, orgId: m.orgId, name: (await orgById(db, m.orgId))!.name,
        totals: { spentCents: Math.round(cents), reached: few(reached), clicks: Number(t.clicks), costPerResultCents: results ? Math.round(cents / results) : null },
        money: { leftCents: Math.floor(bal.leftMilli / MILLI), backCents: bal.backCents }, leastDaily: leastDaily(m.band), test: ctx.environment === 'test',
        ads: await Promise.all(rows.map((a) => view(a, m.userId))),
      });
    });

    /** What this person made that everyone can open, to promote. */
    app.get<{ Querystring: { org?: string } }>('/v1/ads/things', async (req, reply) => {
      const m = await forOrg(req, reply, req.query.org);
      if (!m) return reply;
      const q = (kind: Exclude<AdThing, 'link'>, sql: string) => db.query<{ id: string }>(sql, [m.userId]).then((rows) => Promise.all(rows.map(async (r) => ({ kind, id: r.id, ...(await thingOf(db, kind, r.id, ctx.now()))! }))));
      const all = (await Promise.all([
        q('listing', 'SELECT id FROM market_listings WHERE owner_id = $1 AND live IS NOT NULL ORDER BY listed_at DESC LIMIT 100'),
        q('event', 'SELECT id FROM yuh_events WHERE host_id = $1 AND ended_at IS NULL AND cancelled_at IS NULL ORDER BY starts_at DESC LIMIT 50'),
        q('lesson', "SELECT id FROM video_posts WHERE owner_id = $1 AND format = 'lessons' AND status = 'posted' ORDER BY posted_at DESC LIMIT 100"),
        q('course', "SELECT id FROM learn_courses WHERE teacher_id = $1 AND status = 'open' ORDER BY opened_at DESC LIMIT 50"),
        q('experience', 'SELECT id FROM explore_experiences WHERE host_id = $1 AND closed_at IS NULL ORDER BY created_at DESC LIMIT 50'),
        q('app', "SELECT id FROM store_apps WHERE owner_id = $1 AND state = 'listed' ORDER BY updated_at DESC LIMIT 50"),
        q('service', "SELECT id FROM work_services WHERE owner_id = $1 AND state = 'listed' ORDER BY listed_at DESC LIMIT 50"),
      ])).flat();
      return reply.send({ ok: true, things: all.filter((x) => x.live).map((x) => ({ kind: x.kind, id: x.id, title: x.title })) });
    });

    /** This person's own posted videos that can be an ad's moving picture. */
    app.get<{ Querystring: { org?: string; format?: string } }>('/v1/ads/videos', async (req, reply) => {
      const m = await forOrg(req, reply, req.query.org);
      if (!m) return reply;
      if (!isAdFormat(req.query.format) || !adFormat(req.query.format).video) return reply.send({ ok: true, videos: [] });
      const format = req.query.format;
      const rows = await db.query<{ id: string }>("SELECT id FROM video_posts WHERE owner_id = $1 AND format = 'glints' AND status = 'posted' AND visibility = 'everyone' AND seconds >= $2 AND seconds < $3 ORDER BY posted_at DESC LIMIT 100", [m.userId, R.video.minSeconds, R.video.maxSeconds + 1]);
      const all = await Promise.all(rows.map((r) => videoOf(db, { format, maker_id: m.userId }, r.id)));
      return reply.send({ ok: true, videos: all.filter((v) => v?.live).map((v) => ({ id: v!.id, title: v!.title, seconds: Math.round(v!.seconds) })) });
    });

    app.post<{ Body: { org?: unknown; format?: unknown; name?: unknown; lang?: unknown } }>('/v1/ads', async (req, reply) => {
      const m = await forOrg(req, reply, req.body?.org);
      if (!m) return reply;
      const b = req.body ?? {};
      if (!isAdFormat(b.format)) return fail(reply, 'invalid', 'Choose what kind of ad it is.', { field: 'format' });
      if ((await db.query("SELECT 1 FROM ads WHERE org_id = $1 AND state NOT IN ('gone', 'ended')", [m.orgId])).length >= L.adsPerBusiness) return fail(reply, 'conflict', `A business can have up to ${L.adsPerBusiness} ads. Delete one first.`);
      const now = ctx.now();
      const id = newId('ad', now.getTime());
      const name = cleanText(b.name, L.nameMax).replace(/\s+/g, ' ').slice(0, L.nameMax);
      await db.query('INSERT INTO ads (id, org_id, maker_id, name, format, lang, bid_cents, daily_cents, starts_on, key, created_at, updated_at, pay_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::date, $10, $11, $11, $12)',
        [id, m.orgId, m.userId, name || `Ad ${dayOf(now)}`, b.format, (languageCodes as readonly unknown[]).includes(b.lang) ? b.lang : 'en', lowestCents(adFormat(b.format).pay ?? 'views'), leastDaily(m.band), dayOf(now), newKey(), now.toISOString(), adFormat(b.format).pay ?? 'views']);
      return send(reply, id, m.userId);
    });

    app.get<{ Params: { id: string } }>('/v1/ads/:id', async (req, reply) => {
      const x = await forAd(req, reply);
      return x ? send(reply, x.ad.id, x.userId) : reply;
    });

    // Any change to what people see or who sees it stops the ad until it has passed every check again.
    app.put<{ Params: { id: string }; Body: Record<string, unknown> }>('/v1/ads/:id', async (req, reply) => {
      const x = await forAd(req, reply);
      if (!x) return reply;
      const { ad: a } = x;
      const b = req.body ?? {};
      const f = adFormat(a.format);
      const bad = (message: string, field: string) => fail(reply, 'invalid', message, { field });
      const set: Record<string, unknown> = {};
      const again: Record<string, unknown> = {};
      if (b.name !== undefined) {
        const name = cleanText(b.name, L.nameMax).replace(/\s+/g, ' ');
        if (!name || name.length > L.nameMax) return bad(`Give the ad a name of up to ${L.nameMax} characters. Only you see it.`, 'name');
        set.name = name;
      }
      if (b.headline !== undefined && f.headline) {
        const t = cleanText(b.headline, f.headline).replace(/\s+/g, ' ');
        if ([...t].length > f.headline) return bad(`Keep the headline under ${f.headline} characters.`, 'headline');
        again.headline = t;
      }
      if (b.words !== undefined && f.text) {
        const t = cleanText(b.words, f.text).replace(/\s+/g, ' ');
        if ([...t].length > f.text) return bad(`Keep the text under ${f.text} characters.`, 'words');
        again.words = t;
      }
      if (b.lang !== undefined) {
        if (!(languageCodes as readonly unknown[]).includes(b.lang)) return bad('Choose a language from the list.', 'lang');
        again.lang = b.lang;
      }
      if (b.subject !== undefined) {
        if (!(R.subjects as unknown[]).includes(b.subject)) return bad('Choose what the ad is about.', 'subject');
        again.subject = b.subject;
      }
      if (b.video !== undefined && f.video) {
        if (b.video === null && f.video === 'optional') again.video_id = null;
        else {
          const v = typeof b.video === 'string' ? await videoOf(db, a, b.video) : null;
          if (!v?.live) return bad(`Choose one of your own posted videos that everyone can watch, ${R.video.minSeconds} to ${R.video.maxSeconds} seconds long.`, 'video');
          again.video_id = v.id;
        }
      }
      if (b.reward !== undefined && f.reward) {
        const t = cleanText(b.reward, f.reward).replace(/\s+/g, ' ');
        if ([...t].length > f.reward) return bad(`Keep the reward under ${f.reward} characters.`, 'reward');
        again.reward = t;
      }
      if (b.tag !== undefined && f.tag) {
        const t = typeof b.tag === 'string' ? topicName(cleanText(b.tag, f.tag).replace(/#/g, '')) : '';
        if ([...t].length < 3) return bad('Give the mission its own YuhTopic, 3 letters or more.', 'tag');
        const taken = meet.missions.list.some((m) => topicKey(m.topic) === topicKey(t)) || (await db.query("SELECT 1 FROM video_posts WHERE lower(topic) = lower($1) AND status <> 'removed' UNION ALL SELECT 1 FROM ads WHERE lower(tag) = lower($1) AND id <> $2 AND state <> 'gone' LIMIT 1", [t, a.id])).length > 0;
        // A new YuhTopic, so only what people post for the mission is ever counted and paid for.
        if (taken && topicKey(t) !== (a.tag ? topicKey(a.tag) : '')) return bad('People already use this YuhTopic. Choose a new one for your mission.', 'tag');
        again.tag = t;
      }
      if (b.link !== undefined || b.thing !== undefined) {
        if (typeof b.link === 'string' && b.link) {
          if (!f.things.includes('link')) return bad('This kind of ad promotes something on YuhShi.', 'thing');
          const url = allowedUrl(b.link.trim());
          if (!url || !url.startsWith('https:')) return bad('Use the full address of a safe web page, starting with https. Links to messaging or payment apps and short links can’t be used.', 'link');
          Object.assign(again, { link: url, thing_kind: 'link', thing_id: null });
        } else {
          const t = b.thing as { kind?: unknown; id?: unknown } | null;
          if (!t || typeof t.kind !== 'string' || typeof t.id !== 'string' || t.kind === 'link' || !f.things.includes(t.kind)) return bad('Choose what the ad opens.', 'thing');
          const thing = await thingOf(db, t.kind as AdThing, t.id, ctx.now());
          if (!thing || thing.owner !== a.maker_id || !thing.live) return bad('Choose something of yours that everyone can open.', 'thing');
          Object.assign(again, { link: null, thing_kind: t.kind, thing_id: t.id, ...(f.own ? { headline: thing.title } : {}) });
        }
      }
      const list = (v: unknown, ok: (s: string) => boolean, max: number): string[] | null => (Array.isArray(v) && v.length <= max && v.every((s) => typeof s === 'string' && ok(s)) ? [...new Set(v as string[])] : null);
      for (const [key, col, ok, words] of [
        ['countries', 'countries', isCountryCode, 'Choose countries from the list.'],
        ['languages', 'languages', (s: string) => (languageCodes as readonly string[]).includes(s), 'Choose languages from the list.'],
        ['topics', 'topics', (s: string) => topicsOf(a.format).includes(s), 'Choose topics from the list.'],
      ] as const) {
        if (b[key] === undefined) continue;
        const v = list(b[key], ok, L.countriesMax);
        if (!v) return bad(words, key);
        again[col] = v;
      }
      if (b.searchWords !== undefined && f.searchWords) {
        const v = Array.isArray(b.searchWords) ? [...new Set(b.searchWords.map((s) => cleanText(s, L.searchWordMax).replace(/\s+/g, ' ')).filter(Boolean))] : null;
        if (!v || v.length > f.searchWords || v.some((s) => s.length > L.searchWordMax || s.length < 2)) return bad(`Use up to ${f.searchWords} words or short phrases.`, 'searchWords');
        again.search_words = v;
      }
      const payBy = (b.payBy === undefined ? a.pay_by : b.payBy) as AdPay;
      if (f.pay ? payBy !== f.pay : payBy !== 'views' && payBy !== 'clicks') return bad('Choose what you pay for.', 'payBy');
      const whole = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
      const bid = b.bidCents === undefined ? (payBy === a.pay_by ? a.bid_cents : lowestCents(payBy)) : b.bidCents;
      if (!whole(bid) || bid < lowestCents(payBy) || bid > highestCents(payBy)) return bad(`The price can be $${(lowestCents(payBy) / 100).toFixed(2)} to $${(highestCents(payBy) / 100).toFixed(2)}.`, 'bidCents');
      const daily = b.dailyCents === undefined ? a.daily_cents : b.dailyCents;
      if (!whole(daily) || (daily < leastDaily(x.band) && daily !== a.daily_cents) || daily > L.dailyMaxCents) return bad(`An ad can use from $${(leastDaily(x.band) / 100).toFixed(2)} a day.`, 'dailyCents');
      Object.assign(set, { pay_by: payBy, bid_cents: bid, daily_cents: daily });
      const today = dayOf(ctx.now());
      const day = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
      const start = b.startsOn === undefined ? dayOf(a.starts_on) : b.startsOn;
      const end = b.endsOn === undefined ? (a.ends_on ? dayOf(a.ends_on) : null) : b.endsOn;
      const most = dayOf(new Date(ctx.now().getTime() + L.aheadDays * DAY));
      if (!day(start) || start > most || (b.startsOn !== undefined && start !== dayOf(a.starts_on) && start < today)) return bad(`Choose a first day in the next ${L.aheadDays} days.`, 'startsOn');
      if (end !== null && (!day(end) || end < start || (b.endsOn !== undefined && end < today))) return bad('The last day comes after the first.', 'endsOn');
      Object.assign(set, { starts_on: start, ends_on: end });
      const row = a as unknown as Record<string, unknown>;
      const changed = Object.entries(again).some(([k, v]) => JSON.stringify(v ?? null) !== JSON.stringify(row[k] ?? null));
      // An ended ad with new days, or one whose words changed, goes through the checks again.
      const state = changed || (a.state === 'ended' && (end === null || end >= today)) ? 'draft' : a.state;
      const cols = Object.entries({ ...set, ...(changed ? again : {}), state, ...(state === 'draft' && a.state !== 'draft' ? { reason: null, note: null } : {}) });
      await db.query(`UPDATE ads SET ${cols.map(([k], i) => `${k} = $${i + 2}`).join(', ')}, updated_at = $${cols.length + 2} WHERE id = $1`, [a.id, ...cols.map(([, v]) => v), ctx.now().toISOString()]);
      return send(reply, a.id, x.userId);
    });

    app.post<{ Params: { id: string }; Body: { data?: unknown } }>('/v1/ads/:id/picture', { bodyLimit: 640 * 1024 }, async (req, reply) => {
      const x = await forAd(req, reply);
      if (!x) return reply;
      if (!adFormat(x.ad.format).headline || adFormat(x.ad.format).video === 'needed') return fail(reply, 'invalid', 'This ad uses the picture of what it promotes.', { field: 'data' });
      if (typeof req.body?.data !== 'string') return fail(reply, 'invalid', 'Choose a picture.', { field: 'data' });
      const seen = inspect(Uint8Array.from(Buffer.from(req.body.data, 'base64')));
      if (seen.ok && Math.abs(seen.width / seen.height / shapeOf(x.ad.format) - 1) > R.picture.ratioRoom) return fail(reply, 'invalid', `This picture is the wrong shape. Crop it to ${adFormat(x.ad.format).shape}.`, { field: 'data' });
      if (seen.ok && seen.width < R.picture.minWidth) return fail(reply, 'invalid', `This picture is too small. Choose one at least ${R.picture.minWidth} pixels wide.`, { field: 'data' });
      const old = await db.query<{ id: string; user_id: string; file_key: string | null; sizes: string | null }>("SELECT id, user_id, file_key, sizes FROM profile_photos WHERE live_id = $1 AND kind = 'ad' AND status <> 'escalated'", [x.ad.id]);
      const sent = await uploadPicture(ctx, scanner, reply, x.userId, 'ad', req.body.data, null, null, x.ad.id);
      if (reply.statusCode < 300) {
        for (const p of old) await removePhoto(ctx, p);
        await db.query("UPDATE ads SET state = 'draft', updated_at = $2 WHERE id = $1", [x.ad.id, ctx.now().toISOString()]);
      }
      return sent;
    });
    app.get<{ Params: { id: string }; Querystring: { w?: string } }>('/v1/ads/:id/picture', async (req, reply) => {
      const userId = await requireUser(db, ctx.now(), req, reply);
      if (!userId) return reply;
      const ad = await adById(db, req.params.id);
      const p = ad ? await adPicture(db, ad.id) : null;
      const role = ad?.org_id ? await roleIn(db, ad.org_id, userId) : null;
      const theirs = role === 'owner' || role === 'admin';
      if (!ad || !p || p.status === 'escalated' || (!theirs && (ad.state !== 'running' || p.status !== 'shown'))) return none(reply) ?? reply;
      return (await sendPicture(ctx, reply, p, Number(req.query.w))) ?? none(reply) ?? reply;
    });

    app.post<{ Params: { id: string } }>('/v1/ads/:id/send', async (req, reply) => {
      const x = await forAd(req, reply);
      if (!x) return reply;
      const { ad: a } = x;
      if (a.state === 'running' || a.state === 'team' || a.state === 'checking') return send(reply, a.id, x.userId);
      const pic = await adPicture(db, a.id);
      const left = missing(a, !!pic && pic.status !== 'refused');
      if (left.length) return fail(reply, 'conflict', 'Something is still missing in this ad.', { field: left[0]! });
      if (a.format === 'mission' && (await moneyOf(db, a.org_id!, ctx.now())).leftMilli < missionFrom * MILLI && !(await db.query('SELECT 1 FROM ad_done WHERE ad_id = $1 LIMIT 1', [a.id])).length) return fail(reply, 'conflict', `A sponsored mission starts from $${missionFrom / 100}. Add money in Billing first; what isn’t used can go back.`, { field: 'money' });
      const now = ctx.now().toISOString();
      await db.query("UPDATE ads SET state = 'checking', reason = NULL, note = NULL, sent_at = $2, updated_at = $2 WHERE id = $1", [a.id, now]);
      await settleAd(ctx, (await adById(db, a.id))!);
      return send(reply, a.id, x.userId);
    });
    app.post<{ Params: { id: string }; Body: { on?: unknown } }>('/v1/ads/:id/pause', async (req, reply) => {
      const x = await forAd(req, reply);
      if (!x) return reply;
      await db.query('UPDATE ads SET paused = $2 WHERE id = $1', [x.ad.id, req.body?.on === true]);
      return send(reply, x.ad.id, x.userId);
    });
    app.delete<{ Params: { id: string } }>('/v1/ads/:id', async (req, reply) => {
      const x = await forAd(req, reply);
      if (!x) return reply;
      await db.query("UPDATE ads SET state = 'gone', key = NULL, updated_at = $2 WHERE id = $1", [x.ad.id, ctx.now().toISOString()]);
      return reply.send({ ok: true });
    });
    app.post<{ Body: { org?: unknown } }>('/v1/ads/money/back', async (req, reply) => {
      const m = await forOrg(req, reply, req.body?.org);
      if (!m) return reply;
      if ((await roleIn(db, m.orgId, m.userId)) !== 'owner') return fail(reply, 'forbidden', 'Only the owner can ask for the money back.');
      const n = await giveBackUnused(ctx, m.orgId);
      return n ? reply.send({ ok: true }) : fail(reply, 'conflict', 'There is no unused money that can go back by itself. YuhSupport can help.');
    });

    // ---- One ad for one place ----

    app.post<{ Body: { place?: unknown; country?: unknown; topic?: unknown; query?: unknown; lang?: unknown; space?: unknown } }>('/v1/ads/one', async (req, reply) => {
      const userId = await requireUser(db, ctx.now(), req, reply);
      if (!userId) return reply;
      const b = req.body ?? {};
      if (!isAdPlace(b.place)) return fail(reply, 'invalid', 'This place has no ads.');
      const text = (v: unknown, n: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : null);
      const ask = { place: b.place, country: typeof b.country === 'string' && isCountryCode(b.country) ? b.country : null, topic: text(b.topic, 40), query: text(b.query, 80), lang: text(b.lang, 12) ?? 'en', space: typeof b.space === 'string' && isId(b.space, 'space') ? b.space : null };
      const got = await pickAd(ctx, userId, ask);
      // No paid ad: a list place may show one of YuhShi's own, never to someone who has no ads (registers/ads.v1.json house).
      if (!got) return reply.send({ ok: true, ad: null, house: await houseCard(ctx, userId, ask.place) });
      const a = got.ad;
      const f = adFormat(a.format);
      const v = a.video_id ? await videoOf(db, a, a.video_id) : null;
      // Only what the player needs: how big each copy is, never where it is kept.
      const size = (c: { bytes: number; height?: number } | null | undefined) => (c ? { bytes: c.bytes, height: c.height ?? 0 } : null);
      const moving = v ? { ...v, copies: { main: size(v.copies.main), small: size(v.copies.small) } } : null;
      const title = f.own && a.thing_kind && a.thing_id ? ((await thingOf(db, a.thing_kind, a.thing_id, ctx.now()))?.title ?? null) : null;
      return reply.header('cache-control', 'private, no-store').send({
        ok: true,
        ad: { show: got.show, id: a.id, format: a.format, by: got.org, lang: a.lang, ...(f.headline ? { headline: a.headline, words: a.words } : {}), thing: { kind: a.thing_kind, id: a.thing_id, ...(title ? { title } : {}) }, host: a.link_host, ...(a.tag ? { tag: a.tag, reward: a.reward } : {}), ...(moving ? { video: { id: moving.id, seconds: moving.seconds, aspect: moving.aspect, copies: moving.copies } } : {}), why: { country: a.countries.length > 0, language: a.languages.length > 0, topic: a.topics.length > 0 ? ask.topic : null, search: a.format === 'search' } },
      });
    });
    app.post<{ Params: { id: string }; Body: { did?: unknown } }>('/v1/ads/shows/:id', async (req, reply) => {
      const userId = await requireUser(db, ctx.now(), req, reply);
      if (!userId) return reply;
      const did = req.body?.did;
      if ((did !== 'seen' && did !== 'tap') || !isId(req.params.id, 'adShow')) return fail(reply, 'invalid', 'This can’t be counted.');
      const a = await countShow(ctx, userId, req.params.id, did);
      if (!a) return none(reply) ?? reply;
      return reply.send({ ok: true, ...(did === 'tap' && a.link ? { link: a.link } : {}) });
    });
    // ---- Ask the business (registers/ads.v1.json ask): the words reach the business, never who asked ----

    app.post<{ Params: { id: string }; Body: { words?: unknown; lang?: unknown } }>('/v1/ads/shows/:id/ask', async (req, reply) => {
      const userId = await requireUser(db, ctx.now(), req, reply);
      if (!userId) return reply;
      if (!isId(req.params.id, 'adShow')) return none(reply) ?? reply;
      const s = (await db.query<{ ad_id: string; org_id: string }>('SELECT s.ad_id, a.org_id FROM ad_shows s JOIN ads a ON a.id = s.ad_id WHERE s.id = $1 AND a.state = \'running\'', [req.params.id]))[0];
      if (!s) return none(reply) ?? reply;
      const words = cleanText(req.body?.words, R.ask.askMax).replace(/\s+/g, ' ');
      if ([...words].length < 2 || [...words].length > R.ask.askMax) return fail(reply, 'invalid', `Ask in up to ${R.ask.askMax} characters.`, { field: 'words' });
      // Never a phone number, an address or another app: people meet the business on YuhShi.
      if (offPlatform(words)) return fail(reply, 'invalid', 'Questions can’t share phone numbers, addresses, other apps or payment details. The business answers you here.', { field: 'words' });
      const lang = typeof req.body?.lang === 'string' && (languageCodes as readonly string[]).includes(req.body.lang) ? req.body.lang : 'en';
      const id = newId('adAsk', ctx.now().getTime());
      await db.query('INSERT INTO ad_asks (id, ad_id, org_id, asker_id, words, lang, asked_at) VALUES ($1, $2, $3, $4, $5, $6, $7)', [id, s.ad_id, s.org_id, userId, words, lang, ctx.now().toISOString()]);
      const ad = await adById(db, s.ad_id);
      if (ad?.maker_id) await notify(db, { userId: ad.maker_id, kind: 'ad-asked', subject: `ad:${s.ad_id}`, now: ctx.now() });
      return reply.send({ ok: true, id });
    });
    app.get<{ Params: { id: string } }>('/v1/ads/:id/asks', async (req, reply) => {
      const x = await forAd(req, reply);
      if (!x) return reply;
      const rows = await db.query<{ id: string; words: string; lang: string; answer: string | null; asked_at: string | Date; answered_at: string | Date | null }>('SELECT id, words, lang, answer, asked_at, answered_at FROM ad_asks WHERE ad_id = $1 ORDER BY answer IS NULL DESC, asked_at DESC LIMIT 100', [x.ad.id]);
      return reply.send({ ok: true, asks: rows.map((r) => ({ id: r.id, words: r.words, lang: r.lang, answer: r.answer, askedAt: new Date(r.asked_at).toISOString(), answeredAt: r.answered_at ? new Date(r.answered_at).toISOString() : null })) });
    });
    app.post<{ Params: { id: string; ask: string }; Body: { answer?: unknown } }>('/v1/ads/:id/asks/:ask', async (req, reply) => {
      const x = await forAd(req, reply);
      if (!x) return reply;
      const answer = cleanText(req.body?.answer, R.ask.answerMax).replace(/\s+/g, ' ');
      if ([...answer].length < 1 || [...answer].length > R.ask.answerMax) return fail(reply, 'invalid', `Answer in up to ${R.ask.answerMax} characters.`, { field: 'answer' });
      if (offPlatform(answer)) return fail(reply, 'invalid', 'Answers can’t share phone numbers, addresses, other apps or payment details. Point people to what you sell on YuhShi.', { field: 'answer' });
      const r = (await db.query<{ asker_id: string }>('UPDATE ad_asks SET answer = $3, answered_by = $4, answered_at = $5 WHERE id = $1 AND ad_id = $2 AND answer IS NULL RETURNING asker_id', [req.params.ask, x.ad.id, answer, x.userId, ctx.now().toISOString()]))[0];
      if (!r) return none(reply) ?? reply;
      await notify(db, { userId: r.asker_id, kind: 'ad-reply', subject: `ask:${req.params.ask}`, now: ctx.now() });
      return reply.send({ ok: true });
    });
    // What the business answered, for the person who asked (the notice opens it).
    app.get<{ Params: { ask: string } }>('/v1/ads/asks/:ask', async (req, reply) => {
      const userId = await requireUser(db, ctx.now(), req, reply);
      if (!userId) return reply;
      const r = (await db.query<{ words: string; answer: string | null; org: string; ad_id: string }>('SELECT k.words, k.answer, o.name AS org, k.ad_id FROM ad_asks k JOIN orgs o ON o.id = k.org_id WHERE k.id = $1 AND k.asker_id = $2', [req.params.ask, userId]))[0];
      if (!r) return none(reply) ?? reply;
      return reply.send({ ok: true, ask: { words: r.words, answer: r.answer, by: r.org } });
    });
    // A YuhSpace's owner switches ads in its feed on or off (off by default).
    app.put<{ Params: { id: string }; Body: { on?: unknown } }>('/v1/spaces/:id/ads', async (req, reply) => {
      const userId = await requireUser(db, ctx.now(), req, reply);
      if (!userId) return reply;
      if (!isId(req.params.id, 'space') || typeof req.body?.on !== 'boolean') return fail(reply, 'invalid', 'This can’t be changed.');
      const r = await db.query('UPDATE yuh_spaces SET ads_on = $3 WHERE id = $1 AND (founder_id = $2 OR EXISTS (SELECT 1 FROM yuh_space_members m WHERE m.space_id = $1 AND m.user_id = $2 AND m.role IN (\'founder\', \'owner\'))) RETURNING id', [req.params.id, userId, req.body.on]);
      if (!r.length) return fail(reply, 'forbidden', 'Only the space’s founder or owners can change this.');
      return reply.send({ ok: true, on: req.body.on });
    });

    app.post<{ Params: { id: string } }>('/v1/ads/:id/hide', async (req, reply) => {
      const userId = await requireUser(db, ctx.now(), req, reply);
      if (!userId) return reply;
      if (!isId(req.params.id, 'ad')) return none(reply) ?? reply;
      await db.query("INSERT INTO hidden_items (user_id, subject_kind, subject_id, created_at) VALUES ($1, 'ad', $2, $3) ON CONFLICT DO NOTHING", [userId, req.params.id, ctx.now().toISOString()]);
      return reply.send({ ok: true });
    });

    // ---- The Console: what the checks can't be sure of ----

    async function desk(staffId: string) {
      const rows = await db.query<Ad & { org: string }>(`SELECT ${AD}, o.name AS org FROM ads a JOIN orgs o ON o.id = a.org_id WHERE a.state = 'team' OR (a.state = 'running' AND EXISTS (SELECT 1 FROM reports r WHERE r.subject_kind = 'ad' AND r.subject_id = a.id AND r.created_at > coalesce(a.decided_at, a.created_at))) ORDER BY (a.state = 'team') DESC, a.sent_at LIMIT 100`);
      const running = Number((await db.query<{ n: string | number }>("SELECT count(*) AS n FROM ads WHERE state = 'running'"))[0]?.n ?? 0);
      const who = await people(db, rows.map((r) => r.maker_id).filter((x): x is string => !!x), ctx.now());
      const items = [];
      for (const a of rows) {
        const thing = a.thing_kind && a.thing_kind !== 'link' && a.thing_id ? await thingOf(db, a.thing_kind, a.thing_id, ctx.now()) : null;
        const reports = await db.query<{ reason: string; note: string | null }>("SELECT reason, note FROM reports WHERE subject_kind = 'ad' AND subject_id = $1 AND created_at > $2 ORDER BY created_at DESC LIMIT 20", [a.id, new Date(a.decided_at ?? a.created_at).toISOString()]);
        const pic = await adPicture(db, a.id);
        const role = a.org_id ? await roleIn(db, a.org_id, staffId) : null;
        items.push({
          id: a.id, business: a.org, maker: a.maker_id ? (who.get(a.maker_id)?.username ?? null) : null, name: a.name, format: a.format, headline: a.headline, words: a.words, video: a.video_id, tag: a.tag, reward: a.reward, lang: a.lang, subject: a.subject, searchWords: a.search_words, link: a.link, thing: thing ? { kind: a.thing_kind, title: thing.title } : null,
          countries: a.countries, topics: a.topics, checks: a.checks, state: a.state, sentAt: a.sent_at ? new Date(a.sent_at).toISOString() : null, picture: pic && pic.status !== 'escalated' && pic.status !== 'refused' ? pic.id : null, pictureHeld: pic?.status === 'held', reports, canAct: !role,
        });
      }
      const steps = await db.query<{ ad_id: string; did: string; reason: string | null; note: string | null; by_id: string | null; at: string | Date }>('SELECT ad_id, did, reason, note, by_id, at FROM ad_decisions ORDER BY id DESC LIMIT 30');
      const by = await people(db, steps.map((s) => s.by_id).filter((x): x is string => !!x), ctx.now());
      return { ok: true, items, running, reasons: REASONS, steps: steps.map((s) => ({ id: s.ad_id, did: s.did, reason: s.reason, note: s.note, by: s.by_id ? (by.get(s.by_id)?.username ?? null) : null, at: new Date(s.at).toISOString() })) };
    }
    app.get('/internal/v1/ads', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, ROLE);
      return staff ? reply.header('cache-control', 'no-store').send(await desk(staff)) : reply;
    });
    app.get<{ Params: { id: string } }>('/internal/v1/ads/:id/picture', async (req, reply) => {
      if (!(await requireStaffRole(ctx, req, reply, ROLE))) return reply;
      const p = await adPicture(db, req.params.id);
      return (p && p.status !== 'escalated' ? await sendPicture(ctx, reply, p, 720) : null) ?? none(reply) ?? reply;
    });
    app.get<{ Params: { id: string } }>('/internal/v1/ads/:id/video', async (req, reply) => {
      if (!(await requireStaffRole(ctx, req, reply, ROLE))) return reply;
      const v = (await db.query<{ copies: { main: { key: string; type: string } } }>('SELECT v.copies FROM ads a JOIN video_posts v ON v.id = a.video_id AND v.owner_id = a.maker_id WHERE a.id = $1 AND v.removed_at IS NULL', [req.params.id]))[0];
      return (v ? await serveStored(req, reply, ctx.files, v.copies.main.key, v.copies.main.type) : null) ?? none(reply) ?? reply;
    });
    app.post<{ Params: { id: string }; Body: { did?: unknown; reason?: unknown; note?: unknown } }>('/internal/v1/ads/:id', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, ROLE);
      if (!staff) return reply;
      const a = await adById(db, req.params.id);
      const { did, reason } = req.body ?? {};
      const note = cleanText(req.body?.note, 500);
      if (!a?.org_id || (a.state !== 'team' && a.state !== 'running')) return fail(reply, 'conflict', 'This ad has moved on. Load the page again.');
      if (await roleIn(db, a.org_id, staff)) return fail(reply, 'forbidden', 'Someone else has to look at an ad of a business you are in.');
      if (did !== 'approve' && did !== 'decline') return fail(reply, 'invalid', 'Choose what to do.');
      if (did === 'decline' && !REASONS.includes(reason as string)) return fail(reply, 'invalid', 'Choose the reason.', { field: 'reason' });
      const now = ctx.now();
      if (did === 'approve') {
        // The rules a machine is sure of are not a person's to waive.
        const { checks } = await checkAd(ctx, a);
        if (checks.some((c) => c.state === 'fix')) return fail(reply, 'conflict', 'A check says this has to change first. Decline it with the reason.');
        const pic = await adPicture(db, a.id);
        if (pic?.status === 'checking') return fail(reply, 'conflict', 'Its picture is still being checked. Try again in a minute.');
        await db.query("UPDATE profile_photos SET status = 'shown', checked_at = $2 WHERE live_id = $1 AND kind = 'ad' AND status = 'held'", [a.id, now.toISOString()]);
        await db.query("UPDATE ads SET state = 'running', checks = $2, reason = NULL, note = NULL, decided_at = $3, link_at = $3 WHERE id = $1", [a.id, JSON.stringify(checks.map((c) => ({ id: c.id, state: 'ok' }))), now.toISOString()]);
      } else await db.query("UPDATE ads SET state = 'declined', reason = $2, note = $3, decided_at = $4 WHERE id = $1", [a.id, reason, note || null, now.toISOString()]);
      await db.query('INSERT INTO ad_decisions (ad_id, did, reason, note, by_id, at) VALUES ($1, $2, $3, $4, $5, $6)', [a.id, did === 'decline' && a.state === 'running' ? 'stop' : did, did === 'decline' ? reason : null, note || null, staff, now.toISOString()]);
      if (a.maker_id) await notify(db, { userId: a.maker_id, kind: 'ad-answered', subject: `ad:${a.id}:${now.getTime()}`, now });
      return reply.send(await desk(staff));
    });
  };
}
