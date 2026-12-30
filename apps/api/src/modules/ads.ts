import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { isId, newId } from '@yuhshi/contracts';
import { isCountryCode } from '@yuhshi/geo';
import { languageCodes } from '@yuhshi/registers';
import { meet } from '@yuhshi/registers/meet';
import { topicKey, topicName } from '@yuhshi/registers/topics';
import { TestImageScanner, type ImageScanner } from '@yuhshi/providers';
import { ads as R, adFormat, adPlaces, highestCents, instreamBreaks, isAdFormat, isAdGoal, isAdPlace, leastDaily, missionFrom, lowestCents, MILLI, paysFor, placesOf, privateSearch, answersOf, readExtra, takesExtra, type AdExtra, firstEnd, rightsDay, type AdRight, type AdVersion, takesPhotos, takesReady, type AdBusy, bigChange, isAdWay, leftCents, learning, mostCents, resultOf, sameWhere, isAdDevice, whereFor, wherePart, shapeAt, shapeOf, shapesOf, topicsOf, unitMilli, type AdFormat, type AdGoal, type AdPay, type AdPlace, type AdThing, type AdWay, type WhereChoice, practiceResults, roleAtLeast, type AdRole, offerCode, takesOffer } from '@yuhshi/registers/ads';
import { chanceTable, raised } from '../ad-limits';
import { askWaits, copyAd } from '../ads-copy';
import { AD, adById, adPicture, morePhotos, type AdQuestion, cardsOf, cardsNow, priceNow, soldOut, whoCode as whoOf, checkAd, countResult, countShow, countAnswer, countPlayed, countWatched, totalsOf, type Later, dayOf, giveBackUnused, houseCard, missing, moneyOf, newKey, pickAd, settleAd, thingOf, videoOf, type Ad, type Card } from '../ads';
import { labelsForText } from '@yuhshi/scan';
const offPlatform = (text: string) => labelsForText(text).some((l) => l === 'contact-details' || l === 'payment-details' || l === 'sensitive-numbers');
import { requireSession, requireUser } from '../auth';
import { bandOf } from '../billing-plans';
import { serveStored } from '../large-files';
import { sendPicture } from '../live-pictures';
import { orgById, roleIn } from '../orgs';
import { logChange, readOf, whatChanged } from '../ads-results';
import { codeSpells } from '../blocked-words';
import { adRoleOf, holdOf, howItGoes, managersOf, watchRaise } from '../ads-running';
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
/** Where and when an ad shows, as saved choices keep it. */
const whereOf = (a: Ad): WhereChoice => ({ countries: a.countries, countriesOut: a.countries_out, languages: a.languages, topics: a.topics, avoid: a.avoid, places: a.places, towns: a.towns, days: a.days, hours: a.hours, devices: a.devices });
const REASONS = R.reasons as string[];
const few = (n: number) => (n === 0 || n >= R.few ? n : null);
/** The goal that fits a kind of ad made on its own. */
const goalOf = (f: AdFormat): AdGoal => (f === 'lead' ? 'leads' : f === 'listing' || f === 'shop' || f === 'collection' ? 'sales' : f === 'event' || f === 'mission' || f === 'post' || f === 'message' || f === 'boost' ? 'engagement' : f === 'app' ? 'installs' : f === 'yarn' || f === 'instream' || f === 'glint' || f === 'vista' ? 'awareness' : 'traffic');

type Mine = { userId: string; sessionId: string; /** Whose ads they are: the owner's, when someone makes them for the business. */ as: string; role: AdRole; orgId: string; band: ReturnType<typeof bandOf> };

export function adsModule(ctx: AppContext) {
  const { db } = ctx;
  const scanner: ImageScanner = ctx.providers.imageScan ?? new TestImageScanner();
  return async (app: FastifyInstance) => {
    const none = (reply: FastifyReply) => (fail(reply, 'notFound', 'There is nothing here.'), null);
    /** This person, when they may look after this business's ads. */
    async function forOrg(req: FastifyRequest, reply: FastifyReply, orgId: unknown, least: AdRole = 'admin'): Promise<Mine | null> {
      const s = await requireSession(db, ctx.now(), req, reply);
      if (!s) return null;
      const role = typeof orgId === 'string' ? await adRoleOf(db, orgId, s.userId) : null;
      if (!role) return none(reply);
      if (!roleAtLeast(role, least)) return fail(reply, 'forbidden', least === 'make' ? 'Your role can look at these ads, not change them.' : 'The owner or a manager of the business does this.'), null;
      const u = (await db.query<{ country: string | null }>('SELECT country FROM users WHERE id = $1', [s.userId]))[0]!;
      // Someone who makes ads makes them for the owner: with the owner's things, videos and answers.
      const as = role === 'make' ? (await orgById(db, orgId as string))!.owner_id : s.userId;
      return { userId: s.userId, sessionId: s.sessionId, as, role, orgId: orgId as string, band: bandOf(u.country) };
    }
    async function forAd(req: FastifyRequest, reply: FastifyReply, least: AdRole = 'admin'): Promise<(Mine & { ad: Ad }) | null> {
      const ad = await adById(db, (req.params as { id: string }).id);
      const m = await forOrg(req, reply, ad?.org_id ?? 'none', least);
      if (!m || !ad) return null;
      // What runs or waits is the owner's and the managers' to change.
      if (least === 'make' && m.role === 'make' && (ad.state === 'running' || ad.state === 'team' || ad.state === 'checking')) return fail(reply, 'forbidden', 'This ad is running or being checked. The owner or a manager changes it.'), null;
      return { ...m, ad };
    }
    /** Raised what the ads may use: a second person may be needed, and a strange sign-in is stopped. */
    const more = async (m: Mine) => {
      await raised(db, m.orgId, m.userId);
      await watchRaise(ctx, m.orgId, m);
    };

    async function view(a: Ad, userId: string) {
      const now = ctx.now();
      const moving = a.video_id ? await videoOf(db, a, a.video_id, ctx.now()) : null;
      const pic = adFormat(a.format).headline ? await adPicture(db, a.id) : null;
      const thing = a.thing_kind && a.thing_kind !== 'link' && a.thing_id ? await thingOf(db, a.thing_kind, a.thing_id, now) : null;
      const n = (await db.query<{ watched: string | number; places: string | number; sales_cents: string | number; views: string | number; clicks: string | number; milli: string | number; today: string | number; done: string | number; sales: string | number; leads: string | number; messages: string | number; installs: string | number }>('SELECT coalesce(sum(watched), 0) AS watched, coalesce(sum(places), 0) AS places, coalesce(sum(sales_cents), 0) AS sales_cents, coalesce(sum(done), 0) AS done, coalesce(sum(sales), 0) AS sales, coalesce(sum(leads), 0) AS leads, coalesce(sum(messages), 0) AS messages, coalesce(sum(installs), 0) AS installs, coalesce(sum(views), 0) AS views, coalesce(sum(clicks), 0) AS clicks, coalesce(sum(milli), 0) AS milli, coalesce(sum(milli) FILTER (WHERE day = $2::date), 0) AS today FROM ad_days WHERE ad_id = $1', [a.id, dayOf(now)]))[0]!;
      const cards = await cardsOf(db, a.id);
      const cardPics = await Promise.all(cards.map((c) => adPicture(db, a.id, { card: c.id })));
      // Which cards can be had now: the others left the ad by themselves (registers/ads.v1.json follow).
      const here = cards.length ? new Set((await cardsNow(db, a.id, now, null)).map((c) => c.id)) : null;
      const shapes: Record<string, string> = {};
      for (const sh of shapesOf(a.format)) {
        const p = await adPicture(db, a.id, { shape: sh });
        if (p && p.shape === sh && p.status !== 'refused' && p.status !== 'escalated') shapes[sh] = p.id;
      }
      const byPlace = await db.query<{ place: string; views: string | number; clicks: string | number }>('SELECT place, sum(views) AS views, sum(clicks) AS clicks FROM ad_place_days WHERE ad_id = $1 GROUP BY place ORDER BY sum(views) DESC', [a.id]);
      const saves = Number((await db.query<{ n: string | number }>('SELECT count(*) AS n FROM ad_saved WHERE ad_id = $1', [a.id]))[0]?.n ?? 0);
      const twin = (await db.query<{ id: string }>('SELECT id FROM ads WHERE (test_of = $1 OR id = $2) AND id <> $1 AND state <> \'gone\' LIMIT 1', [a.id, a.test_of]))[0]?.id ?? null;
      const camp = a.campaign_id ? (await db.query<{ id: string; name: string; goal: AdGoal; daily_cents: number | null; total_cents: number | null }>('SELECT id, name, goal, daily_cents, total_cents FROM ad_campaigns WHERE id = $1', [a.campaign_id]))[0] ?? null : null;
      const saved = a.choice_id ? (await db.query<{ id: string; name: string; what: WhereChoice }>('SELECT id, name, what FROM ad_choices WHERE id = $1', [a.choice_id]))[0] : undefined;
      const choice = saved ? { id: saved.id, name: saved.name, /** Changed by hand since. */ changed: !sameWhere(whereFor(a.format, saved.what), whereOf(a)) } : null;
      // Learning starts when it was approved, or when something big changed after that.
      const from = a.state === 'running' && (a.learn_at ?? a.decided_at) ? new Date(a.learn_at ?? a.decided_at!) : null;
      const since = Math.max(0, Number(n.views) - Number(a.learn_views));
      // What is left is the owner's alone, like every sale (registers/ads.v1.json left).
      const owner = a.org_id ? (await roleIn(db, a.org_id, userId)) === 'owner' : false;
      const goalResult = camp ? resultOf(camp.goal) : 'clicks';
      const got = Number(a.worth_cents !== null ? (goalResult === 'views' ? n.clicks : n[goalResult as 'clicks']) : n.sales);
      const left = !owner ? undefined : { costCents: a.cost_cents, worthCents: a.worth_cents, results: few(got), /** Null while there are too few results to say. */ cents: got >= R.few ? leftCents({ cameInCents: a.worth_cents !== null ? got * a.worth_cents : Number(n.sales_cents), results: got, costCents: a.cost_cents, spentCents: Math.round(Number(n.milli) / MILLI) }) : null };
      const practised = a.practice && a.practice_at && a.state === 'draft';
      const goes = await howItGoes(db, a, now);
      const role = a.org_id ? await adRoleOf(db, a.org_id, userId) : null;
      const reached = Number((await db.query<{ n: string | number }>('SELECT count(DISTINCT who) AS n FROM ad_reach WHERE ad_id = $1', [a.id]))[0]?.n ?? 0);
      return {
        id: a.id, orgId: a.org_id, name: a.name, format: a.format, thing: a.thing_kind ? { kind: a.thing_kind, id: a.thing_id, title: thing?.title ?? null, live: a.thing_kind === 'link' ? true : (thing?.live ?? false) } : null, link: a.link,
        headline: a.headline, words: a.words, lang: a.lang, subject: a.subject, searchWords: a.search_words, countries: a.countries, languages: a.languages, topics: a.topics, payBy: a.pay_by, bidCents: a.bid_cents, dailyCents: a.daily_cents,
        startsOn: dayOf(a.starts_on), endsOn: a.ends_on ? dayOf(a.ends_on) : null, state: practised ? ('running' as const) : a.state, may: role, practice: a.practice, ready: !!a.ready_at && a.state === 'draft', sent: !!a.sent_at, tired: goes.tired, odd: goes.odd, paused: a.paused, checks: a.checks, reason: a.reason, note: a.note, mine: a.maker_id === userId, tag: a.tag, reward: a.reward,
        video: a.video_id ? { id: a.video_id, title: moving?.title ?? null, seconds: moving?.seconds ?? 0, whole: Math.round(moving?.whole ?? 0), by: moving?.creator?.username ?? null, live: moving?.live ?? false } : null,
        picture: pic && pic.status !== 'refused' && pic.status !== 'escalated' ? pic.id : null, pictureRefused: pic?.status === 'refused',
        missing: missing(a, !!pic && pic.status !== 'refused', cards.map((c, i) => ({ ...c, pictured: !!cardPics[i] && cardPics[i]!.status !== 'refused' }))),
        campaign: camp ? { id: camp.id, name: camp.name, goal: camp.goal, dailyCents: camp.daily_cents, totalCents: camp.total_cents } : null, bring: a.bring_id, setId: a.set_id,
        countriesOut: a.countries_out, towns: a.towns, devices: a.devices, choice,
        headlines: a.headlines, texts: a.texts, versions: a.versions, cut: a.cut_seconds ? { from: a.cut_from ?? 0, seconds: a.cut_seconds } : null, aiPicture: a.ai_picture, rights: a.rights,
        ...(a.headlines.length || a.texts.length ? { pairs: (await db.query<{ pair: number; views: string | number; clicks: string | number }>('SELECT pair, sum(views) AS views, sum(clicks) AS clicks FROM ad_pair_days WHERE ad_id = $1 GROUP BY pair ORDER BY pair', [a.id])).map((x) => ({ pair: x.pair, views: Number(x.views), clicks: Number(x.clicks) })) } : {}),
        offer: a.offer, extra: a.extra, ...(a.extra && a.extra.kind !== 'countdown' ? { answers: await answers(a) } : {}),
        soldOut: a.state === 'running' && (await soldOut(db, a.thing_kind, a.thing_id, now)),
        bidWay: a.bid_way, targetCents: a.target_cents, later: a.later, learning: learning(from, since, now), ...(left ? { left } : {}),
        places: a.places, days: a.days, hours: a.hours, cap: a.cap, avoid: a.avoid, button: a.button, fields: a.fields, questions: a.questions, privacyUrl: a.privacy_url,
        cards: cards.map((c, i) => ({ id: c.id, n: c.n, ...(here ? { here: here.has(c.id) } : {}), headline: c.headline, thing: c.thing_kind ? { kind: c.thing_kind, id: c.thing_id } : null, link: c.link, picture: cardPics[i] && cardPics[i]!.status !== 'refused' && cardPics[i]!.status !== 'escalated' ? cardPics[i]!.id : null })),
        ...(takesPhotos(a.format) ? { photos: await photosOf(a) } : {}), busy: a.busy, worth: a.worth, answersReady: a.ready, formIntro: a.form_intro, formThanks: a.form_thanks,
        shapes, test: twin ? { other: twin, isB: !!a.test_of, keep: a.test_keep, won: a.test_won } : null,
        results: practised ? { done: 0, todayCents: 0, watched: 0, places: null, leads: 0, messages: 0, installs: 0, saves: null, sales: null, asks: 0, ...practiceResults({ payBy: a.pay_by, bidCents: a.bid_cents, dailyCents: a.daily_cents, format: a.format, places: a.places }) } : { watched: Number(n.watched), places: few(Number(n.places)), leads: Number(n.leads), messages: Number(n.messages), installs: Number(n.installs), saves: few(saves), byPlace: byPlace.map((p) => ({ place: p.place, views: Number(p.views), clicks: Number(p.clicks) })),
          done: Number(n.done), views: Number(n.views), clicks: Number(n.clicks), reached: few(reached), /** Sales inside YuhShi after a tap, from few on, never who. */ sales: few(Number(n.sales)), asks: Number((await db.query<{ n: string | number }>(`SELECT count(*) AS n FROM ad_asks k WHERE k.ad_id = $1 AND ${askWaits}`, [a.id]))[0]?.n ?? 0), spentCents: Math.round(Number(n.milli) / MILLI), todayCents: Math.round(Number(n.today) / MILLI) },
      };
    }
    /** Its photos after the first, and what each brought; the first is 0. */
    const photosOf = async (a: Ad) => {
      const had = await db.query<{ photo: number; views: string | number; clicks: string | number }>('SELECT photo, sum(views) AS views, sum(clicks) AS clicks FROM ad_photo_days WHERE ad_id = $1 GROUP BY photo', [a.id]);
      const of = (n: number) => ({ views: Number(had.find((x) => x.photo === n)?.views ?? 0), clicks: Number(had.find((x) => x.photo === n)?.clicks ?? 0) });
      return { more: (await morePhotos(db, a.id)).map((p) => ({ ...p, ...of(p.n) })), first: of(0) };
    };
    /** What was answered, as totals, once enough people have (registers/ads.v1.json extra): null until then. */
    const answers = async (a: Ad): Promise<number[] | null> => {
      const rows = await db.query<{ answer: number; n: number }>('SELECT answer, n FROM ad_answers WHERE ad_id = $1', [a.id]);
      return rows.reduce((n, r) => n + r.n, 0) < R.few ? null : Array.from({ length: answersOf(a.extra!) }, (_, i) => rows.find((r) => r.answer === i)?.n ?? 0);
    };
    const send = async (reply: FastifyReply, id: string, userId: string) => reply.send({ ok: true, ad: await view((await adById(db, id))!, userId) });

    // ---- A business's ads ----

    app.get<{ Querystring: { org?: string } }>('/v1/ads', async (req, reply) => {
      const m = await forOrg(req, reply, req.query.org, 'look');
      if (!m) return reply;
      const now = ctx.now();
      const from = dayOf(new Date(now.getTime() - (R.reachDays - 1) * DAY));
      // Ads made before campaigns each get a campaign and an ad set of their own, with a goal that fits their kind.
      for (const o of await db.query<{ id: string; name: string; format: AdFormat; created_at: string | Date }>("SELECT id, name, format, created_at FROM ads WHERE org_id = $1 AND campaign_id IS NULL AND state <> 'gone'", [m.orgId])) {
        const goal = goalOf(o.format);
        const at = new Date(o.created_at).toISOString();
        const cid = newId('adCampaign', now.getTime());
        const sid = newId('adSet', now.getTime());
        await db.query('INSERT INTO ad_campaigns (id, org_id, name, goal, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $5)', [cid, m.orgId, o.name, goal, at]);
        await db.query('INSERT INTO ad_sets (id, campaign_id, name, created_at) VALUES ($1, $2, $3, $4)', [sid, cid, o.name, at]);
        await db.query('UPDATE ads SET campaign_id = $2, set_id = $3 WHERE id = $1', [o.id, cid, sid]);
      }
      const rows = await db.query<Ad>(`SELECT ${AD} FROM ads a WHERE a.org_id = $1 AND a.state <> 'gone' ORDER BY a.created_at DESC, a.id DESC`, [m.orgId]);
      const campaigns = await db.query<{ id: string; name: string; goal: AdGoal; daily_cents: number | null; total_cents: number | null; used: string | number; paused: boolean; bring_kind: string | null; bring_thing: string | null }>('SELECT id, name, goal, daily_cents, total_cents, (SELECT coalesce(sum(d.milli), 0) FROM ad_days d JOIN ads a ON a.id = d.ad_id WHERE a.campaign_id = ad_campaigns.id) AS used, paused, bring_kind, bring_thing FROM ad_campaigns WHERE org_id = $1 ORDER BY created_at DESC, id DESC', [m.orgId]);
      const sets = await db.query<{ id: string; campaign_id: string; name: string }>('SELECT s.id, s.campaign_id, s.name FROM ad_sets s JOIN ad_campaigns c ON c.id = s.campaign_id WHERE c.org_id = $1 ORDER BY s.created_at, s.id', [m.orgId]);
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
        money: { leftCents: Math.floor(bal.leftMilli / MILLI), backCents: bal.backCents }, may: m.role, hold: await holdOf(db, m.orgId), leastDaily: leastDaily(m.band), test: ctx.environment === 'test',
        ads: await Promise.all(rows.map((a) => view(a, m.userId))),
        campaigns: campaigns.map((c) => ({ id: c.id, name: c.name, goal: c.goal, dailyCents: c.daily_cents, totalCents: c.total_cents, usedCents: Math.round(Number(c.used) / MILLI), paused: c.paused, bring: c.bring_kind ? { kind: c.bring_kind, id: c.bring_thing } : null, sets: sets.filter((x) => x.campaign_id === c.id).map((x) => ({ id: x.id, name: x.name })) })),
      });
    });

    /** What this person made that everyone can open, to promote. */
    app.get<{ Querystring: { org?: string } }>('/v1/ads/things', async (req, reply) => {
      const m = await forOrg(req, reply, req.query.org, 'make');
      if (!m) return reply;
      const q = (kind: Exclude<AdThing, 'link' | 'shop' | 'form' | 'talk'>, sql: string) => db.query<{ id: string }>(sql, [m.as]).then((rows) => Promise.all(rows.map(async (r) => ({ kind, id: r.id, ...(await thingOf(db, kind, r.id, ctx.now()))! }))));
      const all = (await Promise.all([
        q('listing', 'SELECT id FROM market_listings WHERE owner_id = $1 AND live IS NOT NULL ORDER BY listed_at DESC LIMIT 100'),
        q('event', 'SELECT id FROM yuh_events WHERE host_id = $1 AND ended_at IS NULL AND cancelled_at IS NULL ORDER BY starts_at DESC LIMIT 50'),
        q('lesson', "SELECT id FROM video_posts WHERE owner_id = $1 AND format = 'lessons' AND status = 'posted' ORDER BY posted_at DESC LIMIT 100"),
        q('course', "SELECT id FROM learn_courses WHERE teacher_id = $1 AND status = 'open' ORDER BY opened_at DESC LIMIT 50"),
        q('experience', 'SELECT id FROM explore_experiences WHERE host_id = $1 AND closed_at IS NULL ORDER BY created_at DESC LIMIT 50'),
        q('app', "SELECT id FROM store_apps WHERE owner_id = $1 AND state = 'listed' ORDER BY updated_at DESC LIMIT 50"),
        q('service', "SELECT id FROM work_services WHERE owner_id = $1 AND state = 'listed' ORDER BY listed_at DESC LIMIT 50"),
        // A post to boost: one of their own posted videos that everyone can watch, never a YuhLesson.
        q('video', "SELECT id FROM video_posts WHERE owner_id = $1 AND status = 'posted' AND visibility = 'everyone' AND format <> 'lessons' AND deleted_at IS NULL AND removed_at IS NULL ORDER BY posted_at DESC LIMIT 50"),
      ])).flat();
      return reply.send({ ok: true, things: all.filter((x) => x.live).map((x) => ({ kind: x.kind, id: x.id, title: x.title })) });
    });

    /** This person's own posted videos that can be an ad's moving picture. */
    app.get<{ Querystring: { org?: string; format?: string } }>('/v1/ads/videos', async (req, reply) => {
      const m = await forOrg(req, reply, req.query.org, 'make');
      if (!m) return reply;
      if (!isAdFormat(req.query.format) || !adFormat(req.query.format).video) return reply.send({ ok: true, videos: [] });
      const format = req.query.format;
      // Their own, then the ones creators said yes to (registers/ads.v1.json creators).
      const rows = await db.query<{ id: string }>("SELECT id FROM (SELECT id, 0 AS n, posted_at FROM video_posts WHERE owner_id = $1 AND format = 'glints' AND status = 'posted' AND visibility = 'everyone' AND seconds >= $2 AND seconds < $3 UNION ALL SELECT v.id, 1, v.posted_at FROM campaign_video_ads y JOIN video_posts v ON v.id = y.video_id WHERE y.org_id = $4 AND y.state = 'yes' AND v.owner_id <> $1) x ORDER BY n DESC, posted_at DESC LIMIT 100", [m.as, R.video.minSeconds, R.cut.longest + 1, m.orgId]);
      const all = await Promise.all(rows.map((r) => videoOf(db, { format, maker_id: m.as, org_id: m.orgId, cut_from: 0, cut_seconds: R.video.maxSeconds }, r.id, ctx.now())));
      return reply.send({ ok: true, videos: all.filter((v) => v?.live).map((v) => ({ id: v!.id, title: v!.title, seconds: Math.round(v!.whole), ...(v!.creator ? { by: v!.creator.username } : {}) })) });
    });

    app.post<{ Body: { org?: unknown; format?: unknown; name?: unknown; lang?: unknown; campaign?: unknown; set?: unknown; practice?: unknown } }>('/v1/ads', async (req, reply) => {
      const m = await forOrg(req, reply, req.body?.org, 'make');
      if (!m) return reply;
      const b = req.body ?? {};
      if (!isAdFormat(b.format)) return fail(reply, 'invalid', 'Choose what kind of ad it is.', { field: 'format' });
      if ((await db.query("SELECT 1 FROM ads WHERE org_id = $1 AND state NOT IN ('gone', 'ended')", [m.orgId])).length >= L.adsPerBusiness) return fail(reply, 'conflict', `A business can have up to ${L.adsPerBusiness} ads. Delete one first.`);
      const now = ctx.now();
      const id = newId('ad', now.getTime());
      const name = cleanText(b.name, L.nameMax).replace(/\s+/g, ' ').slice(0, L.nameMax);
      // Its ad set (and campaign): the one asked for, if it is this business's, else a new one.
      let set = typeof b.set === 'string' ? (await db.query<{ id: string; campaign_id: string; goal: AdGoal }>('SELECT s.id, s.campaign_id, c.goal FROM ad_sets s JOIN ad_campaigns c ON c.id = s.campaign_id WHERE s.id = $1 AND c.org_id = $2', [b.set, m.orgId]))[0] ?? null : null;
      if (!set && typeof b.campaign === 'string') {
        const c = (await db.query<{ id: string; goal: AdGoal }>('SELECT id, goal FROM ad_campaigns WHERE id = $1 AND org_id = $2', [b.campaign, m.orgId]))[0];
        if (c) {
          const sid = newId('adSet', now.getTime());
          await db.query('INSERT INTO ad_sets (id, campaign_id, name, created_at) VALUES ($1, $2, $3, $4)', [sid, c.id, name || 'Ad set', now.toISOString()]);
          set = { id: sid, campaign_id: c.id, goal: c.goal };
        }
      }
      // An ad made on its own gets a campaign and an ad set of its own, with the goal that fits its kind; it pays as before.
      const chosen = !!set;
      if (!set) {
        const goal = goalOf(b.format);
        const cid = newId('adCampaign', now.getTime());
        const sid = newId('adSet', now.getTime());
        await db.query('INSERT INTO ad_campaigns (id, org_id, name, goal, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $5)', [cid, m.orgId, name || `Campaign ${dayOf(now)}`, goal, now.toISOString()]);
        await db.query('INSERT INTO ad_sets (id, campaign_id, name, created_at) VALUES ($1, $2, $3, $4)', [sid, cid, name || 'Ad set', now.toISOString()]);
        set = { id: sid, campaign_id: cid, goal };
      }
      if ((await db.query("SELECT 1 FROM ads WHERE set_id = $1 AND state <> 'gone'", [set.id])).length >= R.campaigns.adsPerSet) return fail(reply, 'conflict', `An ad set can have up to ${R.campaigns.adsPerSet} ads.`);
      const pay = paysFor(b.format, chosen ? set.goal : null)[0]!;
      // A lead form and a message ad open what they are; a shop is the maker's own.
      const opens = adFormat(b.format).form ? 'form' : b.format === 'message' ? 'talk' : b.format === 'shop' ? 'shop' : null;
      await db.query('INSERT INTO ads (id, org_id, maker_id, name, format, lang, bid_cents, daily_cents, starts_on, key, created_at, updated_at, pay_by, campaign_id, set_id, thing_kind, thing_id, button) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::date, $10, $11, $11, $12, $13, $14, $15, $16, $17)',
        [id, m.orgId, m.as, name || `Ad ${dayOf(now)}`, b.format, (languageCodes as readonly unknown[]).includes(b.lang) ? b.lang : 'en', lowestCents(pay), leastDaily(m.band), dayOf(now), newKey(), now.toISOString(), pay, set?.campaign_id ?? null, set?.id ?? null, opens, opens === 'shop' ? m.as : opens ? 'self' : null, adFormat(b.format).button ? (opens === 'form' ? 'signUp' : opens === 'talk' ? 'sendMessage' : 'learnMore') : null]);
      if (adFormat(b.format).form) await db.query('UPDATE ads SET privacy_url = w.privacy_url FROM ad_always w WHERE ads.id = $1 AND w.org_id = $2', [id, m.orgId]);
      if (b.practice === true) await db.query('UPDATE ads SET practice = true WHERE id = $1', [id]);
      return send(reply, id, m.userId);
    });

    app.get<{ Params: { id: string } }>('/v1/ads/:id', async (req, reply) => {
      const x = await forAd(req, reply, 'look');
      return x ? send(reply, x.ad.id, x.userId) : reply;
    });

    // Any change to what people see or who sees it stops the ad until it has passed every check again.
    type Said = { field: string; message: string } | null;
    async function change(x: { userId: string; ad: Ad; band: ReturnType<typeof bandOf> }, b: Record<string, unknown>): Promise<Said> {
      const { ad: a, band } = x;
      const f = adFormat(a.format);
      const bad = (message: string, field: string): Said => ({ field, message });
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
          // A longer video starts as its first 30 seconds; the business chooses another part (registers/ads.v1.json cut).
          let v = typeof b.video === 'string' ? await videoOf(db, { ...a, cut_from: null, cut_seconds: null }, b.video, ctx.now()) : null;
          Object.assign(again, { cut_from: null, cut_seconds: null });
          if (v && !v.live && v.whole >= R.video.maxSeconds + 1) {
            Object.assign(again, { cut_from: 0, cut_seconds: R.video.maxSeconds });
            v = await videoOf(db, { ...a, cut_from: 0, cut_seconds: R.video.maxSeconds }, b.video as string, ctx.now());
          }
          if (!v?.live) return bad(`Choose one of your own posted videos that everyone can watch, ${R.video.minSeconds} seconds to ${R.cut.longest / 60} minutes long.`, 'video');
          again.video_id = v.id;
        }
      }
      if (b.cut !== undefined && f.video && a.video_id && b.video === undefined) {
        const c = b.cut as { from?: unknown; seconds?: unknown } | null;
        const ok = c === null || (R.cut.seconds.includes(c.seconds as number) && Number.isInteger(c.from) && (c.from as number) >= 0);
        const v = ok ? await videoOf(db, { ...a, cut_from: c ? (c.from as number) : null, cut_seconds: c ? (c.seconds as number) : null }, a.video_id, ctx.now()) : null;
        if (!v?.live) return bad(`Choose ${R.cut.seconds.join(', ')} seconds of the video.`, 'cut');
        Object.assign(again, { cut_from: c ? v.from : null, cut_seconds: c ? (c.seconds as number) : null });
      }
      if (f.headline) {
        // More headlines and texts, and the ad in other languages, each as long as the first may be.
        const line = (v: unknown, max: number) => { const t = cleanText(v, max + 1).replace(/\s+/g, ' ').trim(); return [...t].length > max ? null : t; };
        for (const [key, max, most] of [['headlines', f.headline, R.moreWords.headlines - 1], ['texts', f.text!, R.moreWords.texts - 1]] as const) {
          if (b[key] === undefined) continue;
          const v = Array.isArray(b[key]) ? (b[key] as unknown[]).map((x) => line(x, max)) : null;
          if (!v || v.includes(null)) return bad(`Keep each under ${max} characters.`, key);
          const list = [...new Set((v as string[]).filter(Boolean))].filter((x) => x !== (key === 'headlines' ? (again.headline ?? a.headline) : (again.words ?? a.words)));
          if (list.length > most) return bad(`Use up to ${most + 1}, the first included.`, key);
          again[key] = list;
        }
        if (b.versions !== undefined) {
          const v = Array.isArray(b.versions) ? (b.versions as Array<Partial<AdVersion> | null>).map((x) => ({ lang: x?.lang, headline: line(x?.headline, f.headline!), words: line(x?.words, f.text!) })) : null;
          if (!v || v.length > R.versions.max || v.some((x) => !(languageCodes as readonly unknown[]).includes(x.lang)) || new Set(v.map((x) => x.lang)).size < v.length || v.some((x) => x.lang === (again.lang ?? a.lang))) return bad('Choose each language once.', 'versions');
          if (v.some((x) => !x.headline || !x.words)) return bad(`Write a headline of up to ${f.headline} and a text of up to ${f.text} characters in each language.`, 'versions');
          again.versions = JSON.stringify(v);
        } else if (again.lang !== undefined && a.versions.some((x) => x.lang === again.lang)) again.versions = JSON.stringify(a.versions.filter((x) => x.lang !== again.lang));
      }
      if (b.extra !== undefined && takesExtra(a.format)) {
        const today = dayOf(ctx.now());
        const x = b.extra === null ? { extra: null } : readExtra(b.extra, { event: (again.thing_kind ?? a.thing_kind) === 'event', today });
        if ('wrong' in x) return bad({ kind: 'Choose a poll, a question or a countdown.', question: `Write a question of up to ${R.extra.questionMax} characters.`, options: `Write ${R.extra.options.min} to ${R.extra.options.max} different answers of up to ${R.extra.options.textMax} characters.`, day: 'Choose a day that isn’t over.' }[x.wrong], 'extra');
        const [was, to] = [a.extra, x.extra] as [AdExtra | null, AdExtra | null];
        const ends = (e: AdExtra | null) => (e?.kind === 'countdown' && e.label === 'ends' ? e.day : null);
        // "Ends in 3 days" is only ever said once: a day people have read is never moved to a later one.
        if (a.decided_at && ends(was) && ends(to) && ends(to)! > ends(was)!) return bad('People have read this last day, so it can’t be moved to a later one. Make a new ad for a new offer.', 'extra');
        again.extra = to && JSON.stringify(to);
      }
      if (b.offer !== undefined && takesOffer(a.format)) {
        const code = b.offer === null || b.offer === '' ? null : offerCode(b.offer);
        if (b.offer && (!code || codeSpells(code.toLowerCase().replace(/-/g, '')))) return bad(`Use ${R.results.offer.min} to ${R.results.offer.max} letters, digits or dashes.`, 'offer');
        again.offer = code;
        // Another code starts its own count.
        if (code !== a.offer) Object.assign(set, { offer_count: null, offer_on: null });
      }
      if (b.ready !== undefined && takesReady(a.format)) {
        const Q = R.readyAnswers;
        const v = Array.isArray(b.ready) ? (b.ready as Array<{ q?: unknown; a?: unknown } | null>).map((x) => ({ q: cleanText(x?.q, Q.askMax + 1).replace(/\s+/g, ' ').trim(), a: cleanText(x?.a, Q.answerMax + 1).replace(/\s+/g, ' ').trim() })).filter((x) => x.q || x.a) : null;
        if (!v || v.length > Q.most) return bad(`Use up to ${Q.most} questions.`, 'ready');
        if (v.some((x) => !x.q || !x.a || [...x.q].length > Q.askMax || [...x.a].length > Q.answerMax)) return bad(`Write each question in up to ${Q.askMax} characters and its answer in up to ${Q.answerMax}.`, 'ready');
        if (v.some((x) => offPlatform(`${x.q} ${x.a}`))) return bad('Answers can’t share phone numbers, addresses, other apps or payment details. Point people to what you sell on YuhShi.', 'ready');
        again.ready = JSON.stringify(v);
      }
      if (b.busy !== undefined) {
        const x = b.busy as Partial<AdBusy> | null;
        const ok = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v;
        if (a.bring_id && x) return bad('All its formats share one amount. Change it in the ad’s settings.', 'busy');
        if (x) {
          const today = dayOf(ctx.now());
          if (!ok(x.from) || !ok(x.to) || x.to < x.from || x.to < today || x.from > dayOf(new Date(ctx.now().getTime() + L.aheadDays * DAY)) || Date.parse(x.to) - Date.parse(x.from) >= R.busy.mostDays * DAY) return bad(`Choose a first and a last day, up to ${R.busy.mostDays} days.`, 'busy');
          if (!Number.isInteger(x.cents) || x.cents! < leastDaily(band) || x.cents! > L.dailyMaxCents) return bad(`An ad can use from $${(leastDaily(band) / 100).toFixed(2)} a day.`, 'busy');
        }
        set.busy = x ? JSON.stringify({ from: x.from, to: x.to, cents: x.cents }) : null;
      }
      if (b.worth !== undefined) {
        const v = b.worth && typeof b.worth === 'object' && !Array.isArray(b.worth) ? Object.entries(b.worth as Record<string, unknown>) : null;
        if (!v || a.pay_by === 'done' || v.some(([p, n]) => !(placesOf(a.format) as string[]).includes(p) || !R.worth.shares.includes(n as number))) return bad('Choose places where this ad shows, and a quarter, a half or three quarters.', 'worth');
        set.worth = JSON.stringify(Object.fromEntries(v));
      }
      if (b.aiPicture !== undefined) again.ai_picture = b.aiPicture === true;
      if (b.rights !== undefined) {
        const v = Array.isArray(b.rights) ? (b.rights as Array<Partial<AdRight> | null>).map((x) => ({ what: x?.what, who: cleanText(x?.who, R.rights.nameMax + 1).replace(/\s+/g, ' ').trim(), until: x?.until ?? null })) : null;
        if (!v || v.length > R.rights.max || v.some((x) => !R.rights.whats.includes(x.what as string) || !x.who || [...x.who].length > R.rights.nameMax)) return bad(`Say who made it, in up to ${R.rights.nameMax} characters.`, 'rights');
        if (v.some((x) => x.until !== null && (typeof x.until !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(x.until) || Number.isNaN(Date.parse(x.until)) || x.until < rightsDay(ctx.now())))) return bad('Choose a last day that isn’t over.', 'rights');
        Object.assign(set, { rights: JSON.stringify(v), rights_until: firstEnd(v as AdRight[]) });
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
          if (t && t.kind === 'shop') t.id = a.maker_id;
          if (!t || typeof t.kind !== 'string' || typeof t.id !== 'string' || t.kind === 'link' || !f.things.includes(t.kind)) return bad('Choose what the ad opens.', 'thing');
          const thing = await thingOf(db, t.kind as AdThing, t.id, ctx.now());
          if (!thing || thing.owner !== a.maker_id || !thing.live) return bad('Choose something of yours that everyone can open.', 'thing');
          Object.assign(again, { link: null, thing_kind: t.kind, thing_id: t.id, ...(f.own ? { headline: thing.title } : {}) });
        }
      }
      const list = (v: unknown, ok: (s: string) => boolean, max: number): string[] | null => (Array.isArray(v) && v.length <= max && v.every((s) => typeof s === 'string' && ok(s)) ? [...new Set(v as string[])] : null);
      for (const [key, col, ok, words] of [
        ['countries', 'countries', isCountryCode, 'Choose countries from the list.'],
        ['countriesOut', 'countries_out', isCountryCode, 'Choose countries from the list.'],
        ['languages', 'languages', (s: string) => (languageCodes as readonly string[]).includes(s), 'Choose languages from the list.'],
        ['topics', 'topics', (s: string) => topicsOf(a.format).includes(s), 'Choose topics from the list.'],
      ] as const) {
        if (b[key] === undefined) continue;
        const v = list(b[key], ok, L.countriesMax);
        if (!v) return bad(words, key);
        again[col] = v;
      }
      const [inside, outside] = [(again.countries ?? a.countries) as string[], (again.countries_out ?? a.countries_out) as string[]];
      if ((b.countries !== undefined || b.countriesOut !== undefined) && inside.length && inside.every((c) => outside.includes(c))) return bad('Every country you chose is also left out. Keep at least one.', 'countriesOut');
      if (b.towns !== undefined) {
        const T = R.where.towns;
        const v = Array.isArray(b.towns) ? [...new Map(b.towns.map((t) => cleanText(t, T.nameMax + 1).replace(/\s+/g, ' ').trim()).filter(Boolean).map((t) => [t.toLowerCase(), t])).values()] : null;
        if (!v || v.length > T.max || v.some((t) => [...t].length > T.nameMax || [...t].length < 2)) return bad(`Use up to ${T.max} names of towns or regions, each up to ${T.nameMax} characters.`, 'towns');
        again.towns = v;
      }
      if (b.devices !== undefined) {
        if (!Array.isArray(b.devices) || !b.devices.every(isAdDevice)) return bad('Choose phones, tablets or computers.', 'devices');
        // All three is the same as none chosen.
        const v = R.where.devices.filter((d) => (b.devices as string[]).includes(d));
        set.devices = v.length === R.where.devices.length ? [] : v;
      }
      if (b.searchWords !== undefined && f.searchWords) {
        const v = Array.isArray(b.searchWords) ? [...new Set(b.searchWords.map((s) => cleanText(s, L.searchWordMax).replace(/\s+/g, ' ')).filter(Boolean))] : null;
        if (!v || v.length > f.searchWords || v.some((s) => s.length > L.searchWordMax || s.length < 2)) return bad(`Use up to ${f.searchWords} words or short phrases.`, 'searchWords');
        const hidden = v.map(privateSearch).find(Boolean);
        if (hidden) return bad(`Ads never show for private searches, such as “${hidden}”. Choose other words.`, 'searchWords');
        again.search_words = v;
      }
      const payBy = (b.payBy === undefined ? a.pay_by : b.payBy) as AdPay;
      if (!paysFor(a.format).includes(payBy)) return bad('Choose what you pay for.', 'payBy');
      // Where, when and how often (an ad set's choices), and what it should never be beside.
      if (b.places !== undefined) {
        const fit = placesOf(a.format) as string[];
        if (!Array.isArray(b.places) || !b.places.every((p) => typeof p === 'string' && fit.includes(p))) return bad('Choose places where this kind of ad fits.', 'places');
        again.places = [...new Set(b.places as string[])];
      }
      if (b.days !== undefined) {
        if (!Array.isArray(b.days) || !b.days.every((d) => Number.isInteger(d) && (d as number) >= 0 && (d as number) <= 6)) return bad('Choose days of the week.', 'days');
        set.days = [...new Set(b.days as number[])].sort();
      }
      if (b.hours !== undefined) {
        const h = b.hours;
        if (!Array.isArray(h) || !(h.length === 0 || (h.length === 2 && h.every((x) => Number.isInteger(x) && (x as number) >= 0 && (x as number) <= 24) && h[0] !== h[1]))) return bad('Choose a first and a last hour.', 'hours');
        set.hours = h;
      }
      if (b.cap !== undefined) {
        if (!Number.isInteger(b.cap) || (b.cap as number) < R.cap.min || (b.cap as number) > L.perPersonADay) return bad(`Choose ${R.cap.min} to ${L.perPersonADay} times a day.`, 'cap');
        set.cap = b.cap;
      }
      if (b.avoid !== undefined) {
        if (!Array.isArray(b.avoid) || b.avoid.length > 30 || !b.avoid.every((t) => typeof t === 'string' && t.length <= 40)) return bad('Choose YuhTopics and places to keep away from.', 'avoid');
        set.avoid = [...new Set((b.avoid as string[]).map((t) => (adPlaces as readonly string[]).includes(t) || topicsOf(a.format).includes(t) ? t : topicName(t.replace(/#/g, ''))).filter(Boolean))];
      }
      if (b.button !== undefined) {
        if (b.button !== null && !(R.buttons as string[]).includes(b.button as string)) return bad('Choose what the button says.', 'button');
        again.button = b.button;
      }
      if (f.form) {
        if (b.fields !== undefined) {
          if (!Array.isArray(b.fields) || !b.fields.every((x) => (R.leads.fields as string[]).includes(x as string))) return bad('Choose what the form asks.', 'fields');
          again.fields = (R.leads.fields as string[]).filter((x) => (b.fields as string[]).includes(x));
        }
        if (b.questions !== undefined) {
          const O = R.leads.options;
          const line = (v: unknown, max: number) => cleanText(v, max + 1).replace(/\s+/g, ' ').trim();
          const all = Array.isArray(b.questions) ? b.questions.map((x) => ({ q: line(typeof x === 'string' ? x : (x as { q?: unknown })?.q, R.leads.questionMax), options: [...new Set((Array.isArray((x as { options?: unknown })?.options) ? (x as { options: unknown[] }).options : []).map((o) => line(o, O.textMax)).filter(Boolean))] })).filter((x) => x.q) : null;
          const q = all?.map((x) => x.q) ?? null;
          if (all?.some((x) => x.options.length === 1 || x.options.length > O.max || x.options.some((o) => [...o].length > O.textMax))) return bad(`Give 2 to ${O.max} different answers to choose from, each up to ${O.textMax} characters, or none.`, 'questions');
          if (!q || q.length > R.leads.ownQuestions || q.some((x) => [...x].length > R.leads.questionMax)) return bad(`Ask up to ${R.leads.ownQuestions} questions of your own, each under ${R.leads.questionMax} characters.`, 'questions');
          // A form never asks for what YuhShi never lets anyone collect.
          if (q.some((x) => /password|passcode|\bpin\b|card number|bank account|id number|passport|social security/i.test(x))) return bad('A form can’t ask for passwords, card or bank numbers, or ID numbers.', 'questions');
          again.questions = JSON.stringify(all!.map((x, i) => ({ id: `q${i + 1}`, q: x.q, ...(x.options.length ? { options: x.options } : {}) })));
        }
        for (const [key, col, max] of [['formIntro', 'form_intro', R.leads.introMax], ['formThanks', 'form_thanks', R.leads.thanksMax]] as const) {
          if (b[key] === undefined) continue;
          const t = cleanText(b[key], max + 1).replace(/\s+/g, ' ').trim();
          if ([...t].length > max) return bad(`Keep it under ${max} characters.`, key);
          again[col] = t;
        }
        if (b.privacyUrl !== undefined) {
          const url = typeof b.privacyUrl === 'string' ? allowedUrl(b.privacyUrl.trim()) : null;
          if (!url || !url.startsWith('https:')) return bad('Add the full address of your own privacy page, starting with https.', 'privacy');
          again.privacy_url = url;
        }
      }
      const whole = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
      const way = (b.bidWay === undefined ? a.bid_way : b.bidWay) as AdWay;
      if (!isAdWay(way) || (payBy === 'done' && way !== 'cap')) return bad('Choose how you pay.', 'bidWay');
      // Now: what waited is applied with this change. Later null: it is taken back.
      const at = b.now === true ? (a.later ?? {}) : {};
      const same = way === a.bid_way && payBy === a.pay_by;
      const bid = b.bidCents === undefined || way !== 'cap' ? (payBy === a.pay_by ? ((same ? at.bidCents : undefined) ?? a.bid_cents) : lowestCents(payBy)) : b.bidCents;
      if (!whole(bid) || bid < lowestCents(payBy) || bid > highestCents(payBy)) return bad(`The price can be $${(lowestCents(payBy) / 100).toFixed(2)} to $${(highestCents(payBy) / 100).toFixed(2)}.`, 'bidCents');
      const daily = b.dailyCents === undefined ? (at.dailyCents ?? a.daily_cents) : b.dailyCents;
      if (a.bring_id && b.dailyCents !== undefined && daily !== a.daily_cents) return bad('All its formats share one amount. Change it in the ad’s settings.', 'dailyCents');
      if (!whole(daily) || (daily < leastDaily(x.band) && daily !== a.daily_cents) || daily > L.dailyMaxCents) return bad(`An ad can use from $${(leastDaily(x.band) / 100).toFixed(2)} a day.`, 'dailyCents');
      const target = way !== 'target' ? null : b.targetCents === undefined ? ((same ? at.targetCents : undefined) ?? a.target_cents) : b.targetCents;
      if (way === 'target' && (!whole(target) || target < lowestCents(payBy) || target > R.ways.targetMaxCents)) return bad(`A target can be $${(lowestCents(payBy) / 100).toFixed(2)} to $${(R.ways.targetMaxCents / 100).toFixed(2)}.`, 'targetCents');
      for (const [key, col] of [['costCents', 'cost_cents'], ['worthCents', 'worth_cents']] as const) {
        const v = b[key];
        if (v === undefined) continue;
        // The owner's own figures; nobody else in the business reads or writes them.
        if ((await roleIn(db, a.org_id!, x.userId)) !== 'owner') return bad('Only the owner of the business can write this.', key);
        if (v !== null && (!whole(v) || v < 0 || v > R.left.maxCents)) return bad(`Write an amount up to $${(R.left.maxCents / 100).toFixed(0)}.`, key);
        set[col] = v;
      }
      // A higher amount for a running ad waits until the day changes, unless the business says now; a lower one never waits.
      const wait: Later = b.later === null || b.now === true ? {} : { ...(a.later ?? {}) };
      if (!same) { delete wait.bidCents; delete wait.targetCents; }
      const gather = a.state === 'running' && !a.bring_id && b.now !== true;
      const settle = (key: keyof Later, was: number | null, to: number | null): number | null => {
        if (b[key] === undefined) return to;
        delete wait[key];
        if (!gather || to === null || was === null || to <= was || (key !== 'dailyCents' && !same)) return to;
        wait[key] = to;
        return was;
      };
      const dailyNow = settle('dailyCents', a.daily_cents, daily)!;
      const targetNow = settle('targetCents', a.target_cents, target as number | null);
      const bidNow = way === 'most' ? mostCents(payBy, dailyNow) : way === 'cap' ? settle('bidCents', a.bid_cents, bid)! : (bid as number);
      Object.assign(set, { pay_by: payBy, bid_way: way, bid_cents: bidNow, daily_cents: dailyNow, target_cents: targetNow, later: Object.keys(wait).length ? JSON.stringify(wait) : null, later_on: Object.keys(wait).length ? dayOf(ctx.now()) : null });
      // A target is kept from the moment it is set.
      if (way === 'target' && (!same || targetNow !== a.target_cents)) {
        const t = await totalsOf(db, { ...a, pay_by: payBy });
        Object.assign(set, { base_milli: t.milli, base_units: t.units, base_results: t.results });
      }
      const moved = (['days', 'hours', 'devices'] as const).some((k) => set[k] !== undefined && JSON.stringify(set[k]) !== JSON.stringify(a[k]));
      if (a.state === 'running' && (moved || !same || (typeof set.busy === 'string' && bigChange(a.daily_cents, (JSON.parse(set.busy) as AdBusy).cents)) || bigChange(a.daily_cents, dailyNow) || (way === 'cap' && bigChange(a.bid_cents, bidNow)) || (targetNow !== null && a.target_cents !== null && bigChange(a.target_cents, targetNow)))) Object.assign(set, { learn_at: ctx.now().toISOString(), learn_views: Number((await db.query<{ n: string | number }>('SELECT coalesce(sum(views), 0) AS n FROM ad_days WHERE ad_id = $1', [a.id]))[0]!.n) });
      const today = dayOf(ctx.now());
      const day = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
      const start = b.startsOn === undefined ? dayOf(a.starts_on) : b.startsOn;
      const end = b.endsOn === undefined ? (a.ends_on ? dayOf(a.ends_on) : null) : b.endsOn;
      const most = dayOf(new Date(ctx.now().getTime() + L.aheadDays * DAY));
      if (!day(start) || start > most || (b.startsOn !== undefined && start !== dayOf(a.starts_on) && start < today)) return bad(`Choose a first day in the next ${L.aheadDays} days.`, 'startsOn');
      if (end !== null && (!day(end) || end < start || (b.endsOn !== undefined && end < today))) return bad('The last day comes after the first.', 'endsOn');
      Object.assign(set, { starts_on: start, ends_on: end });
      // An ad that says Ends stops with that day.
      const last = again.extra === undefined ? a.extra : again.extra === null ? null : (JSON.parse(again.extra as string) as AdExtra);
      if (last?.kind === 'countdown' && last.label === 'ends' && last.day && (end === null || (end as string) > last.day)) set.ends_on = last.day;
      const row = a as unknown as Record<string, unknown>;
      // The database keeps a json's keys in its own order: the same thing saved again is no change.
      const same_ = (v: unknown): unknown => (Array.isArray(v) ? v.map(same_) : v && typeof v === 'object' && !(v instanceof Date) ? Object.fromEntries(Object.entries(v).sort(([x], [y]) => (x < y ? -1 : 1)).map(([k, y]) => [k, same_(y)])) : v);
      const changed = Object.entries(again).some(([k, v]) => JSON.stringify(same_((['questions', 'versions', 'extra', 'ready'].includes(k) && typeof v === 'string' ? JSON.parse(v) : v) ?? null)) !== JSON.stringify(same_(row[k] ?? null)));
      // An ended ad with new days, or one whose words changed, goes through the checks again.
      const state = changed || (a.state === 'ended' && (end === null || end >= today)) ? 'draft' : a.state;
      const cols = Object.entries({ ...set, ...(changed ? again : {}), state, ...(state === 'draft' && a.state !== 'draft' ? { reason: null, note: null } : {}), /** Changed after it was finished or practised: from the start. */ ...(changed || b.dailyCents !== undefined || b.bidCents !== undefined ? { practice_at: null, ready_at: null } : {}) });
      const asks = again.extra !== undefined && JSON.stringify(same_(typeof again.extra === 'string' ? JSON.parse(again.extra) : null)) !== JSON.stringify(same_(a.extra ?? null));
      await db.transaction(async (tx) => {
        await tx.query(`UPDATE ads SET ${cols.map(([k], i) => `${k} = $${i + 2}`).join(', ')}, updated_at = $${cols.length + 2} WHERE id = $1`, [a.id, ...cols.map(([, v]) => v), ctx.now().toISOString()]);
        // Another question starts from nothing, and everyone may answer it.
        if (asks) for (const t of ['ad_answers', 'ad_answered']) await tx.query(`DELETE FROM ${t} WHERE ad_id = $1`, [a.id]);
      });
      await logChange(db, a.id, whatChanged(a, (await adById(db, a.id))!), ctx.now());
      return null;
    }
    /** A running ad whose audience changed goes through the checks again by itself. */
    async function resend(before: Ad): Promise<void> {
      const now = await adById(db, before.id);
      if (now?.state !== 'draft' || before.state === 'draft') return;
      await db.query("UPDATE ads SET state = 'checking', sent_at = $2, updated_at = $2 WHERE id = $1", [before.id, ctx.now().toISOString()]);
      await settleAd(ctx, (await adById(db, before.id))!);
    }

    // ---- Where and when, saved to use again (registers/ads.v1.json choices) ----

    type Choice = { id: string; org_id: string; name: string; what: WhereChoice };
    const choiceName = (v: unknown) => cleanText(v, R.choices.nameMax + 1).replace(/\s+/g, ' ').trim();
    const badName = (n: string) => !n || [...n].length > R.choices.nameMax;
    const sayName = `Give it a name of up to ${R.choices.nameMax} characters. Only your business sees it.`;
    /** The ads that use saved choices as they stand; one changed by hand keeps its own. */
    const users = async (c: Choice) => (await db.query<Ad>(`SELECT ${AD} FROM ads a WHERE a.choice_id = $1 AND a.state <> 'gone' ORDER BY a.created_at, a.id`, [c.id])).filter((a) => sameWhere(whereFor(a.format, c.what), whereOf(a)));
    async function forChoice(req: FastifyRequest, reply: FastifyReply) {
      const c = (await db.query<Choice>('SELECT id, org_id, name, what FROM ad_choices WHERE id = $1', [(req.params as { id: string }).id]))[0];
      const m = await forOrg(req, reply, c?.org_id ?? 'none');
      return m && c ? { ...m, choice: c } : null;
    }
    app.get<{ Querystring: { org?: string } }>('/v1/ads/choices', async (req, reply) => {
      const m = await forOrg(req, reply, req.query.org, 'look');
      if (!m) return reply;
      const rows = await db.query<Choice>('SELECT id, org_id, name, what FROM ad_choices WHERE org_id = $1 ORDER BY lower(name), id', [m.orgId]);
      return reply.send({ ok: true, choices: await Promise.all(rows.map(async (c) => ({ id: c.id, name: c.name, what: wherePart(c.what), ads: (await users(c)).length }))) });
    });
    app.post<{ Body: { from?: unknown; name?: unknown } }>('/v1/ads/choices', async (req, reply) => {
      const a = typeof req.body?.from === 'string' ? await adById(db, req.body.from) : null;
      const m = await forOrg(req, reply, a?.org_id ?? 'none');
      if (!m || !a) return reply;
      const name = choiceName(req.body?.name);
      if (badName(name)) return fail(reply, 'invalid', sayName, { field: 'name' });
      if ((await db.query('SELECT 1 FROM ad_choices WHERE org_id = $1', [m.orgId])).length >= R.choices.perBusiness) return fail(reply, 'conflict', `A business can keep up to ${R.choices.perBusiness} saved choices. Delete one first.`);
      const now = ctx.now();
      const id = newId('adChoice', now.getTime());
      await db.query('INSERT INTO ad_choices (id, org_id, name, what, created_at, updated_at) VALUES ($1, $2, $3, $4::jsonb, $5, $5)', [id, m.orgId, name, JSON.stringify(whereOf(a)), now.toISOString()]);
      await db.query('UPDATE ads SET choice_id = $2 WHERE id = $1', [a.id, id]);
      return send(reply, a.id, m.userId);
    });
    /** Another name, or the choices of an ad put in their place. What a change touches is said first; only with `sure` it is made. */
    app.put<{ Params: { id: string }; Body: { name?: unknown; from?: unknown; sure?: unknown } }>('/v1/ads/choices/:id', async (req, reply) => {
      const x = await forChoice(req, reply);
      if (!x) return reply;
      const b = req.body ?? {};
      if (b.name !== undefined) {
        const name = choiceName(b.name);
        if (badName(name)) return fail(reply, 'invalid', sayName, { field: 'name' });
        await db.query('UPDATE ad_choices SET name = $2, updated_at = $3 WHERE id = $1', [x.choice.id, name, ctx.now().toISOString()]);
      }
      if (b.from === undefined) return reply.send({ ok: true });
      const a = typeof b.from === 'string' ? await adById(db, b.from) : null;
      if (!a || a.org_id !== x.orgId) return none(reply) ?? reply;
      const touched = (await users(x.choice)).filter((o) => o.id !== a.id);
      const running = touched.filter((o) => o.state === 'running' || o.state === 'team' || o.state === 'checking');
      if (b.sure !== true) return reply.send({ ok: true, touches: running.map((o) => ({ id: o.id, name: o.name })) });
      const what = whereOf(a);
      await db.query('UPDATE ad_choices SET what = $2::jsonb, updated_at = $3 WHERE id = $1', [x.choice.id, JSON.stringify(what), ctx.now().toISOString()]);
      await db.query('UPDATE ads SET choice_id = $2 WHERE id = $1', [a.id, x.choice.id]);
      for (const o of touched) {
        const said = await change({ userId: x.userId, ad: o, band: x.band }, { ...whereFor(o.format, what) });
        if (said) return fail(reply, 'invalid', said.message, { field: said.field });
        await resend(o);
      }
      return send(reply, a.id, x.userId);
    });
    // The ads that used them keep what they have.
    app.delete<{ Params: { id: string } }>('/v1/ads/choices/:id', async (req, reply) => {
      const x = await forChoice(req, reply);
      if (!x) return reply;
      await db.query('DELETE FROM ad_choices WHERE id = $1', [x.choice.id]);
      return reply.send({ ok: true });
    });
    app.post<{ Params: { id: string }; Body: { choice?: unknown } }>('/v1/ads/:id/choice', async (req, reply) => {
      const x = await forAd(req, reply, 'make');
      if (!x) return reply;
      const c = typeof req.body?.choice === 'string' ? (await db.query<Choice>('SELECT id, org_id, name, what FROM ad_choices WHERE id = $1 AND org_id = $2', [req.body.choice, x.ad.org_id]))[0] : undefined;
      if (!c) return none(reply) ?? reply;
      const said = await change(x, { ...whereFor(x.ad.format, c.what) });
      if (said) return fail(reply, 'invalid', said.message, { field: said.field });
      await db.query('UPDATE ads SET choice_id = $2 WHERE id = $1', [x.ad.id, c.id]);
      return send(reply, x.ad.id, x.userId);
    });

    app.put<{ Params: { id: string }; Body: Record<string, unknown> }>('/v1/ads/:id', async (req, reply) => {
      const x = await forAd(req, reply, 'make');
      if (!x) return reply;
      const said = await change(x, req.body ?? {});
      if (!said && (Number(req.body?.dailyCents) > x.ad.daily_cents || Number((req.body?.busy as { cents?: unknown } | null)?.cents) > x.ad.daily_cents)) await more(x);
      return said ? fail(reply, 'invalid', said.message, { field: said.field }) : send(reply, x.ad.id, x.userId);
    });

    /** A picture of one shape (one photo is every shape), or of a card: checked, scanned, and the old one of the same goes. */
    async function putPicture(req: FastifyRequest, reply: FastifyReply, x: { as: string; ad: Ad }, card: Card | null, shape: string, n = 0) {
      const data = (req.body as { data?: unknown } | undefined)?.data;
      if (typeof data !== 'string') return fail(reply, 'invalid', 'Choose a picture.', { field: 'data' });
      const [w, h] = shape.split(':').map(Number) as [number, number];
      const seen = inspect(Uint8Array.from(Buffer.from(data, 'base64')));
      if (seen.ok && Math.abs(seen.width / seen.height / (w / h) - 1) > R.picture.ratioRoom) return fail(reply, 'invalid', `This picture is the wrong shape. Crop it to ${shape}.`, { field: 'data' });
      if (seen.ok && seen.width < R.picture.minWidth) return fail(reply, 'invalid', `This picture is too small. Choose one at least ${R.picture.minWidth} pixels wide.`, { field: 'data' });
      const live = card?.id ?? x.ad.id;
      const old = await db.query<{ id: string; user_id: string; file_key: string | null; sizes: string | null }>("SELECT p.id, p.user_id, p.file_key, p.sizes FROM profile_photos p LEFT JOIN ad_pictures q ON q.photo_id = p.id WHERE p.live_id = $1 AND p.kind = 'ad' AND p.status <> 'escalated' AND (q.shape IS NULL OR q.shape = $2) AND coalesce(q.n, 0) = $3", [live, shape, n]);
      const sent = await uploadPicture(ctx, scanner, reply, x.as, 'ad', data, null, null, live);
      if (reply.statusCode < 300) {
        const made = (await db.query<{ id: string }>("SELECT id FROM profile_photos WHERE live_id = $1 AND kind = 'ad' ORDER BY created_at DESC, id DESC LIMIT 1", [live]))[0];
        if (made) await db.query('INSERT INTO ad_pictures (photo_id, ad_id, card_id, shape, n) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (photo_id) DO NOTHING', [made.id, x.ad.id, card?.id ?? null, shape, n]);
        for (const p of old) if (p.id !== made?.id) await removePhoto(ctx, p);
        await db.query("UPDATE ads SET state = 'draft', updated_at = $2 WHERE id = $1", [x.ad.id, ctx.now().toISOString()]);
        await logChange(db, x.ad.id, ['picture'], ctx.now());
      }
      return sent;
    }
    async function getPicture(req: FastifyRequest, reply: FastifyReply, adId: string, o: { shape?: string | null; card?: string | null; n?: number }) {
      const userId = await requireUser(db, ctx.now(), req, reply);
      if (!userId) return reply;
      const ad = await adById(db, adId);
      const p = ad ? await adPicture(db, ad.id, o) : null;
      const role = ad?.org_id ? await adRoleOf(db, ad.org_id, userId) : null;
      const theirs = role !== null;
      if (!ad || !p || p.status === 'escalated' || (!theirs && (ad.state !== 'running' || p.status !== 'shown'))) return none(reply) ?? reply;
      return (await sendPicture(ctx, reply, p, Number((req.query as { w?: string }).w))) ?? none(reply) ?? reply;
    }
    app.post<{ Params: { id: string }; Body: { data?: unknown; shape?: unknown; n?: unknown } }>('/v1/ads/:id/picture', { bodyLimit: 640 * 1024 }, async (req, reply) => {
      const x = await forAd(req, reply, 'make');
      if (!x) return reply;
      const f = adFormat(x.ad.format);
      if (!f.headline || f.video === 'needed' || f.cards || f.photos) return fail(reply, 'invalid', 'This ad uses the picture of what it promotes.', { field: 'data' });
      const shape = typeof req.body?.shape === 'string' && shapesOf(x.ad.format).includes(req.body.shape) ? req.body.shape : f.shape;
      const n = req.body?.n ?? 0;
      if (!Number.isInteger(n) || (n as number) < 0 || (n as number) >= R.photos.most || (n !== 0 && !takesPhotos(x.ad.format))) return fail(reply, 'conflict', `An ad has up to ${R.photos.most} photos.`, { field: 'data' });
      if (n !== 0 && !(await adPicture(db, x.ad.id))) return fail(reply, 'conflict', 'Choose the first photo first.', { field: 'data' });
      return putPicture(req, reply, x, null, shape, n as number);
    });
    /** One of the photos after the first goes, with what was counted for it; the others go on, without another check. */
    app.delete<{ Params: { id: string; n: string } }>('/v1/ads/:id/photos/:n', async (req, reply) => {
      const x = await forAd(req, reply, 'make');
      if (!x) return reply;
      const n = Number(req.params.n);
      if (!Number.isInteger(n) || n < 1) return none(reply) ?? reply;
      for (const p of await db.query<{ id: string; user_id: string; file_key: string | null; sizes: string | null }>("SELECT p.id, p.user_id, p.file_key, p.sizes FROM profile_photos p JOIN ad_pictures q ON q.photo_id = p.id WHERE q.ad_id = $1 AND q.card_id IS NULL AND q.n = $2 AND p.status <> 'escalated'", [x.ad.id, n])) await removePhoto(ctx, p);
      await db.query('DELETE FROM ad_photo_days WHERE ad_id = $1 AND photo = $2', [x.ad.id, n]);
      return send(reply, x.ad.id, x.userId);
    });
    app.get<{ Params: { id: string }; Querystring: { w?: string; shape?: string; n?: string } }>('/v1/ads/:id/picture', async (req, reply) => getPicture(req, reply, req.params.id, { shape: req.query.shape ?? null, n: Number(req.query.n) || 0 }));

    app.post<{ Params: { id: string } }>('/v1/ads/:id/send', async (req, reply) => {
      const x = await forAd(req, reply, 'make');
      if (!x) return reply;
      const { ad: a } = x;
      if (a.state === 'running' || a.state === 'team' || a.state === 'checking') return send(reply, a.id, x.userId);
      const pic = await adPicture(db, a.id);
      const cards = await cardsOf(db, a.id);
      const cardPics = await Promise.all(cards.map((c) => adPicture(db, a.id, { card: c.id })));
      const left = missing(a, !!pic && pic.status !== 'refused', cards.map((c, i) => ({ ...c, pictured: !!cardPics[i] && cardPics[i]!.status !== 'refused' })));
      if (left.length) return fail(reply, 'conflict', 'Something is still missing in this ad.', { field: left[0]! });
      // Someone who makes ads finishes it; the owner or a manager sends it, and is told once.
      if (x.role === 'make' && !a.practice) {
        const now = ctx.now();
        if ((await db.query('UPDATE ads SET ready_at = $2 WHERE id = $1 AND ready_at IS NULL RETURNING id', [a.id, now.toISOString()])).length) for (const userId of await managersOf(db, a.org_id!)) await notify(db, { userId, kind: 'ad-ready', subject: `ad:${a.id}:${now.getTime()}`, now });
        return send(reply, a.id, x.userId);
      }
      if (a.format === 'mission' && !a.practice && (await moneyOf(db, a.org_id!, ctx.now())).leftMilli < missionFrom * MILLI && !(await db.query('SELECT 1 FROM ad_done WHERE ad_id = $1 LIMIT 1', [a.id])).length) return fail(reply, 'conflict', `A sponsored mission starts from $${missionFrom / 100}. Add money in Billing first; what isn’t used can go back.`, { field: 'money' });
      const now = ctx.now().toISOString();
      await db.query("UPDATE ads SET state = 'checking', reason = NULL, note = NULL, sent_at = $2, updated_at = $2, ready_at = NULL WHERE id = $1", [a.id, now]);
      await settleAd(ctx, (await adById(db, a.id))!);
      if (!a.practice) await more(x);
      return send(reply, a.id, x.userId);
    });
    /** A practice ad that becomes a real one: it starts as a draft and is sent like any other. */
    app.post<{ Params: { id: string } }>('/v1/ads/:id/real', async (req, reply) => {
      const x = await forAd(req, reply, 'make');
      if (!x) return reply;
      await db.query("UPDATE ads SET practice = false, practice_at = NULL, state = 'draft', checks = '[]', updated_at = $2 WHERE id = $1 AND practice AND state IN ('draft', 'fix')", [x.ad.id, ctx.now().toISOString()]);
      return send(reply, x.ad.id, x.userId);
    });
    app.post<{ Params: { id: string }; Body: { on?: unknown } }>('/v1/ads/:id/pause', async (req, reply) => {
      const x = await forAd(req, reply);
      if (!x) return reply;
      await db.query('UPDATE ads SET paused = $2 WHERE id = $1', [x.ad.id, req.body?.on === true]);
      if (x.ad.paused !== (req.body?.on === true)) await logChange(db, x.ad.id, ['pause'], ctx.now());
      if (req.body?.on !== true) await more(x);
      return send(reply, x.ad.id, x.userId);
    });
    app.delete<{ Params: { id: string } }>('/v1/ads/:id', async (req, reply) => {
      const x = await forAd(req, reply, 'make');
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

    // ---- Campaigns and ad sets (registers/ads.v1.json campaigns) ----

    /** What a whole campaign may use: from one least day to the most that can be added at once. */
    const totalOk = (v: unknown, band: Mine['band']): v is number => Number.isInteger(v) && (v as number) >= leastDaily(band) && (v as number) <= R.money.addMax;
    const sayTotal = (band: Mine['band']) => `A whole campaign can use $${(leastDaily(band) / 100).toFixed(2)} to $${(R.money.addMax / 100).toFixed(0)}.`;
    app.post<{ Body: { org?: unknown; name?: unknown; goal?: unknown; dailyCents?: unknown; totalCents?: unknown } }>('/v1/ads/campaigns', async (req, reply) => {
      const m = await forOrg(req, reply, req.body?.org);
      if (!m) return reply;
      const b = req.body ?? {};
      if (!isAdGoal(b.goal)) return fail(reply, 'invalid', 'Choose what the campaign is for.', { field: 'goal' });
      if ((await db.query('SELECT 1 FROM ad_campaigns WHERE org_id = $1', [m.orgId])).length >= R.campaigns.perBusiness) return fail(reply, 'conflict', `A business can have up to ${R.campaigns.perBusiness} campaigns. Delete one first.`);
      const daily = b.dailyCents === undefined || b.dailyCents === null ? null : b.dailyCents;
      if (daily !== null && (!Number.isInteger(daily) || (daily as number) < leastDaily(m.band) || (daily as number) > L.dailyMaxCents)) return fail(reply, 'invalid', `A campaign can use from $${(leastDaily(m.band) / 100).toFixed(2)} a day.`, { field: 'dailyCents' });
      const total = b.totalCents ?? null;
      if (total !== null && !totalOk(total, m.band)) return fail(reply, 'invalid', sayTotal(m.band), { field: 'totalCents' });
      const now = ctx.now();
      const id = newId('adCampaign', now.getTime());
      const name = cleanText(b.name, L.nameMax).replace(/\s+/g, ' ').slice(0, L.nameMax) || `Campaign ${dayOf(now)}`;
      await db.query('INSERT INTO ad_campaigns (id, org_id, name, goal, daily_cents, total_cents, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $7)', [id, m.orgId, name, b.goal, daily, total, now.toISOString()]);
      const set = newId('adSet', now.getTime());
      await db.query('INSERT INTO ad_sets (id, campaign_id, name, created_at) VALUES ($1, $2, $3, $4)', [set, id, name, now.toISOString()]);
      if (daily) await more(m);
      return reply.status(201).send({ ok: true, id, set });
    });
    async function campaignFor(req: FastifyRequest, reply: FastifyReply, id: string) {
      const c = (await db.query<{ id: string; org_id: string }>('SELECT id, org_id FROM ad_campaigns WHERE id = $1', [id]))[0];
      const m = await forOrg(req, reply, c?.org_id ?? 'none');
      return m && c ? { ...m, campaignId: c.id } : null;
    }
    app.put<{ Params: { id: string }; Body: { name?: unknown; dailyCents?: unknown; totalCents?: unknown; paused?: unknown } }>('/v1/ads/campaigns/:id', async (req, reply) => {
      const x = await campaignFor(req, reply, req.params.id);
      if (!x) return reply;
      const b = req.body ?? {};
      if (b.totalCents !== undefined && b.totalCents !== null && !totalOk(b.totalCents, x.band)) return fail(reply, 'invalid', sayTotal(x.band), { field: 'totalCents' });
      if (b.name !== undefined) {
        const name = cleanText(b.name, L.nameMax).replace(/\s+/g, ' ');
        if (!name) return fail(reply, 'invalid', `Give the campaign a name of up to ${L.nameMax} characters.`, { field: 'name' });
        await db.query('UPDATE ad_campaigns SET name = $2 WHERE id = $1', [x.campaignId, name]);
      }
      if (b.dailyCents !== undefined) {
        const d = b.dailyCents;
        if (d !== null && (!Number.isInteger(d) || (d as number) < leastDaily(x.band) || (d as number) > L.dailyMaxCents)) return fail(reply, 'invalid', `A campaign can use from $${(leastDaily(x.band) / 100).toFixed(2)} a day.`, { field: 'dailyCents' });
        // One ad over several formats always has its shared amount, and every format follows it.
        const was = (await db.query<{ bring_kind: string | null; daily_cents: number | null }>('SELECT bring_kind, daily_cents FROM ad_campaigns WHERE id = $1', [x.campaignId]))[0];
        const one = was?.bring_kind;
        if (d === null || (d as number) > (was?.daily_cents ?? 0)) await more(x);
        if (one && d === null) return fail(reply, 'invalid', 'Choose what all its formats share a day.', { field: 'dailyCents' });
        await db.query('UPDATE ad_campaigns SET daily_cents = $2 WHERE id = $1', [x.campaignId, d]);
        for (const a of await db.query<{ id: string }>("SELECT id FROM ads WHERE campaign_id = $1 AND state <> 'gone'", [x.campaignId])) await logChange(db, a.id, ['amount'], ctx.now());
        if (one) await db.query("UPDATE ads SET daily_cents = $2 WHERE bring_id = $1 AND state <> 'gone'", [x.campaignId, d]);
      }
      if (b.totalCents !== undefined) await db.query('UPDATE ad_campaigns SET total_cents = $2 WHERE id = $1', [x.campaignId, b.totalCents]);
      if (b.paused === false) await more(x);
      if (typeof b.paused === 'boolean') await db.query('UPDATE ad_campaigns SET paused = $2 WHERE id = $1', [x.campaignId, b.paused]);
      if (typeof b.paused === 'boolean') for (const a of await db.query<{ id: string }>("SELECT id FROM ads WHERE campaign_id = $1 AND state <> 'gone'", [x.campaignId])) await logChange(db, a.id, ['pause'], ctx.now());
      await db.query('UPDATE ad_campaigns SET updated_at = $2 WHERE id = $1', [x.campaignId, ctx.now().toISOString()]);
      return reply.send({ ok: true });
    });
    app.delete<{ Params: { id: string } }>('/v1/ads/campaigns/:id', async (req, reply) => {
      const x = await campaignFor(req, reply, req.params.id);
      if (!x) return reply;
      await db.query("UPDATE ads SET state = 'gone', key = NULL, updated_at = $2 WHERE campaign_id = $1", [x.campaignId, ctx.now().toISOString()]);
      await db.query('DELETE FROM ad_campaigns WHERE id = $1', [x.campaignId]);
      return reply.send({ ok: true });
    });
    app.post<{ Params: { id: string }; Body: { name?: unknown } }>('/v1/ads/campaigns/:id/sets', async (req, reply) => {
      const x = await campaignFor(req, reply, req.params.id);
      if (!x) return reply;
      if ((await db.query('SELECT 1 FROM ad_sets WHERE campaign_id = $1', [x.campaignId])).length >= R.campaigns.setsPerCampaign) return fail(reply, 'conflict', `A campaign can have up to ${R.campaigns.setsPerCampaign} ad sets.`);
      const id = newId('adSet', ctx.now().getTime());
      await db.query('INSERT INTO ad_sets (id, campaign_id, name, created_at) VALUES ($1, $2, $3, $4)', [id, x.campaignId, cleanText(req.body?.name, L.nameMax).replace(/\s+/g, ' ') || 'Ad set', ctx.now().toISOString()]);
      return reply.status(201).send({ ok: true, id });
    });
    // An ad set's choices of who, where, when and how often apply to every ad in it; each changed ad is checked again.
    app.put<{ Params: { id: string }; Body: Record<string, unknown> }>('/v1/ads/sets/:id', async (req, reply) => {
      const st = (await db.query<{ id: string; org_id: string }>('SELECT s.id, c.org_id FROM ad_sets s JOIN ad_campaigns c ON c.id = s.campaign_id WHERE s.id = $1', [req.params.id]))[0];
      const m = await forOrg(req, reply, st?.org_id ?? 'none');
      if (!m || !st) return reply;
      const b = req.body ?? {};
      if (typeof b.name === 'string' && cleanText(b.name, L.nameMax)) await db.query('UPDATE ad_sets SET name = $2 WHERE id = $1', [st.id, cleanText(b.name, L.nameMax).replace(/\s+/g, ' ')]);
      const keys = [...R.where.keys, 'cap', 'startsOn', 'endsOn'];
      const body = Object.fromEntries(Object.entries(b).filter(([k]) => keys.includes(k)));
      for (const a of await db.query<Ad>(`SELECT ${AD} FROM ads a WHERE a.set_id = $1 AND a.state <> 'gone'`, [st.id])) {
        const said = await change({ userId: m.userId, ad: a, band: m.band }, { ...body, ...(body.places && Array.isArray(body.places) ? { places: (body.places as string[]).filter((p) => (placesOf(a.format) as string[]).includes(p)) } : {}), ...(body.topics && Array.isArray(body.topics) ? { topics: (body.topics as string[]).filter((t) => topicsOf(a.format).includes(t)) } : {}) });
        if (said) return fail(reply, 'invalid', said.message, { field: said.field });
        // A running ad whose audience changed goes through the checks again by itself.
        await resend(a);
      }
      return reply.send({ ok: true });
    });

    // ---- Cards: a carousel's cards, a collection's items, a slideshow's photos ----

    const cardKind = (a: Ad) => { const f = adFormat(a.format); return f.cards ? f.cards : f.items ? f.items : f.photos ? f.photos : null; };
    app.post<{ Params: { id: string }; Body: { headline?: unknown; thing?: unknown; link?: unknown } }>('/v1/ads/:id/cards', async (req, reply) => {
      const x = await forAd(req, reply, 'make');
      if (!x) return reply;
      const k = cardKind(x.ad);
      if (!k) return fail(reply, 'invalid', 'This kind of ad has no cards.');
      const have = await cardsOf(db, x.ad.id);
      if (have.length >= k.max) return fail(reply, 'conflict', `This kind of ad has up to ${k.max}.`);
      const said = await cardBody(x.ad, req.body ?? {});
      if ('message' in said) return fail(reply, 'invalid', said.message, { field: said.field });
      const id = newId('adCard', ctx.now().getTime());
      await db.query('INSERT INTO ad_cards (id, ad_id, n, headline, thing_kind, thing_id, link, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)', [id, x.ad.id, (have.at(-1)?.n ?? 0) + 1, said.headline, said.kind, said.thingId, said.link, ctx.now().toISOString()]);
      await toDraft(x.ad.id);
      return send(reply, x.ad.id, x.userId);
    });
    app.put<{ Params: { id: string; card: string }; Body: { headline?: unknown; thing?: unknown; link?: unknown; move?: unknown } }>('/v1/ads/:id/cards/:card', async (req, reply) => {
      const x = await forAd(req, reply, 'make');
      if (!x) return reply;
      const cards = await cardsOf(db, x.ad.id);
      const c = cards.find((y) => y.id === req.params.card);
      if (!c) return none(reply) ?? reply;
      // Move up or down: the two cards change places.
      if (req.body?.move === 'up' || req.body?.move === 'down') {
        const i = cards.indexOf(c);
        const o = cards[req.body.move === 'up' ? i - 1 : i + 1];
        if (o) await db.transaction(async (tx) => {
          await tx.query('UPDATE ad_cards SET n = -1 WHERE id = $1', [c.id]);
          await tx.query('UPDATE ad_cards SET n = $2 WHERE id = $1', [o.id, c.n]);
          await tx.query('UPDATE ad_cards SET n = $2 WHERE id = $1', [c.id, o.n]);
        });
      } else {
        const said = await cardBody(x.ad, { headline: c.headline, ...(c.link ? { link: c.link } : c.thing_kind ? { thing: { kind: c.thing_kind, id: c.thing_id } } : {}), ...req.body });
        if ('message' in said) return fail(reply, 'invalid', said.message, { field: said.field });
        await db.query('UPDATE ad_cards SET headline = $2, thing_kind = $3, thing_id = $4, link = $5 WHERE id = $1', [c.id, said.headline, said.kind, said.thingId, said.link]);
      }
      await toDraft(x.ad.id);
      return send(reply, x.ad.id, x.userId);
    });
    app.delete<{ Params: { id: string; card: string } }>('/v1/ads/:id/cards/:card', async (req, reply) => {
      const x = await forAd(req, reply, 'make');
      if (!x) return reply;
      for (const p of await db.query<{ id: string; user_id: string; file_key: string | null; sizes: string | null }>("SELECT p.id, p.user_id, p.file_key, p.sizes FROM profile_photos p WHERE p.live_id = $1 AND p.kind = 'ad' AND p.status <> 'escalated'", [req.params.card])) await removePhoto(ctx, p);
      await db.query('DELETE FROM ad_cards WHERE id = $1 AND ad_id = $2', [req.params.card, x.ad.id]);
      await toDraft(x.ad.id);
      return send(reply, x.ad.id, x.userId);
    });
    const toDraft = (id: string) => db.query("UPDATE ads SET state = 'draft', updated_at = $2 WHERE id = $1 AND state <> 'gone'", [id, ctx.now().toISOString()]);
    async function cardBody(a: Ad, b: { headline?: unknown; thing?: unknown; link?: unknown }): Promise<{ headline: string; kind: AdThing | null; thingId: string | null; link: string | null } | { field: string; message: string }> {
      const f = adFormat(a.format);
      const max = f.cards?.headline ?? 40;
      const headline = cleanText(b.headline ?? '', max).replace(/\s+/g, ' ');
      if ([...headline].length > max) return { field: 'headline', message: `Keep each card’s headline under ${max} characters.` };
      if (typeof b.link === 'string' && b.link) {
        if (f.items) return { field: 'thing', message: 'A collection shows things of yours on YuhShi.' };
        const url = allowedUrl(b.link.trim());
        if (!url || !url.startsWith('https:')) return { field: 'link', message: 'Use the full address of a safe web page, starting with https.' };
        return { headline, kind: 'link', thingId: null, link: url };
      }
      const t = b.thing as { kind?: unknown; id?: unknown } | null | undefined;
      if (!t) return f.photos ? { headline, kind: null, thingId: null, link: null } : { field: 'thing', message: 'Choose what this card opens.' };
      const kinds = f.items ? f.items.kinds : f.things;
      if (typeof t.kind !== 'string' || typeof t.id !== 'string' || !kinds.includes(t.kind)) return { field: 'thing', message: 'Choose what this card opens.' };
      const thing = await thingOf(db, t.kind as AdThing, t.id, ctx.now());
      if (!thing || thing.owner !== a.maker_id || !thing.live) return { field: 'thing', message: 'Choose something of yours that everyone can open.' };
      return { headline: headline || (f.items ? thing.title.slice(0, max) : ''), kind: t.kind as AdThing, thingId: t.id, link: null };
    }
    app.post<{ Params: { id: string; card: string }; Body: { data?: unknown } }>('/v1/ads/:id/cards/:card/picture', { bodyLimit: 640 * 1024 }, async (req, reply) => {
      const x = await forAd(req, reply, 'make');
      if (!x) return reply;
      const c = (await cardsOf(db, x.ad.id)).find((y) => y.id === req.params.card);
      if (!c) return none(reply) ?? reply;
      return putPicture(req, reply, x, c, adFormat(x.ad.format).shape);
    });
    app.get<{ Params: { id: string; card: string }; Querystring: { w?: string } }>('/v1/ads/:id/cards/:card/picture', async (req, reply) => getPicture(req, reply, req.params.id, { card: req.params.card }));

    // ---- A/B test, the reach estimate ----

    app.post<{ Params: { id: string }; Body: { keep?: unknown } }>('/v1/ads/:id/test', async (req, reply) => {
      const x = await forAd(req, reply);
      if (!x) return reply;
      const a = x.ad;
      if (a.test_of || (await db.query("SELECT 1 FROM ads WHERE test_of = $1 AND state <> 'gone'", [a.id])).length) return fail(reply, 'conflict', 'This ad is already in a test.');
      if ((await db.query("SELECT 1 FROM ads WHERE org_id = $1 AND state NOT IN ('gone', 'ended')", [a.org_id])).length >= L.adsPerBusiness) return fail(reply, 'conflict', `A business can have up to ${L.adsPerBusiness} ads. Delete one first.`);
      const now = ctx.now();
      const id = newId('ad', now.getTime());
      // Version B starts as a copy of the words, cards and choices; its picture or video is chosen anew, to be tested.
      await db.query(`INSERT INTO ads (id, org_id, maker_id, name, format, thing_kind, thing_id, link, headline, words, lang, subject, search_words, countries, languages, topics, headlines, texts, versions, cut_from, cut_seconds, ai_picture, extra, offer, rights, rights_until, practice, bid_way, target_cents, cost_cents, worth_cents, pay_by, bid_cents, daily_cents, video_id, tag, reward, starts_on, ends_on, key, created_at, updated_at,
                        campaign_id, set_id, places, days, hours, cap, avoid, countries_out, towns, devices, choice_id, test_of, test_keep, button, fields, questions, privacy_url)
                      SELECT $2, org_id, $3, left(name || ' · B', ${L.nameMax}), format, thing_kind, thing_id, link, headline, words, lang, subject, search_words, countries, languages, topics, headlines, texts, versions, cut_from, cut_seconds, ai_picture, extra, offer, rights, rights_until, practice, bid_way, target_cents, cost_cents, worth_cents, pay_by, bid_cents, daily_cents, video_id, tag, reward, starts_on, ends_on, $4, $5, $5,
                        campaign_id, set_id, places, days, hours, cap, avoid, countries_out, towns, devices, choice_id, id, $6, button, fields, questions, privacy_url FROM ads WHERE id = $1`, [a.id, id, x.userId, newKey(), now.toISOString(), req.body?.keep === true]);
      for (const c of await cardsOf(db, a.id)) await db.query('INSERT INTO ad_cards (id, ad_id, n, headline, thing_kind, thing_id, link, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)', [newId('adCard', now.getTime()), id, c.n, c.headline, c.thing_kind, c.thing_id, c.link, now.toISOString()]);
      await db.query('UPDATE ads SET test_keep = $2 WHERE id = $1', [a.id, req.body?.keep === true]);
      return send(reply, id, x.userId);
    });
    /** A copy of an ad: a new draft with its words, photos, cards and choices (registers/ads.v1.json copy). */
    const full = async (orgId: string) => (await db.query("SELECT 1 FROM ads WHERE org_id = $1 AND state NOT IN ('gone', 'ended')", [orgId])).length >= L.adsPerBusiness;
    const sayFull = `A business can have up to ${L.adsPerBusiness} ads. Delete one first.`;
    app.post<{ Params: { id: string }; Body: { campaign?: unknown } }>('/v1/ads/:id/copy', async (req, reply) => {
      const x = await forAd(req, reply, 'make');
      if (!x) return reply;
      const to = req.body?.campaign;
      const set = typeof to === 'string' ? (await db.query<{ id: string; campaign_id: string; goal: AdGoal }>('SELECT s.id, s.campaign_id, c.goal FROM ad_sets s JOIN ad_campaigns c ON c.id = s.campaign_id WHERE c.id = $1 AND c.org_id = $2 AND c.bring_kind IS NULL ORDER BY s.created_at, s.id LIMIT 1', [to, x.orgId]))[0] ?? null : null;
      if (typeof to === 'string' && !set) return none(reply) ?? reply;
      if (await full(x.orgId)) return fail(reply, 'conflict', sayFull);
      return send(reply, await copyAd(ctx, x.ad, x.as, set), x.userId);
    });
    /** Several ads in one go; each says for itself whether it was done. */
    app.post<{ Body: { org?: unknown; ids?: unknown; do?: unknown; dailyCents?: unknown; endsOn?: unknown } }>('/v1/ads/together', async (req, reply) => {
      const b = req.body ?? {};
      const m = await forOrg(req, reply, b.org);
      if (!m) return reply;
      const T = R.together;
      if (!T.dos.includes(b.do as string)) return fail(reply, 'invalid', 'Choose what to do.', { field: 'do' });
      if (!Array.isArray(b.ids) || !b.ids.length || b.ids.length > T.most || !b.ids.every((i) => typeof i === 'string')) return fail(reply, 'invalid', 'Choose the ads.', { field: 'ids' });
      const not: Array<{ id: string; name: string; message: string }> = [];
      let done = 0;
      let up = false;
      // All of them are looked up before anything is done to one.
      const chosen = await Promise.all([...new Set(b.ids as string[])].map((id) => adById(db, id)));
      if (chosen.some((a) => !a || a.org_id !== m.orgId)) return none(reply) ?? reply;
      for (const a of chosen as Ad[]) {
        const { id } = a;
        const no = (message: string) => void not.push({ id, name: a.name, message });
        if (b.do === 'pause' || b.do === 'go') {
          if (a.state !== 'running') { no('Only a running ad can be paused or go on.'); continue; }
          if (a.paused !== (b.do === 'pause')) {
            await db.query('UPDATE ads SET paused = $2 WHERE id = $1', [id, b.do === 'pause']);
            await logChange(db, id, ['pause'], ctx.now());
            up ||= b.do === 'go';
          }
        } else if (b.do === 'delete') await db.query("UPDATE ads SET state = 'gone', key = NULL, updated_at = $2 WHERE id = $1", [id, ctx.now().toISOString()]);
        else if (b.do === 'copy') {
          if (await full(m.orgId)) { no(sayFull); continue; }
          await copyAd(ctx, a, m.as, null);
        } else {
          const said = await change({ userId: m.userId, ad: a, band: m.band }, b.do === 'daily' ? { dailyCents: b.dailyCents } : { endsOn: b.endsOn ?? null });
          if (said) { no(said.message); continue; }
          up ||= b.do === 'daily' && Number(b.dailyCents) > a.daily_cents;
        }
        done += 1;
      }
      if (up) await more(m);
      return reply.send({ ok: true, done, not });
    });
    app.get<{ Params: { id: string } }>('/v1/ads/:id/estimate', async (req, reply) => {
      const x = await forAd(req, reply, 'look');
      if (!x) return reply;
      const a = x.ad;
      // Totals of chances, never people; the app works out every choice from them at once (chancesOf).
      const unit = unitMilli(a.pay_by, a.bid_cents, 1);
      const most = unit ? Math.floor((a.daily_cents * MILLI) / unit) : 0;
      return reply.send({ ok: true, table: await chanceTable(db, ctx.now(), placesOf(a.format)), most, payBy: a.pay_by });
    });

    // ---- Lead forms (registers/ads.v1.json leads) ----

    app.post<{ Params: { id: string }; Body: { answers?: unknown } }>('/v1/ads/shows/:id/lead', async (req, reply) => {
      const userId = await requireUser(db, ctx.now(), req, reply);
      if (!userId) return reply;
      if (!isId(req.params.id, 'adShow')) return none(reply) ?? reply;
      const sh = (await db.query<{ ad_id: string }>('SELECT ad_id FROM ad_shows WHERE id = $1', [req.params.id]))[0];
      const a = sh ? await adById(db, sh.ad_id) : null;
      if (!a || a.state !== 'running' || !adFormat(a.format).form || !a.org_id) return none(reply) ?? reply;
      const given = (req.body?.answers ?? {}) as Record<string, unknown>;
      const allowed = [...a.fields, ...a.questions.map((q) => q.id)];
      const answers: Record<string, string> = {};
      for (const [k, v] of Object.entries(given)) {
        if (!allowed.includes(k) || typeof v !== 'string') return fail(reply, 'invalid', 'This form doesn’t ask that.', { field: k });
        const t = cleanText(v, R.leads.answerMax).replace(/\s+/g, ' ');
        if (!t) continue;
        const own = a.questions.find((q) => q.id === k);
        if (own?.options && !own.options.includes(t)) return fail(reply, 'invalid', 'Choose one of the answers.', { field: k });
        if (k === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(t)) return fail(reply, 'invalid', 'Check the email address.', { field: k });
        if (k === 'phone' && !/^\+?[0-9 ()-]{6,20}$/.test(t)) return fail(reply, 'invalid', 'Check the phone number.', { field: k });
        // Never more than a form is for: no card, bank or ID numbers in any answer.
        if (labelsForText(t).includes('payment-details') || labelsForText(t).includes('sensitive-numbers')) return fail(reply, 'invalid', 'Answers can’t hold card, bank or ID numbers.', { field: k });
        answers[k] = t;
      }
      if (!Object.keys(answers).length) return fail(reply, 'invalid', 'Answer at least one question, or close the form.', { field: allowed[0] ?? 'answers' });
      const now = ctx.now();
      const id = newId('adLead', now.getTime());
      const saved = await db.transaction(async (tx) => {
        const r = await tx.query('INSERT INTO ad_leads (id, ad_id, org_id, user_id, answers, at) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (ad_id, user_id) DO NOTHING RETURNING id', [id, a.id, a.org_id, userId, JSON.stringify(answers), now.toISOString()]);
        if (!r.length) return false;
        await countResult(tx, a, req.params.id, 'leads', now);
        return true;
      });
      if (!saved) return fail(reply, 'conflict', 'You already sent this form. You can see or delete it in Forms you sent.');
      if (a.maker_id) await notify(db, { userId: a.maker_id, kind: 'ad-lead', subject: `ad:${a.id}`, now });
      return reply.status(201).send({ ok: true, id });
    });
    const leadRows = (adId: string) => db.query<{ id: string; answers: Record<string, string>; at: string | Date }>('SELECT id, answers, at FROM ad_leads WHERE ad_id = $1 ORDER BY at DESC LIMIT 5000', [adId]);
    app.get<{ Params: { id: string } }>('/v1/ads/:id/leads', async (req, reply) => {
      const x = await forAd(req, reply);
      if (!x) return reply;
      const rows = await leadRows(x.ad.id);
      return reply.header('cache-control', 'private, no-store').send({ ok: true, fields: x.ad.fields, questions: x.ad.questions, keepDays: R.leads.keepDays, leads: rows.map((r) => ({ id: r.id, answers: r.answers, at: new Date(r.at).toISOString() })) });
    });
    app.get<{ Params: { id: string } }>('/v1/ads/:id/leads.csv', async (req, reply) => {
      const x = await forAd(req, reply);
      if (!x) return reply;
      const cols = [...x.ad.fields, ...x.ad.questions.map((q) => q.id)];
      const head = [...x.ad.fields, ...x.ad.questions.map((q) => q.q), 'sent'];
      // A cell that starts like a formula is written as words, so a spreadsheet never runs it.
      const cell = (v: string) => `"${(/^[=+\-@\t\r]/.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`;
      const lines = [head.map(cell).join(','), ...(await leadRows(x.ad.id)).map((r) => [...cols.map((c) => r.answers[c] ?? ''), new Date(r.at).toISOString()].map(cell).join(','))];
      return reply.header('content-type', 'text/csv; charset=utf-8').header('content-disposition', `attachment; filename="yuhads-leads-${x.ad.id}.csv"`).header('cache-control', 'private, no-store').send(`\uFEFF${lines.join('\r\n')}\r\n`);
    });
    app.delete<{ Params: { id: string; lead: string } }>('/v1/ads/:id/leads/:lead', async (req, reply) => {
      const x = await forAd(req, reply);
      if (!x) return reply;
      await db.query('DELETE FROM ad_leads WHERE id = $1 AND ad_id = $2', [req.params.lead, x.ad.id]);
      return reply.send({ ok: true });
    });
    // The forms someone sent: they see each one and can delete it, for the business too.
    app.get('/v1/me/ad-forms', async (req, reply) => {
      const userId = await requireUser(db, ctx.now(), req, reply);
      if (!userId) return reply;
      const rows = await db.query<{ id: string; answers: Record<string, string>; at: string | Date; org: string; headline: string; fields: string[]; questions: Array<{ id: string; q: string }> }>('SELECT l.id, l.answers, l.at, o.name AS org, a.headline, a.fields, a.questions FROM ad_leads l JOIN orgs o ON o.id = l.org_id JOIN ads a ON a.id = l.ad_id WHERE l.user_id = $1 ORDER BY l.at DESC', [userId]);
      return reply.header('cache-control', 'private, no-store').send({ ok: true, keepDays: R.leads.keepDays, forms: rows.map((r) => ({ id: r.id, by: r.org, headline: r.headline, at: new Date(r.at).toISOString(), answers: Object.entries(r.answers).map(([k, v]) => ({ field: k, question: r.questions.find((q) => q.id === k)?.q ?? null, answer: v })) })) });
    });
    app.delete<{ Params: { id: string } }>('/v1/me/ad-forms/:id', async (req, reply) => {
      const userId = await requireUser(db, ctx.now(), req, reply);
      if (!userId) return reply;
      await db.query('DELETE FROM ad_leads WHERE id = $1 AND user_id = $2', [req.params.id, userId]);
      return reply.send({ ok: true });
    });

    // ---- Conversations: Ask the business and message ads (registers/ads.v1.json talks) ----

    const lines = (ask: string) => db.query<{ id: string; by_business: boolean; words: string; at: string | Date }>('SELECT id, by_business, words, at FROM ad_ask_lines WHERE ask_id = $1 ORDER BY at, id', [ask]);
    async function addLine(reply: FastifyReply, ask: { id: string; ad_id: string; asker_id: string }, by: { business: boolean; userId: string }, raw: unknown) {
      const max = by.business ? R.ask.answerMax : R.ask.askMax;
      const words = cleanText(raw, max).replace(/\s+/g, ' ');
      if ([...words].length < 1 || [...words].length > max) return fail(reply, 'invalid', `Write up to ${max} characters.`, { field: 'words' });
      if (offPlatform(words)) return fail(reply, 'invalid', 'Messages can’t share phone numbers, addresses, other apps or payment details. You meet on YuhShi.', { field: 'words' });
      if ((await lines(ask.id)).length >= R.talks.linesMax) return fail(reply, 'conflict', 'This conversation is full. Start a new one from the ad.');
      const now = ctx.now();
      await db.query('INSERT INTO ad_ask_lines (id, ask_id, by_business, user_id, words, at) VALUES ($1, $2, $3, $4, $5, $6)', [newId('adLine', now.getTime()), ask.id, by.business, by.userId, words, now.toISOString()]);
      await db.query('UPDATE ad_asks SET last_at = $2, seen_by_asker = $3 WHERE id = $1', [ask.id, now.toISOString(), !by.business]);
      const ad = await adById(db, ask.ad_id);
      if (by.business) await notify(db, { userId: ask.asker_id, kind: 'ad-reply', subject: `ask:${ask.id}`, now });
      else if (ad?.maker_id) await notify(db, { userId: ad.maker_id, kind: 'ad-asked', subject: `ad:${ask.ad_id}`, now });
      return reply.status(201).send({ ok: true });
    }
    app.post<{ Params: { ask: string }; Body: { words?: unknown } }>('/v1/ads/asks/:ask/lines', async (req, reply) => {
      const userId = await requireUser(db, ctx.now(), req, reply);
      if (!userId) return reply;
      const k = (await db.query<{ id: string; ad_id: string; asker_id: string }>('SELECT id, ad_id, asker_id FROM ad_asks WHERE id = $1 AND asker_id = $2', [req.params.ask, userId]))[0];
      if (!k) return none(reply) ?? reply;
      return addLine(reply, k, { business: false, userId }, req.body?.words);
    });
    app.post<{ Params: { id: string; ask: string }; Body: { words?: unknown } }>('/v1/ads/:id/asks/:ask/lines', async (req, reply) => {
      const x = await forAd(req, reply);
      if (!x) return reply;
      const k = (await db.query<{ id: string; ad_id: string; asker_id: string; answer: string | null }>('SELECT id, ad_id, asker_id, answer FROM ad_asks WHERE id = $1 AND ad_id = $2', [req.params.ask, x.ad.id]))[0];
      if (!k) return none(reply) ?? reply;
      return addLine(reply, k, { business: true, userId: x.userId }, req.body?.words);
    });
    // Every conversation someone started with a business, newest first.
    app.get('/v1/me/ad-talks', async (req, reply) => {
      const userId = await requireUser(db, ctx.now(), req, reply);
      if (!userId) return reply;
      const rows = await db.query<{ id: string; words: string; org: string; at: string | Date; seen: boolean }>('SELECT k.id, k.words, o.name AS org, coalesce(k.last_at, k.answered_at, k.asked_at) AS at, k.seen_by_asker AS seen FROM ad_asks k JOIN orgs o ON o.id = k.org_id WHERE k.asker_id = $1 ORDER BY 4 DESC LIMIT 100', [userId]);
      return reply.header('cache-control', 'private, no-store').send({ ok: true, talks: rows.map((r) => ({ id: r.id, words: r.words, by: r.org, at: new Date(r.at).toISOString(), fresh: !r.seen })) });
    });

    // ---- Saved ads ----

    app.post<{ Params: { id: string }; Body: { on?: unknown } }>('/v1/ads/:id/save', async (req, reply) => {
      const userId = await requireUser(db, ctx.now(), req, reply);
      if (!userId) return reply;
      if (!isId(req.params.id, 'ad')) return none(reply) ?? reply;
      if (req.body?.on === false) await db.query('DELETE FROM ad_saved WHERE user_id = $1 AND ad_id = $2', [userId, req.params.id]);
      else if ((await db.query("SELECT 1 FROM ads WHERE id = $1 AND state = 'running'", [req.params.id])).length) await db.query('INSERT INTO ad_saved (user_id, ad_id, at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [userId, req.params.id, ctx.now().toISOString()]);
      return reply.send({ ok: true, on: req.body?.on !== false });
    });
    app.get('/v1/me/saved-ads', async (req, reply) => {
      const userId = await requireUser(db, ctx.now(), req, reply);
      if (!userId) return reply;
      const now = ctx.now();
      const rows = await db.query<Ad & { org: string }>(`SELECT ${AD}, o.name AS org FROM ad_saved v JOIN ads a ON a.id = v.ad_id JOIN orgs o ON o.id = a.org_id WHERE v.user_id = $1 AND a.state = 'running' AND a.key IS NOT NULL ORDER BY v.at DESC LIMIT 50`, [userId]);
      const out = [];
      for (const a of rows) {
        // Opened again from the list: counted like any show, at the lowest price.
        const show = newId('adShow', now.getTime());
        await db.query('INSERT INTO ad_shows (id, ad_id, who, pay_by, milli, at, place) VALUES ($1, $2, $3, $4, $5, $6, $7)', [show, a.id, whoOf(a.key!, userId), a.pay_by, unitMilli(a.pay_by, lowestCents(a.pay_by), 1), now.toISOString(), 'saved']);
        out.push(await shown(a, a.org, show, 'saved', null, userId));
      }
      return reply.header('cache-control', 'private, no-store').send({ ok: true, ads: out });
    });

    // ---- In-stream ads in a creator's long video (registers/ads.v1.json instream) ----

    async function streamable(videoId: string, userId: string): Promise<{ ok: boolean; why: string | null; on: boolean; at: number | null; seconds: number }> {
      // A posted video's sound has already passed the copyright check (rule 44): a post with an open section is refused.
      const v = (await db.query<{ owner_id: string; status: string; visibility: string; format: string; seconds: number; ads_in: boolean; ads_at: number | null; adult: boolean }>(
        'SELECT v.owner_id, v.status, v.visibility, v.format, v.seconds, v.ads_in, v.ads_at, (u.age_checked_at IS NOT NULL) AS adult FROM video_posts v JOIN users u ON u.id = v.owner_id WHERE v.id = $1 AND v.deleted_at IS NULL AND v.removed_at IS NULL', [videoId]))[0];
      if (!v || v.owner_id !== userId) return { ok: false, why: 'notYours', on: false, at: null, seconds: 0 };
      const why = !v.adult ? 'age' : v.format === 'lessons' || v.format === 'yarns' ? 'kind' : v.seconds < R.places.instream.minSeconds ? 'short' : v.status !== 'posted' || v.visibility !== 'everyone' ? 'notPublic' : null;
      return { ok: !why, why, on: v.ads_in && !why, at: v.ads_at, seconds: Math.round(v.seconds) };
    }
    app.get<{ Params: { id: string } }>('/v1/videos/:id/ads-in', async (req, reply) => {
      const userId = await requireUser(db, ctx.now(), req, reply);
      if (!userId) return reply;
      const s2 = await streamable(req.params.id, userId);
      if (s2.why === 'notYours') return none(reply) ?? reply;
      return reply.send({ ok: true, can: s2.ok, why: s2.why, on: s2.on, at: s2.at, seconds: s2.seconds, share: R.instream.creatorShare });
    });
    app.put<{ Params: { id: string }; Body: { on?: unknown; at?: unknown } }>('/v1/videos/:id/ads-in', async (req, reply) => {
      const userId = await requireUser(db, ctx.now(), req, reply);
      if (!userId) return reply;
      const s2 = await streamable(req.params.id, userId);
      if (s2.why === 'notYours') return none(reply) ?? reply;
      if (req.body?.on === true && !s2.ok) return fail(reply, 'conflict', s2.why === 'short' ? `Ads come only in videos of ${R.places.instream.minSeconds / 60} minutes or more.` : s2.why === 'age' ? 'Earning from ads needs the age check first.' : s2.why === 'kind' ? 'YuhLessons and YuhYarns never have ads inside them.' : 'Post it for everyone first.');
      const at = req.body?.at === null ? null : Number.isInteger(req.body?.at) && (req.body!.at as number) > 30 && (req.body!.at as number) < s2.seconds - 30 ? (req.body!.at as number) : s2.at;
      await db.query('UPDATE video_posts SET ads_in = $2, ads_at = $3 WHERE id = $1', [req.params.id, req.body?.on === true, at]);
      return reply.send({ ok: true, on: req.body?.on === true, at });
    });
    // Where a player puts its in-stream breaks: only for a video whose creator switched them on.
    app.get<{ Params: { id: string } }>('/v1/videos/:id/ad-breaks', async (req, reply) => {
      const v = (await db.query<{ seconds: number; ads_in: boolean; ads_at: number | null; format: string }>("SELECT seconds, ads_in, ads_at, format FROM video_posts WHERE id = $1 AND status = 'posted' AND visibility = 'everyone' AND deleted_at IS NULL", [req.params.id]))[0];
      return reply.header('cache-control', 'public, max-age=300').send({ ok: true, breaks: v && v.ads_in && v.format !== 'lessons' ? instreamBreaks(v.seconds, v.ads_at) : [] });
    });

    // ---- The public Ads Library (registers/ads.v1.json library): every ad and who paid, never numbers about people ----

    app.get<{ Querystring: { q?: string; country?: string; cursor?: string } }>('/v1/public/ads', async (req, reply) => {
      const now = ctx.now();
      const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 80) : '';
      const country = typeof req.query.country === 'string' && isCountryCode(req.query.country) ? req.query.country : null;
      const before = typeof req.query.cursor === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(req.query.cursor) ? req.query.cursor : null;
      const rows = await db.query<Ad & { org: string }>(
        `SELECT ${AD}, o.name AS org FROM ads a JOIN orgs o ON o.id = a.org_id
          WHERE a.decided_at IS NOT NULL AND (a.state = 'running' OR (a.state = 'ended' AND a.updated_at > $1)) AND ($2 = '' OR o.name ILIKE '%' || $2 || '%' OR a.headline ILIKE '%' || $2 || '%')
            AND ($3::text IS NULL OR ((a.countries = '{}' OR $3 = ANY(a.countries)) AND NOT $3 = ANY(a.countries_out))) AND ($4::timestamptz IS NULL OR a.decided_at < $4)
          ORDER BY a.decided_at DESC LIMIT 30`,
        [new Date(now.getTime() - R.library.keepDays * DAY).toISOString(), q.replace(/[%_\\]/g, ''), country, before]);
      const items = await Promise.all(rows.map(async (a) => {
        const pic = await adPicture(db, a.id);
        const thing = a.thing_kind && a.thing_kind !== 'link' && a.thing_id && !['form', 'talk', 'shop'].includes(a.thing_kind) ? await thingOf(db, a.thing_kind, a.thing_id, now) : null;
        return {
          id: a.id, by: a.org, format: a.format, headline: a.headline || thing?.title || '', words: a.words, lang: a.lang, since: new Date(a.decided_at!).toISOString(), running: a.state === 'running' && !a.paused,
          countries: a.countries.filter((c) => !a.countries_out.includes(c)), countriesOut: a.countries.length ? [] : a.countries_out, places: a.places.length ? a.places : placesOf(a.format), picture: pic && pic.status === 'shown' ? `/v1/public/ads/${a.id}/picture` : null, video: a.video_id, host: a.link_host,
        };
      }));
      return reply.header('cache-control', 'public, max-age=300').send({ ok: true, ads: items, next: rows.length === 30 ? new Date(rows.at(-1)!.decided_at!).toISOString() : null });
    });
    app.get<{ Params: { id: string }; Querystring: { w?: string } }>('/v1/public/ads/:id/picture', async (req, reply) => {
      const a = await adById(db, req.params.id);
      const p = a && a.decided_at && (a.state === 'running' || a.state === 'ended') ? await adPicture(db, a.id) : null;
      if (!p || p.status !== 'shown') return none(reply) ?? reply;
      return (await sendPicture(ctx, reply, p, Number(req.query.w) || 720)) ?? none(reply) ?? reply;
    });

    // ---- One ad for one place ----

    /** What the app needs to draw an ad, for every kind: never where files are kept, never anything about who sees it. */
    async function shown(a: Ad, org: string, show: string, place: AdPlace | 'saved', ask: { topic: string | null } | null, userId?: string, photo = 0) {
      const f = adFormat(a.format);
      const now = ctx.now();
      const v = a.video_id ? await videoOf(db, a, a.video_id, ctx.now()) : null;
      const size = (c: { bytes: number; height?: number } | null | undefined) => (c ? { bytes: c.bytes, height: c.height ?? 0 } : null);
      const moving = v ? { ...v, copies: { main: size(v.copies.main), small: size(v.copies.small) } } : null;
      const title = f.own && a.thing_kind && a.thing_id && a.thing_kind !== 'shop' ? ((await thingOf(db, a.thing_kind, a.thing_id, now))?.title ?? null) : null;
      // One photo in every shape: the shape this place shows, else the ad's first.
      const shape = place === 'saved' ? f.shape : shapeAt(a.format, place);
      const mine = userId ? ((await db.query<{ country: string | null }>('SELECT country FROM users WHERE id = $1', [userId]))[0]?.country ?? null) : null;
      // Title, price and places left are read now, never kept with the ad (registers/ads.v1.json follow).
      const cards = f.cards || f.items || f.photos ? await cardsNow(db, a.id, now, mine) : [];
      const cardOut = await Promise.all(cards.map(async (c) => {
        const pic = f.items ? null : await adPicture(db, a.id, { card: c.id });
        return { id: c.id, headline: c.headline || c.title || '', ...(c.priceCents !== null ? { priceCents: c.priceCents } : {}), thing: { kind: c.thing_kind, id: c.thing_id }, host: c.link ? new URL(c.link).hostname.replace(/^www\./, '') : null, picture: pic && pic.status === 'shown' ? `/v1/ads/${a.id}/cards/${c.id}/picture` : null };
      }));
      // A shop: up to four of the maker's items, the ones on this place's topic first.
      const items = a.format === 'shop' && a.maker_id ? (await db.query<{ id: string }>("SELECT id FROM market_listings WHERE owner_id = $1 AND live IS NOT NULL AND paused_at IS NULL AND taken_down_at IS NULL AND state <> 'removed' ORDER BY (category = $2) DESC, listed_at DESC LIMIT $3", [a.maker_id, ask?.topic ?? '', f.shopItems ?? 4])).map((r) => r.id) : [];
      // A boosted post plays the maker's own video itself.
      const boosted = a.format === 'boost' && a.thing_id ? (await db.query<{ id: string; title: string | null; seconds: number; width: number; height: number; copies: { main: { bytes: number; height?: number }; small?: { bytes: number; height?: number } | null } }>("SELECT id, coalesce(title, description) AS title, seconds, width, height, copies FROM video_posts WHERE id = $1 AND status = 'posted' AND visibility = 'everyone'", [a.thing_id]))[0] ?? null : null;
      const sent = userId && f.form ? (await db.query('SELECT 1 FROM ad_leads WHERE ad_id = $1 AND user_id = $2', [a.id, userId])).length > 0 : false;
      // A free event still to come that they aren't going to: Remind me, only when they press it.
      const remind = !!userId && a.thing_kind === 'event' && (await priceNow(db, 'event', a.thing_id, mine)) === 0 && (await db.query('SELECT 1 FROM yuh_events e WHERE e.id = $1 AND e.starts_at > $2 AND NOT EXISTS (SELECT 1 FROM yuh_event_people p WHERE p.event_id = e.id AND p.user_id = $3 AND (p.going_at IS NOT NULL OR p.removed_at IS NOT NULL))', [a.thing_id, now.toISOString(), userId])).length > 0;
      // A poll or question says whether they have answered, never what; a countdown is gone when its day is.
      const x = a.extra;
      const starts = x?.kind === 'countdown' && x.day === null ? ((await db.query<{ at: string | Date }>('SELECT starts_at AS at FROM yuh_events WHERE id = $1', [a.thing_id]))[0]?.at ?? null) : null;
      const extra = !x ? null : x.kind === 'countdown' ? (x.day ? (x.day >= dayOf(new Date(now.getTime() - DAY / 2)) ? { ...x, at: null } : null) : starts && new Date(starts) > now ? { ...x, at: new Date(starts).toISOString() } : null) : { ...x, done: !!userId && !!a.key && (await db.query('SELECT 1 FROM ad_answered WHERE ad_id = $1 AND who = $2', [a.id, whoOf(a.key, userId)])).length > 0 };
      const saved = userId ? (await db.query('SELECT 1 FROM ad_saved WHERE ad_id = $1 AND user_id = $2', [a.id, userId])).length > 0 : false;
      return {
        show, id: a.id, format: a.format, by: org, lang: a.lang, subject: a.subject, ...(f.headline ? { headline: a.headline, words: a.words } : {}), thing: { kind: a.thing_kind, id: a.thing_id, ...(title ? { title } : {}) }, host: a.link_host,
        ...(a.tag ? { tag: a.tag, reward: a.reward } : {}), ...(moving ? { video: { id: moving.id, seconds: moving.seconds, ...(moving.whole > moving.seconds ? { from: moving.from } : {}), aspect: moving.aspect, copies: moving.copies } } : {}),
        picture: f.headline && !f.cards && !f.photos ? `/v1/ads/${a.id}/picture?shape=${encodeURIComponent(shape)}${photo ? `&n=${photo}` : ''}` : null, shape,
        ...(cards.length ? { cards: cardOut } : {}), ...(items.length ? { items } : {}), ...(f.photos ? { secondsEach: f.photos.secondsEach } : {}),
        ...(boosted ? { boosted: { id: boosted.id, title: boosted.title ?? '', seconds: boosted.seconds, aspect: boosted.width / boosted.height, copies: { main: size(boosted.copies.main), small: size(boosted.copies.small) } } } : {}),
        ...(v?.creator ? { creator: v.creator.username, paidLabel: v.creator.brand } : {}), ...(a.offer ? { offer: a.offer } : {}), ...(extra ? { extra } : {}),
        ...(a.ai_picture ? { ai: true } : {}), ...(remind ? { remind: true } : {}),
        ...(a.button ? { button: a.button } : {}), ...(f.form ? { form: { fields: a.fields, questions: a.questions, privacy: a.privacy_url, sent, ...(a.form_intro ? { intro: a.form_intro } : {}), ...(a.form_thanks ? { thanks: a.form_thanks } : {}) } } : {}), ...(a.ready.length && takesReady(a.format) ? { ready: a.ready } : {}), ...(f.skipAfter ? { skipAfter: f.skipAfter } : {}), saved,
        why: { country: a.countries.length > 0, language: a.languages.length > 0, topic: a.topics.length > 0 ? (ask?.topic ?? null) : null, search: a.format === 'search', hour: a.hours.length > 0 || a.days.length > 0, device: a.devices.length > 0, town: a.towns.length > 0 },
      };
    }
    app.post<{ Body: { place?: unknown; country?: unknown; topic?: unknown; query?: unknown; lang?: unknown; space?: unknown; hour?: unknown; weekday?: unknown; video?: unknown; device?: unknown; near?: unknown } }>('/v1/ads/one', async (req, reply) => {
      const userId = await requireUser(db, ctx.now(), req, reply);
      if (!userId) return reply;
      const b = req.body ?? {};
      if (!isAdPlace(b.place)) return fail(reply, 'invalid', 'This place has no ads.');
      const text = (v: unknown, n: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : null);
      const int = (v: unknown, lo: number, hi: number) => (Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi ? (v as number) : null);
      const ask = { place: b.place, country: typeof b.country === 'string' && isCountryCode(b.country) ? b.country : null, topic: text(b.topic, 40), query: text(b.query, 80), lang: text(b.lang, 12) ?? 'en', space: typeof b.space === 'string' && isId(b.space, 'space') ? b.space : null, hour: int(b.hour, 0, 23), weekday: int(b.weekday, 0, 6), device: isAdDevice(b.device) ? b.device : null, near: text(b.near, 200), video: typeof b.video === 'string' && isId(b.video, 'video') ? b.video : null };
      const got = await pickAd(ctx, userId, ask);
      // No paid ad: a list place may show one of YuhShi's own, never to someone who has no ads (registers/ads.v1.json house).
      if (!got) return reply.send({ ok: true, ad: null, house: await houseCard(ctx, userId, ask.place) });
      return reply.header('cache-control', 'private, no-store').send({ ok: true, ad: await shown(got.ad, got.org, got.show, ask.place, ask, userId, got.photo) });
    });
    app.post<{ Params: { id: string }; Body: { did?: unknown; step?: unknown; of?: unknown } }>('/v1/ads/shows/:id', async (req, reply) => {
      const userId = await requireUser(db, ctx.now(), req, reply);
      if (!userId) return reply;
      const did = req.body?.did;
      if (did === 'watched' && isId(req.params.id, 'adShow')) return (await countWatched(ctx, userId, req.params.id)) ? reply.send({ ok: true }) : none(reply) ?? reply;
      if (did === 'played' && isId(req.params.id, 'adShow')) return (await countPlayed(ctx, userId, req.params.id, req.body?.step as number)) ? reply.send({ ok: true }) : none(reply) ?? reply;
      if ((did !== 'seen' && did !== 'tap') || !isId(req.params.id, 'adShow')) return fail(reply, 'invalid', 'This can’t be counted.');
      const a = await countShow(ctx, userId, req.params.id, did, readOf(req.body?.of));
      if (!a) return none(reply) ?? reply;
      return reply.send({ ok: true, ...(did === 'tap' && a.link ? { link: a.link } : {}) });
    });
    // The answer to a poll or question, once; what was answered is only ever a total.
    app.post<{ Params: { id: string }; Body: { answer?: unknown } }>('/v1/ads/shows/:id/answer', async (req, reply) => {
      const userId = await requireUser(db, ctx.now(), req, reply);
      if (!userId) return reply;
      if (!isId(req.params.id, 'adShow') || !(await countAnswer(ctx, userId, req.params.id, req.body?.answer as number))) return none(reply) ?? reply;
      return reply.send({ ok: true });
    });
    // A carousel card's own page, given on the tap like the ad's own, only to the person the ad was shown to.
    app.get<{ Params: { id: string } }>('/v1/ads/shows/:id/cards', async (req, reply) => {
      const userId = await requireUser(db, ctx.now(), req, reply);
      if (!userId || !isId(req.params.id, 'adShow')) return reply.sent ? reply : none(reply) ?? reply;
      const s2 = (await db.query<{ ad_id: string; who: string; key: string | null }>('SELECT s.ad_id, s.who, a.key FROM ad_shows s JOIN ads a ON a.id = s.ad_id WHERE s.id = $1', [req.params.id]))[0];
      if (!s2?.key || whoOf(s2.key, userId) !== s2.who) return none(reply) ?? reply;
      return reply.header('cache-control', 'private, no-store').send({ ok: true, cards: (await cardsOf(db, s2.ad_id)).map((c) => ({ id: c.id, link: c.link })) });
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
      const ad = await adById(db, s.ad_id);
      const country = (await db.query<{ country: string | null }>('SELECT country FROM users WHERE id = $1', [userId]))[0]?.country ?? null;
      // A conversation started: a result of a message ad, paid for when the ad is paid that way.
      await db.transaction(async (tx) => {
        await tx.query('INSERT INTO ad_asks (id, ad_id, org_id, asker_id, words, lang, asked_at, country, last_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $7)', [id, s.ad_id, s.org_id, userId, words, lang, ctx.now().toISOString(), country]);
        if (ad) await countResult(tx, ad, req.params.id, 'messages', ctx.now());
      });
      if (ad?.maker_id) await notify(db, { userId: ad.maker_id, kind: 'ad-asked', subject: `ad:${s.ad_id}`, now: ctx.now() });
      return reply.send({ ok: true, id });
    });
    app.get<{ Params: { id: string } }>('/v1/ads/:id/asks', async (req, reply) => {
      const x = await forAd(req, reply);
      if (!x) return reply;
      const rows = await db.query<{ id: string; words: string; lang: string; answer: string | null; asked_at: string | Date; answered_at: string | Date | null; country: string | null }>('SELECT id, words, lang, answer, asked_at, answered_at, country FROM ad_asks WHERE ad_id = $1 ORDER BY answer IS NULL DESC, coalesce(last_at, asked_at) DESC LIMIT 100', [x.ad.id]);
      const out = await Promise.all(rows.map(async (r) => ({ id: r.id, words: r.words, lang: r.lang, answer: r.answer, country: r.country, askedAt: new Date(r.asked_at).toISOString(), answeredAt: r.answered_at ? new Date(r.answered_at).toISOString() : null, lines: (await lines(r.id)).map((l) => ({ id: l.id, business: l.by_business, words: l.words, at: new Date(l.at).toISOString() })) })));
      return reply.send({ ok: true, asks: out });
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
      await db.query('UPDATE ad_asks SET seen_by_asker = true WHERE id = $1', [req.params.ask]);
      return reply.send({ ok: true, ask: { id: req.params.ask, words: r.words, answer: r.answer, by: r.org, lines: (await lines(req.params.ask)).map((l) => ({ id: l.id, business: l.by_business, words: l.words, at: new Date(l.at).toISOString() })) } });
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
        // Every card, the form's questions and its privacy page are read by the person who approves it.
        const cards = [];
        for (const c of await cardsOf(db, a.id)) {
          const cp = await adPicture(db, a.id, { card: c.id });
          const t = c.thing_kind && c.thing_kind !== 'link' && c.thing_id ? await thingOf(db, c.thing_kind, c.thing_id, ctx.now()) : null;
          cards.push({ id: c.id, headline: c.headline, link: c.link, thing: t ? { kind: c.thing_kind, title: t.title } : null, picture: cp && cp.status !== 'escalated' && cp.status !== 'refused' ? cp.id : null, pictureHeld: cp?.status === 'held' });
        }
        items.push({
          id: a.id, business: a.org, maker: a.maker_id ? (who.get(a.maker_id)?.username ?? null) : null, name: a.name, format: a.format, headline: a.headline, words: a.words, more: [...(a.extra ? [a.extra.kind === 'countdown' ? `Countdown: ${a.extra.label}${a.extra.day ? ` ${a.extra.day}` : ' with the event'}` : [a.extra.question, ...(a.extra.kind === 'poll' ? a.extra.options : [])].join(' · ')] : []), ...a.headlines, ...a.texts, ...a.versions.map((v) => `${v.lang}: ${v.headline}. ${v.words}`), ...a.ready.map((x) => `${x.q} ${x.a}`), ...[a.form_intro, a.form_thanks].filter(Boolean)], photos: takesPhotos(a.format) && !a.video_id ? (await morePhotos(db, a.id)).map((p) => ({ n: p.n, held: p.status === 'held' })) : [], ai: a.ai_picture, rights: a.rights, video: a.video_id, tag: a.tag, reward: a.reward, lang: a.lang, subject: a.subject, searchWords: a.search_words, countriesOut: a.countries_out, towns: a.towns, devices: a.devices, link: a.link, thing: thing ? { kind: a.thing_kind, title: thing.title } : null,
          countries: a.countries, topics: a.topics, checks: a.checks, state: a.state, sentAt: a.sent_at ? new Date(a.sent_at).toISOString() : null, picture: pic && pic.status !== 'escalated' && pic.status !== 'refused' ? pic.id : null, pictureHeld: pic?.status === 'held', reports, canAct: !role, together: a.bring_id ? rows.filter((r) => r.bring_id === a.bring_id && r.state === 'team').length : 0,
          cards, button: a.button, fields: a.fields ?? [], questions: (a.questions ?? []).map((q) => (q.options ? `${q.q} (${q.options.join(', ')})` : q.q)), privacyUrl: a.privacy_url,
        });
      }
      // One ad over several formats: its other formats that wait too can be approved in the same step.
      const steps = await db.query<{ ad_id: string; did: string; reason: string | null; note: string | null; by_id: string | null; at: string | Date }>('SELECT ad_id, did, reason, note, by_id, at FROM ad_decisions ORDER BY id DESC LIMIT 30');
      const by = await people(db, steps.map((s) => s.by_id).filter((x): x is string => !!x), ctx.now());
      return { ok: true, items, running, reasons: REASONS, steps: steps.map((s) => ({ id: s.ad_id, did: s.did, reason: s.reason, note: s.note, by: s.by_id ? (by.get(s.by_id)?.username ?? null) : null, at: new Date(s.at).toISOString() })) };
    }
    app.get('/internal/v1/ads', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, ROLE);
      return staff ? reply.header('cache-control', 'no-store').send(await desk(staff)) : reply;
    });
    app.get<{ Params: { id: string }; Querystring: { n?: string } }>('/internal/v1/ads/:id/picture', async (req, reply) => {
      if (!(await requireStaffRole(ctx, req, reply, ROLE))) return reply;
      const p = await adPicture(db, req.params.id, { n: Number(req.query.n) || 0 });
      return (p && p.status !== 'escalated' ? await sendPicture(ctx, reply, p, 720) : null) ?? none(reply) ?? reply;
    });
    app.get<{ Params: { id: string; card: string } }>('/internal/v1/ads/:id/cards/:card/picture', async (req, reply) => {
      if (!(await requireStaffRole(ctx, req, reply, ROLE))) return reply;
      const p = await adPicture(db, req.params.id, { card: req.params.card });
      return (p && p.status !== 'escalated' ? await sendPicture(ctx, reply, p, 720) : null) ?? none(reply) ?? reply;
    });
    app.get<{ Params: { id: string } }>('/internal/v1/ads/:id/video', async (req, reply) => {
      if (!(await requireStaffRole(ctx, req, reply, ROLE))) return reply;
      const v = (await db.query<{ copies: { main: { key: string; type: string } } }>('SELECT v.copies FROM ads a JOIN video_posts v ON v.id = a.video_id AND (v.owner_id = a.maker_id OR EXISTS (SELECT 1 FROM campaign_video_ads y WHERE y.video_id = v.id AND y.org_id = a.org_id AND y.state = \'yes\')) WHERE a.id = $1 AND v.removed_at IS NULL', [req.params.id]))[0];
      return (v ? await serveStored(req, reply, ctx.files, v.copies.main.key, v.copies.main.type) : null) ?? none(reply) ?? reply;
    });
    app.post<{ Params: { id: string }; Body: { did?: unknown; reason?: unknown; note?: unknown; /** Every waiting format of the same ad. */ together?: unknown } }>('/internal/v1/ads/:id', async (req, reply) => {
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
      // The same words, photo and thing in several formats are read once; every format still passes its own checks.
      const same = req.body?.together === true && a.bring_id ? (await db.query<Ad>(`SELECT ${AD} FROM ads a WHERE a.bring_id = $1 AND a.id <> $2 AND a.state = 'team' ORDER BY a.created_at`, [a.bring_id, a.id])) : [];
      const said = await decide(a);
      if (said) return fail(reply, 'conflict', said);
      let not = 0;
      for (const x of same) if (await decide(x)) not += 1;
      if (a.maker_id) await notify(db, { userId: a.maker_id, kind: 'ad-answered', subject: `ad:${a.id}:${now.getTime()}`, now });
      return reply.send({ ...(await desk(staff)), notDone: not });
      async function decide(a: Ad): Promise<string | null> {
        if (did === 'approve') {
          // The rules a machine is sure of are not a person's to waive.
          const { checks } = await checkAd(ctx, a);
          if (checks.some((c) => c.state === 'fix')) return 'A check says this has to change first. Decline it with the reason.';
          const pic = await adPicture(db, a.id);
          if (pic?.status === 'checking') return 'Its picture is still being checked. Try again in a minute.';
          await db.query("UPDATE profile_photos SET status = 'shown', checked_at = $2 WHERE (live_id = $1 OR live_id IN (SELECT id FROM ad_cards WHERE ad_id = $1)) AND kind = 'ad' AND status = 'held'", [a.id, now.toISOString()]);
          await db.query("UPDATE ads SET state = 'running', checks = $2, reason = NULL, note = NULL, decided_at = $3, learn_at = $3, learn_views = (SELECT coalesce(sum(d.views), 0) FROM ad_days d WHERE d.ad_id = ads.id), link_at = $3 WHERE id = $1", [a.id, JSON.stringify(checks.map((c) => ({ id: c.id, state: 'ok' }))), now.toISOString()]);
        } else await db.query("UPDATE ads SET state = 'declined', reason = $2, note = $3, decided_at = $4 WHERE id = $1", [a.id, reason, note || null, now.toISOString()]);
        await db.query('INSERT INTO ad_decisions (ad_id, did, reason, note, by_id, at) VALUES ($1, $2, $3, $4, $5, $6)', [a.id, did === 'decline' && a.state === 'running' ? 'stop' : did, did === 'decline' ? reason : null, note || null, staff, now.toISOString()]);
        return null;
      }
    });
  };
}
