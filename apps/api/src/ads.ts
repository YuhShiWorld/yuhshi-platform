/**
 * YuhAds behind its screens (registers/ads.v1.json): money a business added, what an ad points at, every check before it
 * runs, which ad a place shows and what that costs, and what the clock does. Nothing about a person is used to choose an
 * ad: only the place, the country, the language and the topic of what is open now.
 */
import { countArea, countChance, dayLeft } from './ad-limits';
import { checkLink } from './check-links';
import { createHmac, randomBytes } from 'node:crypto';
import { accountName, money, newId, type PriceBand } from '@yuhshi/contracts';
import { priceBands } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { ads as R, adFormat, dailyOn, placeCents, takesPhotos, type AdBusy, adMoney, adPlaces, auction, betterOf, creatorPart, evenSplit, formatsAt, houseFor, MILLI, answersOf, type AdExtra, bigChange, cutOf, pairsOf, pickPair, rightsDay, unfairWords, mostCents, offerCents, qualityOf, resultOf, targetKept, targetRoom, scheduleAllows, privateSearch, searchFits, townFits, unitMilli, wordProblems, type AdDevice, type AdCheck, type AdFormat, type AdRight, type AdVersion, type AdGoal, type AdPay, type AdWay, type SinceTarget, type AdPlace, type AdThing } from '@yuhshi/registers/ads';
import { foldForSearch } from '@yuhshi/registers/find';
import { capacityFor } from '@yuhshi/registers/events';
import { fromPrice, priceIn, pricesIn, type Prices } from '@yuhshi/registers/market';
import { labelsForText } from '@yuhshi/scan';
import { bandOf } from './billing-plans';
import { CantGive, onPaid, onPrice, post } from './entitlements';
import { allowedUrl } from './modules/link-previews';
import { notify } from './modules/notifications';
import { removePhoto } from './modules/photos';
import { orgById, roleIn } from './orgs';
import { chargeOf, giveBack } from './refunds';
import type { AppContext } from './server';
import { countBy, countReturns, endHelps, logChange, orderCode } from './ads-results';
import { stoppedBy, stopsFor, wordsIn } from './ads-running';
import { endBusy, runRules } from './ads-rules';
import { featureOnFor } from './switches';

const DAY = 86_400_000;
export type Said = { id: AdCheck; state: 'ok' | 'fix' | 'team'; why?: string; said?: string };
/** Higher amounts of a running ad that wait until the day changes. */
export type Later = { dailyCents?: number; bidCents?: number; targetCents?: number };
export type Ad = {
  id: string; org_id: string | null; maker_id: string | null; name: string; format: AdFormat; thing_kind: AdThing | null; thing_id: string | null; link: string | null; link_host: string | null; link_at: string | Date | null;
  headline: string; words: string; lang: string; subject: string | null; search_words: string[]; countries: string[]; languages: string[]; topics: string[]; pay_by: AdPay; bid_cents: number; daily_cents: number; video_id: string | null; tag: string | null; reward: string;
  starts_on: string | Date; ends_on: string | Date | null; state: 'draft' | 'checking' | 'fix' | 'team' | 'declined' | 'running' | 'ended' | 'gone'; checks: Said[]; reason: string | null; note: string | null; paused: boolean; key: string | null;
  sent_at: string | Date | null; decided_at: string | Date | null; created_at: string | Date;
  /** Facebook's ways, YuhShi's rules (owner, 2026-12-25): its campaign and ad set, where and when, how often, what to avoid, its test, its button and form. */
  campaign_id: string | null; set_id: string | null; places: string[]; days: number[]; hours: number[]; cap: number; avoid: string[]; test_of: string | null; test_keep: boolean; test_won: string | null;
  button: string | null; fields: string[]; questions: AdQuestion[]; privacy_url: string | null;
  /** More on some days, places worth less to it, ready answers, and what a form opens and ends with (registers/ads.v1.json busy, worth, readyAnswers, leads). */
  busy: AdBusy | null; worth: Record<string, number>; ready: Array<{ q: string; a: string }>; form_intro: string; form_thanks: string;
  /** Where and when (registers/ads.v1.json where): countries left out, towns by subject, kinds of device, and the saved choices it uses. */
  countries_out: string[]; towns: string[]; devices: string[]; choice_id: string | null;
  /** The way it pays, its target and what it had when that was set; changes that wait; what a result costs and brings in (registers/ads.v1.json ways, gather, left). */
  bid_way: AdWay; target_cents: number | null; base_milli: string | number; base_units: string | number; base_results: string | number; learn_at: string | Date | null; learn_views: string | number;
  later: Later | null; later_on: string | Date | null; cost_cents: number | null; worth_cents: number | null;
  /** More headlines and texts, other languages, the part of a video, AI, and rights (registers/ads.v1.json moreWords, versions, cut, drafts, rights). */
  headlines: string[]; texts: string[]; versions: AdVersion[]; cut_from: number | null; cut_seconds: number | null; ai_picture: boolean; rights: AdRight[]; rights_until: string | Date | null; /** A poll, question or countdown (registers/ads.v1.json extra). */ extra: AdExtra | null;
  /** A code for the business's own shop, and how often the business says it was used (registers/ads.v1.json results.offer). */ offer: string | null; offer_count: number | null; offer_on: string | Date | null;
  /** One ad over several formats (registers/ads.v1.json bring): the campaign its formats share. */ bring_id: string | null;
  /** Practice, finished by someone who makes ads, and a page that didn't open (registers/ads.v1.json running). */ practice: boolean; practice_at: string | Date | null; ready_at: string | Date | null; link_fails: number;
};
/** A form's own question; with ready answers to choose from where the business gave some. */
export type AdQuestion = { id: string; q: string; options?: string[] };
export type Card = { id: string; ad_id: string; n: number; headline: string; thing_kind: AdThing | null; thing_id: string | null; link: string | null };
export const cardsOf = async (db: Db, adId: string): Promise<Card[]> => db.query<Card>('SELECT id, ad_id, n, headline, thing_kind, thing_id, link FROM ad_cards WHERE ad_id = $1 ORDER BY n', [adId]);
const UNITS: Record<AdPay, string> = { views: 'views', clicks: 'clicks', done: 'done', leads: 'leads', messages: 'messages' };
/** Everything an ad has had, in the units it pays for and in its goal's results. */
export async function totalsOf(db: Db, a: Pick<Ad, 'id' | 'pay_by' | 'campaign_id'>): Promise<SinceTarget & { goal: AdGoal }> {
  const goal = ((a.campaign_id ? (await db.query<{ goal: AdGoal }>('SELECT goal FROM ad_campaigns WHERE id = $1', [a.campaign_id]))[0]?.goal : null) ?? 'traffic') as AdGoal;
  const r = (await db.query<{ milli: string | number; units: string | number; results: string | number }>(`SELECT coalesce(sum(milli), 0) AS milli, coalesce(sum(${UNITS[a.pay_by]}), 0) AS units, coalesce(sum(${resultOf(goal)}), 0) AS results FROM ad_days WHERE ad_id = $1`, [a.id]))[0]!;
  return { goal, milli: Number(r.milli), units: Number(r.units), results: Number(r.results) };
}
const sinceTarget = async (db: Db, a: Ad) => {
  const t = await totalsOf(db, a);
  return { goal: t.goal, milli: t.milli - Number(a.base_milli), units: t.units - Number(a.base_units), results: Math.max(0, t.results - Number(a.base_results)) };
};
/** The price each ad offers now: as written, or moved by itself towards its target (registers/ads.v1.json ways). */
async function withOffers<T extends Ad>(db: Db, rows: T[]): Promise<T[]> {
  return Promise.all(rows.map(async (a) => {
    if (a.bid_way !== 'target') return a;
    const s = await sinceTarget(db, a);
    return { ...a, bid_cents: offerCents({ way: a.bid_way, pay: a.pay_by, goal: s.goal, bidCents: a.bid_cents, targetCents: a.target_cents }, s) };
  }));
}
/** Where a target is for the very thing that is paid for, what is taken never brings the average over it. The ad's row is locked by whoever asks. */
async function keepTarget(tx: Db, a: Ad, milli: number): Promise<number> {
  if (!milli || a.bid_way !== 'target' || !a.target_cents) return milli;
  const s = await sinceTarget(tx, a);
  return targetKept(a.pay_by, s.goal) ? Math.max(0, Math.min(milli, targetRoom(a.pay_by, a.target_cents, s))) : milli;
}
/** Amounts that waited are applied when the day has changed, all at once (registers/ads.v1.json gather). */
export async function applyLater(ctx: AppContext): Promise<number> {
  const now = ctx.now();
  const rows = await ctx.db.query<Ad>(`SELECT ${AD} FROM ads a WHERE a.later IS NOT NULL AND a.later_on < $1::date AND a.state <> 'gone' LIMIT 500`, [now.toISOString().slice(0, 10)]);
  for (const a of rows) {
    const daily = a.later!.dailyCents ?? a.daily_cents;
    const target = a.later!.targetCents ?? a.target_cents;
    const bid = a.bid_way === 'most' ? mostCents(a.pay_by, daily) : (a.later!.bidCents ?? a.bid_cents);
    const big = bigChange(a.daily_cents, daily) || (a.bid_way === 'cap' && bigChange(a.bid_cents, bid)) || (a.target_cents !== null && target !== null && bigChange(a.target_cents, target));
    const t = target !== a.target_cents ? await totalsOf(ctx.db, a) : null;
    // Only if nobody changed it in the meantime.
    await ctx.db.query('UPDATE ads SET daily_cents = $2, bid_cents = $3, target_cents = $4, later = NULL, later_on = NULL, learn_at = CASE WHEN $5 THEN $6::timestamptz ELSE learn_at END, learn_views = CASE WHEN $5 THEN (SELECT coalesce(sum(d.views), 0) FROM ad_days d WHERE d.ad_id = ads.id) ELSE learn_views END, base_milli = coalesce($7, base_milli), base_units = coalesce($8, base_units), base_results = coalesce($9, base_results) WHERE id = $1 AND later = $10::jsonb',
      [a.id, daily, bid, target, big, now.toISOString(), t?.milli ?? null, t?.units ?? null, t?.results ?? null, JSON.stringify(a.later)]);
    await logChange(ctx.db, a.id, ['amount'], now);
  }
  return rows.length;
}
export const dayOf = (d: string | Date): string => (typeof d === 'string' ? d.slice(0, 10) : d.toISOString().slice(0, 10));
/** Dates are read as words, so no clock's own zone moves them by a day. */
export const AD = 'a.*, a.rights_until::text AS rights_until, a.starts_on::text AS starts_on, a.ends_on::text AS ends_on, a.offer_on::text AS offer_on';
export const adById = async (db: Db, id: string): Promise<Ad | null> => (await db.query<Ad>(`SELECT ${AD} FROM ads a WHERE a.id = $1 AND a.state <> 'gone'`, [id]))[0] ?? null;

// ---- Money a business added ----

onPrice('ads', async (ctx, id, buyerId) => {
  const m = adMoney(id);
  const org = m && (await orgById(ctx.db, m.orgId));
  const role = org && (await roleIn(ctx.db, org.id, buyerId));
  if (!m || !org || (role !== 'owner' && role !== 'admin')) return { refuse: 'This isn’t available.', code: 'notFound' };
  return { title: `YuhAds, ${org.name}`, amountMinor: m.cents, details: { orgId: org.id, cents: m.cents } };
});
onPaid('ads', async ({ tx, order }) => {
  const d = order.details as { orgId: string; cents: number };
  if (!(await tx.query('SELECT 1 FROM orgs WHERE id = $1 FOR UPDATE', [d.orgId])).length) throw new CantGive('The business was closed while this was being paid.', 'gone');
  await tx.query('INSERT INTO ad_money (order_id, org_id, user_id, paid_cents, left_milli, at) VALUES ($1, $2, $3, $4, $5, $6)', [order.orderId, d.orgId, order.userId, d.cents, d.cents * MILLI, order.paidAt.toISOString()]);
  // Not YuhShi's income until an ad was really seen.
  await post(tx, `${order.orderId}:ads-kept`, order.orderId, [
    { account: accountName('yuhshi', 'sales-ads'), amount: money(order.amountMinor, order.currency) },
    { account: accountName('yuhshi', 'ads-unused'), amount: money(-order.amountMinor, order.currency) },
  ], order.paidAt);
});

export async function moneyOf(db: Db, orgId: string, now: Date): Promise<{ leftMilli: number; backCents: number }> {
  const r = (await db.query<{ n: string | number; back: string | number }>(
    `SELECT coalesce(sum(left_milli), 0) AS n, coalesce(sum(left_milli / ${MILLI}) FILTER (WHERE at > $2), 0) AS back FROM ad_money WHERE org_id = $1`,
    [orgId, new Date(now.getTime() - R.money.backDays * DAY).toISOString()],
  ))[0]!;
  return { leftMilli: Number(r.n), backCents: Math.floor(Number(r.back)) };
}

type Lot = { order_id: string; paid_cents: number; left_milli: string | number; posted_cents: number; amount_minor: number; currency: string; charge_minor: number | string | null; charge_currency: string | null };
const ledgerUsed = async (tx: Db, l: Pick<Lot, 'order_id' | 'paid_cents' | 'left_milli' | 'posted_cents'>, now: Date): Promise<number> => {
  const used = l.paid_cents - Math.ceil(Number(l.left_milli) / MILLI);
  const more = used - l.posted_cents;
  if (more <= 0) return l.posted_cents;
  await post(tx, `${l.order_id}:ads-used-${used}`, l.order_id, [
    { account: accountName('yuhshi', 'ads-unused'), amount: money(more, 'USD') },
    { account: accountName('yuhshi', 'ads'), amount: money(-more, 'USD') },
  ], now);
  await tx.query('UPDATE ad_money SET posted_cents = $2 WHERE order_id = $1', [l.order_id, used]);
  return used;
};
/** Unused money starts on its way back, each payment the way it came. Returns the payments to ask the partner about. */
export async function startBack(tx: Db, orgId: string, now: Date): Promise<string[]> {
  const lots = await tx.query<Lot>(
    `SELECT m.order_id, m.paid_cents, m.left_milli, m.posted_cents, o.amount_minor, o.currency, o.charge_minor, o.charge_currency FROM ad_money m JOIN pay_orders o ON o.id = m.order_id
      WHERE m.org_id = $1 AND m.left_milli >= ${MILLI} AND m.at > $2 AND o.status = 'paid' ORDER BY m.at FOR UPDATE OF m`,
    [orgId, new Date(now.getTime() - R.money.backDays * DAY).toISOString()],
  );
  for (const l of lots) {
    // Whole cents go back; a started cent counts as used.
    const cents = Math.floor(Number(l.left_milli) / MILLI);
    await ledgerUsed(tx, { ...l, left_milli: cents * MILLI }, now);
    const paid = chargeOf(l);
    const back = cents === l.paid_cents ? paid.minor : Math.floor((paid.minor * cents) / l.paid_cents);
    await tx.query('UPDATE ad_money SET left_milli = 0, back_cents = $2 WHERE order_id = $1', [l.order_id, cents]);
    await tx.query("UPDATE pay_orders SET status = 'refunding', back_minor = $2, back_currency = $3, back_usd_minor = $4 WHERE id = $1", [l.order_id, back, paid.currency, cents]);
    await tx.query('UPDATE pay_owned SET removed_at = $2 WHERE order_id = $1 AND removed_at IS NULL', [l.order_id, now.toISOString()]);
    await post(tx, `${l.order_id}:ads-back`, l.order_id, [
      { account: accountName('yuhshi', 'ads-unused'), amount: money(cents, 'USD') },
      { account: accountName('yuhshi', 'to-give-back'), amount: money(-cents, 'USD') },
    ], now);
  }
  return lots.map((l) => l.order_id);
}
export async function giveBackUnused(ctx: AppContext, orgId: string): Promise<number> {
  const going = await ctx.db.transaction((tx) => startBack(tx, orgId, ctx.now()));
  // A partner that doesn't answer now is asked again by the clock.
  for (const id of going) await giveBack(ctx, id).catch(() => undefined);
  return going.length;
}

/** A business closes, or the person who made these ads leaves: they stop at once and are cleared by the clock. */
export async function dropAds(tx: Db, of: { orgId: string } | { makerId: string }, now: Date): Promise<void> {
  if ('orgId' in of) await startBack(tx, of.orgId, now);
  // Gone ads let go of their campaign first, so the business's campaigns can go with it.
  await tx.query(`UPDATE ads SET state = 'gone', key = NULL, updated_at = $2${'orgId' in of ? ', campaign_id = NULL, set_id = NULL' : ''} WHERE ${'orgId' in of ? 'org_id' : 'maker_id'} = $1`, ['orgId' in of ? of.orgId : of.makerId, now.toISOString()]);
}

// ---- What an ad opens ----

/** Whose it is and whether everyone can open it now. */
export async function thingOf(db: Db, kind: AdThing, id: string, now: Date): Promise<{ owner: string; title: string; live: boolean } | null> {
  const at = now.toISOString();
  const sql: Record<Exclude<AdThing, 'link' | 'video' | 'shop' | 'form' | 'talk'>, string> = {
    listing: "SELECT owner_id AS owner, coalesce(live->>'title', title) AS title, (live IS NOT NULL AND paused_at IS NULL AND taken_down_at IS NULL AND state <> 'removed') AS live FROM market_listings WHERE id = $1 AND $2::text IS NOT NULL",
    event: "SELECT host_id AS owner, title, (audience = 'public' AND space_id IS NULL AND cancelled_at IS NULL AND ended_at IS NULL AND starts_at + minutes * interval '1 minute' > $2::timestamptz) AS live FROM yuh_events WHERE id = $1",
    lesson: "SELECT owner_id AS owner, coalesce(title, '') AS title, (status = 'posted' AND visibility = 'everyone') AS live FROM video_posts WHERE id = $1 AND format = 'lessons' AND $2::text IS NOT NULL",
    course: "SELECT teacher_id AS owner, title, (status = 'open' AND deleted_at IS NULL AND audience = 'everyone') AS live FROM learn_courses WHERE id = $1 AND $2::text IS NOT NULL",
    experience: "SELECT host_id AS owner, title, (closed_at IS NULL AND audience = 'public') AS live FROM explore_experiences WHERE id = $1 AND $2::text IS NOT NULL",
    // A YuhStore app and a YuhWork service (owner, 2026-12-24): listed, not paused, never switched off by the safety team.
    app: "SELECT owner_id AS owner, coalesce(live->>'name', name) AS title, (live IS NOT NULL AND state = 'listed' AND paused_at IS NULL AND off_at IS NULL) AS live FROM store_apps WHERE id = $1 AND $2::text IS NOT NULL",
    service: "SELECT owner_id AS owner, coalesce(live->>'title', title) AS title, (live IS NOT NULL AND state = 'listed' AND paused_at IS NULL AND taken_down_at IS NULL) AS live FROM work_services WHERE id = $1 AND $2::text IS NOT NULL",
  };
  if (kind === 'link' || kind === 'form' || kind === 'talk') return null;
  if (kind === 'video') return (await db.query<{ owner: string; title: string; live: boolean }>("SELECT owner_id AS owner, coalesce(title, description, '') AS title, (status = 'posted' AND visibility = 'everyone' AND deleted_at IS NULL AND removed_at IS NULL AND format <> 'lessons') AS live FROM video_posts WHERE id = $1", [id]))[0] ?? null;
  // A shop is everything its maker sells in YuhMarket: live while one of them is.
  if (kind === 'shop') return (await db.query<{ owner: string; title: string; live: boolean }>("SELECT u.id AS owner, coalesce(u.display_name, '') AS title, EXISTS (SELECT 1 FROM market_listings l WHERE l.owner_id = u.id AND l.live IS NOT NULL AND l.paused_at IS NULL AND l.taken_down_at IS NULL AND l.state <> 'removed') AS live FROM users u WHERE u.id = $1", [id]))[0] ?? null;
  return (await db.query<{ owner: string; title: string; live: boolean }>(sql[kind as keyof typeof sql], [id, at]))[0] ?? null;
}

/** Whether there is nothing left to take of it now: a full event, or an experience with no open time. Read when it is shown, never kept. */
export async function soldOut(db: Db, kind: AdThing | null, id: string | null, now: Date): Promise<boolean> {
  if (kind === 'event') {
    const e = (await db.query<{ extras: boolean; n: string | number }>('SELECT e.extras, (SELECT count(*) FROM yuh_event_people p WHERE p.event_id = e.id AND p.going_at IS NOT NULL) AS n FROM yuh_events e WHERE e.id = $1', [id]))[0];
    return !!e && Number(e.n) >= capacityFor(e.extras);
  }
  if (kind === 'experience') {
    const t = await db.query<{ left: string | number }>("SELECT x.group_size - (SELECT count(*) FROM explore_people p WHERE p.session_id = s.id AND p.booked_at IS NOT NULL AND p.removed_at IS NULL AND p.user_id <> x.host_id) AS left FROM explore_sessions s JOIN explore_experiences x ON x.id = s.experience_id WHERE x.id = $1 AND s.cancelled_at IS NULL AND s.ended_at IS NULL AND s.starts_at > $2", [id, now.toISOString()]);
    return t.length > 0 && t.every((x) => Number(x.left) <= 0);
  }
  return false;
}
/** What it costs now for someone in this country, in US cents: 0 when free, null where a price isn't one number. Read when it is shown. */
export async function priceNow(db: Db, kind: AdThing | null, id: string | null, country: string | null): Promise<number | null> {
  const band = bandOf(country);
  if (kind === 'listing') {
    const l = (await db.query<{ live: { prices?: Prices } | null }>('SELECT live FROM market_listings WHERE id = $1', [id]))[0]?.live;
    return l?.prices ? (l.prices.free ? 0 : fromPrice(pricesIn(l.prices, band))) : null;
  }
  const sql = kind === 'event' ? 'SELECT price_cents FROM yuh_events WHERE id = $1' : kind === 'course' ? 'SELECT price_cents FROM learn_courses WHERE id = $1' : kind === 'experience' ? 'SELECT price_cents FROM explore_experiences WHERE id = $1' : null;
  if (!sql) return null;
  const r = (await db.query<{ price_cents: number | null }>(sql, [id]))[0];
  return r ? (r.price_cents ? priceIn(r.price_cents, band) : 0) : null;
}
/** The cards that can be had now, each with its price now; the others leave the ad until they can (registers/ads.v1.json follow). */
export async function cardsNow(db: Db, adId: string, now: Date, country: string | null): Promise<Array<Card & { title: string | null; priceCents: number | null }>> {
  const all = await Promise.all((await cardsOf(db, adId)).map(async (c) => {
    if (!c.thing_kind || c.thing_kind === 'link' || !c.thing_id) return { ...c, title: null, priceCents: null };
    const t = await thingOf(db, c.thing_kind, c.thing_id, now);
    return t?.live && !(await soldOut(db, c.thing_kind, c.thing_id, now)) ? { ...c, title: t.title, priceCents: await priceNow(db, c.thing_kind, c.thing_id, country) } : null;
  }));
  return all.filter((c) => c !== null);
}

/** The moving picture of an ad: the maker's own posted video, watched by everyone, short enough and in the format's shape. */
export async function videoOf(db: Db, a: Pick<Ad, 'format' | 'maker_id'> & { org_id?: string | null; cut_from?: number | null; cut_seconds?: number | null }, id: string, now: Date): Promise<{ id: string; title: string; seconds: number; live: boolean; copies: { main: { bytes: number }; small?: { bytes: number } | null }; aspect: number; /** The whole video's length, and where the part it plays begins. */ whole: number; from: number; /** Whose it is, when a creator lent it (registers/ads.v1.json creators). */ creator: { id: string; username: string | null; brand: string } | null } | null> {
  const v = (await db.query<{ owner_id: string; title: string; seconds: number; width: number; height: number; live: boolean; copies: { main: { bytes: number }; small?: { bytes: number } | null } }>(
    "SELECT owner_id, coalesce(title, description, '') AS title, seconds, width, height, copies, (status = 'posted' AND visibility = 'everyone' AND deleted_at IS NULL AND removed_at IS NULL AND format = 'glints') AS live FROM video_posts WHERE id = $1", [id]))[0];
  if (!v) return null;
  let creator: { id: string; username: string | null; brand: string } | null = null;
  if (v.owner_id !== a.maker_id) {
    // A creator's video, only while their yes to this business lasts.
    const y = a.org_id ? (await db.query<{ username: string | null; brand: string }>("SELECT (SELECT name FROM usernames WHERE owner_id = y.creator_id AND status = 'current') AS username, c.brand FROM campaign_video_ads y JOIN campaign_videos c ON c.video_id = y.video_id WHERE y.video_id = $1 AND y.org_id = $2 AND y.creator_id = $3 AND y.state = 'yes' AND y.until >= $4::date", [id, a.org_id, v.owner_id, rightsDay(now)]))[0] : undefined;
    if (!y) return null;
    creator = { id: v.owner_id, ...y };
  }
  const aspect = v.width / v.height;
  const any = adFormat(a.format).anyShape;
  // A longer one plays a part of it (registers/ads.v1.json cut).
  const cut = cutOf(v.seconds, a.cut_from ?? null, a.cut_seconds ?? null);
  const long = cut?.seconds ?? v.seconds;
  const fits = long >= R.video.minSeconds && long < R.video.maxSeconds + 1 && v.seconds < R.cut.longest + 1 && (any ? true : a.format === 'glint' || a.format === 'yarn' ? aspect < 1 : aspect >= R.video.upright);
  return { id, title: v.title, seconds: long, live: v.live && fits, copies: v.copies, aspect, whole: v.seconds, from: cut?.from ?? 0, creator };
}

const PASSWORD = /<input\b[^>]*\btype\s*=\s*["']?password/i;
/** Opens the web page an ad points at, as a visitor's browser would, and says what is wrong with it. */
export async function landing(ctx: AppContext, url: string): Promise<{ host: string; why: null | 'blocked' | 'notSafe' | 'closed' | 'password' }> {
  let at = allowedUrl(url);
  const host = (u: string) => new URL(u).hostname.replace(/^www\./, '');
  if (!at) return { host: '', why: 'blocked' };
  for (let hop = 0; hop < 4; hop++) {
    if (!at.startsWith('https:')) return { host: host(at), why: 'notSafe' };
    const res = await ctx.pageFetch(at, { maxBytes: 1_048_576, accept: 'text/html,application/xhtml+xml', timeoutMs: 6000, userAgent: 'YuhShiAds/1.0 (+https://yuhshi.com/ads)' }).catch(() => null);
    if (!res) return { host: host(at), why: 'closed' };
    if (res.status >= 300 && res.status < 400 && res.location) {
      const next = allowedUrl(new URL(res.location, at).href);
      if (!next) return { host: host(at), why: 'blocked' };
      at = next;
      continue;
    }
    if (res.status < 200 || res.status >= 300 || !/html/i.test(res.type)) return { host: host(at), why: 'closed' };
    if (PASSWORD.test(Buffer.from(res.bytes).toString('utf8'))) return { host: host(at), why: 'password' };
    // YuhCheck has the last word on the site itself, like on every address that leaves YuhShi.
    return { host: host(at), why: (await checkLink(ctx, at)).result === 'blocked' ? 'blocked' : null };
  }
  return { host: host(at), why: 'closed' };
}

// ---- Every check before an ad runs ----

/** An ad's picture: of one shape (one photo is every shape), or of one card; the newest, else the ad's first. */
export const adPicture = async (db: Db, adId: string, o: { shape?: string | null; card?: string | null; /** Which of its photos (registers/ads.v1.json photos). */ n?: number } = {}) =>
  (await db.query<{ id: string; user_id: string; status: string; file_key: string | null; sizes: string | null; shape: string | null }>(
    `SELECT p.id, p.user_id, p.status, p.file_key, p.sizes, x.shape FROM profile_photos p LEFT JOIN ad_pictures x ON x.photo_id = p.id
      WHERE p.live_id = $1 AND p.kind = 'ad' AND coalesce(x.n, 0) = $3 ORDER BY (x.shape IS NOT DISTINCT FROM $2::text) DESC, p.created_at DESC, p.id DESC LIMIT 1`,
    [o.card ?? adId, o.shape ?? null, o.n ?? 0]))[0] ?? null;
/** The photos of an ad after its first, each with where it stands: shown once every shape of it passed. */
export const morePhotos = async (db: Db, adId: string): Promise<Array<{ n: number; id: string; status: 'shown' | 'waits' | 'held' }>> =>
  (await db.query<{ n: number; id: string; checking: boolean; held: boolean; shown: boolean }>(
    `SELECT x.n, max(p.id) AS id, bool_or(p.status = 'checking') AS checking, bool_or(p.status IN ('held', 'escalated')) AS held, bool_and(p.status = 'shown') AS shown
       FROM ad_pictures x JOIN profile_photos p ON p.id = x.photo_id WHERE x.ad_id = $1 AND x.card_id IS NULL AND x.n > 0 AND p.status <> 'refused' GROUP BY x.n ORDER BY x.n`, [adId]))
    .map((r) => ({ n: r.n, id: r.id, status: r.shown ? 'shown' : r.held ? 'held' : 'waits' }));

/** What is missing before an ad can be checked at all: the step it is on. */
export type Missing = 'thing' | 'headline' | 'words' | 'picture' | 'video' | 'subject' | 'searchWords' | 'tag' | 'reward' | 'cards' | 'items' | 'photos' | 'form' | 'privacy';
export function missing(a: Ad, pictured: boolean, cards: Array<Pick<Card, 'headline' | 'thing_kind' | 'thing_id' | 'link'> & { pictured: boolean }> = []): Missing[] {
  const f = adFormat(a.format);
  const own = cards.length;
  return [
    ...(f.cards && (own < f.cards.min || cards.some((c) => !c.pictured || !c.headline || !(c.link || c.thing_id))) ? (['cards'] as const) : []),
    ...(f.items && own < f.items.min ? (['items'] as const) : []),
    ...(f.photos && (own < f.photos.min || cards.some((c) => !c.pictured)) ? (['photos'] as const) : []),
    ...(f.form && !a.fields.length && !a.questions.length ? (['form'] as const) : []),
    ...(f.form && !a.privacy_url ? (['privacy'] as const) : []),
    ...(f.things.length && !f.form && a.format !== 'message' && !(f.cards && own) && (!a.thing_kind || (a.thing_kind === 'link' ? !a.link : !a.thing_id)) ? (['thing'] as const) : []),
    ...(f.headline && !a.headline ? (['headline'] as const) : []),
    ...(f.text && !a.words ? (['words'] as const) : []),
    ...(f.video === 'needed' ? (a.video_id ? [] : (['video'] as const)) : f.headline && !f.cards && !f.photos && !pictured && !a.video_id ? (['picture'] as const) : []),
    ...(f.tag && !a.tag ? (['tag'] as const) : []),
    ...(f.reward && !a.reward ? (['reward'] as const) : []),
    ...(a.subject ? [] : (['subject'] as const)),
    ...(f.searchWords && !a.search_words.length ? (['searchWords'] as const) : []),
  ];
}

export async function checkAd(ctx: AppContext, a: Ad): Promise<{ checks: Said[]; host: string | null; waiting: boolean }> {
  const { db } = ctx;
  const f = adFormat(a.format);
  const thing = a.thing_kind && a.thing_kind !== 'link' && a.thing_id ? await thingOf(db, a.thing_kind, a.thing_id, ctx.now()) : null;
  const cards = await cardsOf(db, a.id);
  const titles = await Promise.all(cards.map(async (c) => (c.thing_kind && c.thing_kind !== 'link' && c.thing_id ? ((await thingOf(db, c.thing_kind, c.thing_id, ctx.now()))?.title ?? null) : null)));
  const text = wordsIn(a, cards, [f.headline ? null : thing?.title]);
  // A word or a product that was taken out of every ad (registers/ads.v1.json running.stops).
  const out = stoppedBy(await stopsFor(db, a.org_id), a, cards, [text, thing?.title, ...titles].filter(Boolean).join('\n'));
  // Every card's own page and thing, and the privacy page of a lead form, are checked like the ad's own.
  const cardPages = await Promise.all([...new Set([...cards.map((c) => c.link).filter((x): x is string => !!x), ...(a.privacy_url ? [a.privacy_url] : [])])].map((u) => landing(ctx, u)));
  const cardThings = await Promise.all(cards.filter((c) => c.thing_kind && c.thing_kind !== 'link' && c.thing_id).map((c) => thingOf(db, c.thing_kind!, c.thing_id!, ctx.now())));
  const pic = f.headline && f.video !== 'needed' && !a.video_id ? await adPicture(db, a.id) : null;
  const more = pic ? await morePhotos(db, a.id) : [];
  const moving = a.video_id ? await videoOf(db, a, a.video_id, ctx.now()) : null;
  const found = wordProblems(text);
  // Every pair of headline and text is read together, as people would (registers/ads.v1.json moreWords).
  for (const p of f.headline ? pairsOf([a.headline, ...a.headlines], [a.words, ...a.texts]) : []) {
    const x = wordProblems(p.text);
    for (const k of ['scams', 'claims', 'notAllowed'] as const) found[k] ??= x[k];
  }
  const unfair = unfairWords(text);
  // Nobody is asked about their health, faith, politics and the like, even as totals.
  const intimate = a.extra && a.extra.kind !== 'countdown' ? privateSearch([a.extra.question, ...(a.extra.kind === 'poll' ? a.extra.options : [])].join(' ')) : null;
  const labels = labelsForText(text);
  const one = (id: AdCheck, ...x: Array<Omit<Said, 'id'> | false | null>): Said => ({ id, ...(x.find((y): y is Omit<Said, 'id'> => !!y && y.state === 'fix') ?? x.find((y): y is Omit<Said, 'id'> => !!y) ?? { state: 'ok' }) });
  const before = Number((await db.query<{ n: string | number }>("SELECT count(*) AS n FROM ad_decisions d JOIN ads a ON a.id = d.ad_id WHERE a.org_id = $1 AND d.did = 'approve'", [a.org_id]))[0]?.n ?? 0);
  const page = a.thing_kind === 'link' && a.link ? await landing(ctx, a.link) : null;
  const known = page?.host ? (await db.query("SELECT 1 FROM ads a JOIN ad_decisions d ON d.ad_id = a.id AND d.did = 'approve' WHERE a.org_id = $1 AND a.link_host = $2 LIMIT 1", [a.org_id, page.host])).length > 0 : false;
  const knownHosts = new Set((await db.query<{ host: string }>("SELECT DISTINCT a.link_host AS host FROM ads a JOIN ad_decisions d ON d.ad_id = a.id AND d.did = 'approve' WHERE a.org_id = $1 AND a.link_host IS NOT NULL", [a.org_id])).map((r) => r.host));
  const newCardPage = cardPages.some((x) => x.host && !knownHosts.has(x.host));
  const closed: string[] = [];
  for (const c of a.countries) if (!a.countries_out.includes(c) && !(await featureOnFor(ctx, 'yuhads', c))) closed.push(c);
  const checks: Said[] = [
    one('words',
      /yuh\s*shi|cruxomni/i.test(text) && { state: 'fix', why: 'brand' },
      pic?.status === 'refused' && { state: 'fix', why: 'picture' },
      (pic?.status === 'held' || pic?.status === 'escalated' || more.some((p) => p.status === 'held')) && { state: 'team', why: 'picture' },
      [a.lang, ...a.versions.map((v) => v.lang)].some((l) => !(R.phrases.languages as string[]).includes(l)) && { state: 'team', why: 'language' },
      a.ai_picture && !!a.thing_kind && a.thing_kind !== 'link' && { state: 'team', why: 'aiPicture' }),
    one('label'),
    one('sizes', !!a.video_id && !moving?.live && { state: 'fix', why: 'video' }, !!a.rights_until && String(a.rights_until) < rightsDay(ctx.now()) && { state: 'fix', why: 'rights' }),
    one('scams', !!found.scams && { state: 'fix', why: 'scam', said: found.scams }, labels.includes('payment-details') && { state: 'fix', why: 'payment' }, labels.includes('contact-details') && { state: 'fix', why: 'contact' }),
    one('landing',
      page?.why ? { state: 'fix', why: page.why } : null,
      cardPages.find((x) => x.why) ? { state: 'fix', why: cardPages.find((x) => x.why)!.why! } : null,
      f.things.length > 0 && !!a.thing_kind && a.thing_kind !== 'link' && a.thing_kind !== 'form' && a.thing_kind !== 'talk' && (!thing || !thing.live) && { state: 'fix', why: 'gone' },
      a.thing_kind !== 'link' && !!thing && thing.owner !== a.maker_id && { state: 'fix', why: 'notYours' },
      cardThings.some((t) => !t || !t.live) && { state: 'fix', why: 'gone' },
      cardThings.some((t) => t && t.owner !== a.maker_id) && { state: 'fix', why: 'notYours' },
      !!page && !known && { state: 'team', why: 'newPage' },
      newCardPage && { state: 'team', why: 'newPage' }),
    one('claims', !!out && { state: 'fix', why: out.org_id ? 'takenOut' : 'takenOutByUs', ...(out.word !== null ? { said: out.word } : {}) }, !!found.notAllowed && { state: 'fix', why: 'notAllowed', said: found.notAllowed }, !!found.claims && { state: 'fix', why: 'claim', said: found.claims }, !!unfair && { state: 'fix', why: 'unfair', said: unfair }, !!intimate && { state: 'fix', why: 'askPrivate', said: intimate }, a.subject === 'other' && { state: 'team', why: 'other' }, !!f.reward && { state: 'team', why: 'reward' }),
    one('countries', closed.length > 0 && { state: 'fix', why: 'closed', said: closed.join(',') }),
    one('audience', before === 0 && { state: 'team', why: 'first' }),
  ];
  return { checks, host: page?.host || null, waiting: pic?.status === 'checking' || more.some((p) => p.status === 'waits') };
}

/** Checks an ad that was sent and moves it on: it runs, needs changes, or waits for a person. */
export async function settleAd(ctx: AppContext, a: Ad): Promise<void> {
  const now = ctx.now();
  const { checks, host, waiting } = await checkAd(ctx, a);
  if (a.practice) {
    // Practice: the same checks, but nobody at YuhShi is asked and it never runs; what a person would look at is said.
    const wrong = checks.some((c) => c.state === 'fix');
    await ctx.db.query("UPDATE ads SET state = $2, checks = $3, practice_at = $4 WHERE id = $1 AND state = 'checking'", [a.id, wrong ? 'fix' : waiting ? 'checking' : 'draft', JSON.stringify(checks), wrong || waiting ? null : now.toISOString()]);
    return;
  }
  const state = checks.some((c) => c.state === 'fix') ? 'fix' : waiting ? 'checking' : checks.some((c) => c.state === 'team') ? 'team' : 'running';
  const r = await ctx.db.query("UPDATE ads SET state = $2, checks = $3, link_host = $4, link_at = $5, decided_at = CASE WHEN $2 = 'running' THEN $5::timestamptz ELSE decided_at END, learn_at = CASE WHEN $2 = 'running' THEN $5::timestamptz ELSE learn_at END, learn_views = CASE WHEN $2 = 'running' THEN (SELECT coalesce(sum(d.views), 0) FROM ad_days d WHERE d.ad_id = ads.id) ELSE learn_views END WHERE id = $1 AND state = 'checking' AND updated_at = $6 RETURNING id", [a.id, state, JSON.stringify(checks), host, now.toISOString(), new Date((a as unknown as { updated_at: string | Date }).updated_at).toISOString()]);
  // Said only when the clock found out; someone who has just sent it is looking at the answer.
  if (r.length && a.sent_at && now.getTime() - new Date(a.sent_at).getTime() > 60_000 && state !== 'checking' && state !== 'team' && a.maker_id) await notify(ctx.db, { userId: a.maker_id, kind: 'ad-answered', subject: `ad:${a.id}:${now.getTime()}`, now });
}

// ---- Which ad a place shows ----

export const whoCode = (key: string, userId: string) => createHmac('sha256', key).update(userId).digest('hex').slice(0, 32);
export const newKey = () => randomBytes(24).toString('hex');
export type Asked = {
  place: AdPlace; country: string | null; topic: string | null; query: string | null; lang: string; /** A YuhSpace feed: which space, whose owner must have switched ads on. */ space?: string | null;
  /** The hour and day by the person's own device clock (0 is Sunday), for ad sets that run only then. */ hour?: number | null; weekday?: number | null;
  /** Phone, tablet or computer. */ device?: AdDevice | null; /** The title of what the ad stands beside, for ads about a town; compared and not kept. */ near?: string | null;
  /** In-stream: the long video the ad comes in, whose creator switched ads on and earns their share. */ video?: string | null;
};

export async function pickAd(ctx: AppContext, userId: string, ask: Asked): Promise<{ show: string; ad: Ad; org: string; photo: number } | null> {
  const could = await mayShow(ctx, userId, ask);
  if (!could) return null;
  const got = await choose(ctx, userId, ask, could);
  // Counted for the area alone, whether an ad came or not (registers/ads.v1.json areas).
  await countArea(ctx.db, ask.place, ctx.now(), !!got);
  await countChance(ctx.db, ask.place, ctx.now(), { country: ask.place === 'country' ? ask.country : could.country, language: ask.lang, topic: ask.topic ?? could.host?.topic ?? null, device: ask.device ?? null, hour: ask.hour === null || ask.hour === undefined ? null : String(ask.hour) });
  return got;
}
type Could = { country: string | null; host: { owner: string; topic: string | null } | null };
/** Whether an ad may show to this person in this place at all; null when it never may. */
async function mayShow(ctx: AppContext, userId: string, ask: Asked): Promise<Could | null> {
  const { db } = ctx;
  const now = ctx.now();
  const u = (await db.query<{ plan: string; country: string | null; created_at: string | Date }>('SELECT pass_plan AS plan, country, created_at FROM users WHERE id = $1', [userId]))[0];
  if (!u || u.plan !== 'free' || now.getTime() - new Date(u.created_at).getTime() < R.newMemberDays * DAY) return null;
  if (!(await featureOnFor(ctx, 'yuhads', u.country))) return null;
  // Health, faith, politics and other private subjects: a search about one shows no ad and isn't counted by it.
  if (ask.query && privateSearch(ask.query)) return null;
  // A YuhSpace feed has ads only when its owner switched them on (off by default).
  if (ask.place === 'space' && !(ask.space && (await db.query('SELECT 1 FROM yuh_spaces WHERE id = $1 AND ads_on', [ask.space])).length)) return null;
  // In-stream: only in a long video its creator switched ads on for, never a YuhLesson, never their own business's ad.
  let host: { owner: string; topic: string | null } | null = null;
  if (ask.place === 'instream') {
    host = ask.video ? ((await db.query<{ owner: string; topic: string | null }>("SELECT owner_id AS owner, topic FROM video_posts WHERE id = $1 AND ads_in AND status = 'posted' AND visibility = 'everyone' AND format <> 'lessons' AND seconds >= $2 AND deleted_at IS NULL AND removed_at IS NULL", [ask.video, R.places.instream.minSeconds]))[0] ?? null) : null;
    if (!host || host.owner === userId) return null;
  }
  return { country: u.country, host };
}
async function choose(ctx: AppContext, userId: string, ask: Asked, { country, host }: Could): Promise<{ show: string; ad: Ad; org: string; photo: number } | null> {
  const { db } = ctx;
  const now = ctx.now();
  const today = dayOf(now);
  const u = { country };
  const where = ask.place === 'country' ? ask.country : u.country;
  const share = priceBands[bandOf(u.country) as PriceBand];
  type Row = Ad & { org: string; views: string | number; clicks: string | number; today: string | number; left: string | number; hides: string | number; reports: string | number; views_today: string | number; camp_daily: number | null; camp_today: string | number; camp_paused: boolean | null; camp_total: number | null; camp_used: string | number; never: string[] };
  let rows = await db.query<Row>(
    `SELECT ${AD}, o.name AS org, coalesce(d.views, 0) AS views, coalesce(d.clicks, 0) AS clicks, coalesce(d.today, 0) AS today, coalesce(m.n, 0) AS left, coalesce(d.views_today, 0) AS views_today,
            c.daily_cents AS camp_daily, c.paused AS camp_paused, coalesce(ct.n, 0) AS camp_today, c.total_cents AS camp_total, coalesce(cu.n, 0) AS camp_used, coalesce(e.avoid, '{}') AS never,
            (SELECT count(*) FROM hidden_items h WHERE h.subject_kind = 'ad' AND h.subject_id = a.id) AS hides,
            (SELECT count(DISTINCT r.reporter_id) FROM reports r WHERE r.subject_kind = 'ad' AND r.subject_id = a.id) AS reports
       FROM ads a JOIN orgs o ON o.id = a.org_id
       LEFT JOIN LATERAL (SELECT sum(views) AS views, sum(clicks) AS clicks, sum(milli) FILTER (WHERE day = $4::date) AS today, sum(views) FILTER (WHERE day = $4::date) AS views_today FROM ad_days WHERE ad_id = a.id) d ON true
       LEFT JOIN LATERAL (SELECT sum(left_milli) AS n FROM ad_money WHERE org_id = a.org_id) m ON true
       LEFT JOIN ad_campaigns c ON c.id = a.campaign_id
       LEFT JOIN LATERAL (SELECT sum(x.milli) AS n FROM ad_days x JOIN ads y ON y.id = x.ad_id WHERE y.campaign_id = a.campaign_id AND x.day = $4::date) ct ON c.daily_cents IS NOT NULL
       LEFT JOIN LATERAL (SELECT sum(x.milli) AS n FROM ad_days x JOIN ads y ON y.id = x.ad_id WHERE y.campaign_id = a.campaign_id) cu ON c.total_cents IS NOT NULL
       LEFT JOIN ad_always e ON e.org_id = a.org_id
      WHERE a.state = 'running' AND NOT a.paused AND NOT coalesce(c.paused, false) AND a.format = ANY($1) AND (a.countries = '{}' OR $2::text = ANY(a.countries)) AND (a.countries_out = '{}' OR ($2::text IS NOT NULL AND NOT $2::text = ANY(a.countries_out))) AND (a.languages = '{}' OR $3 = ANY(a.languages))
        AND (a.devices = '{}' OR $8::text = ANY(a.devices)) AND (a.topics = '{}' OR $5::text = ANY(a.topics)) AND a.starts_on <= $4::date AND (a.ends_on IS NULL OR a.ends_on >= $4::date) AND (a.rights_until IS NULL OR a.rights_until >= $9::date)
        AND (a.places = '{}' OR $7 = ANY(a.places)) AND ($5::text IS NULL OR NOT lower($5::text) IN (SELECT lower(v) FROM unnest(a.avoid) v)) AND NOT $7 = ANY(a.avoid) AND (coalesce(cardinality(e.countries_out), 0) = 0 OR ($2::text IS NOT NULL AND NOT $2::text = ANY(e.countries_out))) AND (a.test_won IS NULL OR a.test_won = a.id OR NOT a.test_keep)
        AND NOT a.practice AND NOT EXISTS (SELECT 1 FROM ad_holds z WHERE z.org_id = a.org_id)
        AND NOT EXISTS (SELECT 1 FROM ad_helps e WHERE e.org_id = a.org_id AND e.ended_at IS NULL AND e.to_at > $10::timestamptz AND e.thing_kind = a.thing_kind AND e.thing_id = a.thing_id AND ($11::text IS NULL OR $11 = ANY(e.out)))
        AND NOT EXISTS (SELECT 1 FROM org_people p WHERE p.org_id = a.org_id AND p.user_id = $6)
        AND NOT EXISTS (SELECT 1 FROM hidden_items h WHERE h.user_id = $6 AND h.subject_kind = 'ad' AND (h.subject_id = a.id OR (a.bring_id IS NOT NULL AND h.subject_id IN (SELECT y.id FROM ads y WHERE y.bring_id = a.bring_id))))
        AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = $6 AND b.blocked_id IN (a.maker_id, o.owner_id)) OR (b.blocked_id = $6 AND b.blocker_id IN (a.maker_id, o.owner_id)))
      ORDER BY random() LIMIT 300`,
    [formatsAt(ask.place), where, ask.lang, today, ask.topic ?? host?.topic ?? null, userId, ask.place, ask.device ?? null, rightsDay(now), now.toISOString(), u.country],
  );
  rows = await withOffers(db, rows);
  // What the business said for every ad: places and YuhTopics its ads are never in.
  const topic = (ask.topic ?? host?.topic ?? null)?.toLowerCase();
  rows = rows.filter((r) => !r.never.some((x) => x === ask.place || x.toLowerCase() === topic));
  // A place that is worth less to the business: it offers less there.
  rows = rows.map((r) => (r.pay_by === 'done' ? r : { ...r, bid_cents: placeCents(r.pay_by, r.bid_cents, r.worth, ask.place) }));
  // An ad about a town shows only beside something whose title names it, or while someone searches for it.
  rows = rows.filter((r) => !r.towns?.length || townFits(ask.near ?? null, r.towns) || townFits(ask.query, r.towns));
  // The days and hours an ad set runs, by the person's own clock; a campaign's shared budget for the day.
  rows = rows.filter((r) => scheduleAllows(r.days ?? [], r.hours ?? [], ask.weekday ?? null, ask.hour ?? null));
  if (host) {
    // A creator never earns from their own business's ads.
    const theirs = new Set((await db.query<{ org_id: string }>('SELECT org_id FROM org_people WHERE user_id = $1', [host.owner])).map((r) => r.org_id));
    rows = rows.filter((r) => r.maker_id !== host!.owner && !theirs.has(r.org_id!));
  }
  // A search ad shows only for what is searched for now; the words are used here and not kept.
  if (ask.place === 'search' || ask.query) rows = rows.filter((r) => r.format !== 'search' || (!!ask.query && searchFits(ask.query, r.search_words)));
  else rows = rows.filter((r) => r.format !== 'search');
  // While someone searches YuhMarket, a promoted listing has to be about it too: its title has a word that starts so.
  if (ask.query) {
    const q = foldForSearch(ask.query).split(/[^\p{L}\p{N}]+/u).filter((x) => x.length > 2);
    rows = rows.filter((r) => r.format === 'search' || foldForSearch(r.headline).split(/[^\p{L}\p{N}]+/u).some((x) => q.some((y) => x.startsWith(y))));
  }
  rows = rows.filter((r) => r.key && Number(r.left) >= unitMilli(r.pay_by, r.bid_cents, share) && Number(r.today) + unitMilli(r.pay_by, r.bid_cents, share) <= dailyOn(r.daily_cents, r.busy, today) * MILLI && (r.camp_total === null || Number(r.camp_used) + unitMilli(r.pay_by, r.bid_cents, share) <= r.camp_total * MILLI) && (r.camp_daily === null || Number(r.camp_today) + unitMilli(r.pay_by, r.bid_cents, share) <= r.camp_daily * MILLI));
  // A business that wants a second person for a big daily amount: all its ads together stop at what was agreed.
  const agreed = await dayLeft(db, rows.map((r) => r.org_id!), today);
  rows = rows.filter((r) => (agreed.get(r.org_id!) ?? Infinity) >= unitMilli(r.pay_by, r.bid_cents, share));
  // One ad over several formats never bids against itself: in one place it is there once, as its own card where it has one.
  rows = [...rows].sort((a, b) => Number(!!adFormat(b.format).own) - Number(!!adFormat(a.format).own)).filter((r, i, all) => !r.bring_id || all.findIndex((x) => x.bring_id === r.bring_id) === i);
  // An A/B test: each version reaches half of the people (registers/ads.v1.json abTest).
  rows = evenSplit(rows.map((r) => ({ ...r, testOf: r.test_of, viewsToday: Number(r.views_today) })));
  if (!rows.length) return null;
  const codes = rows.map((r) => whoCode(r.key!, userId));
  // How often one person sees an ad in a day: its own limit, never above the register's.
  const seenToday = new Map((await db.query<{ ad_id: string; n: number }>('SELECT r.ad_id, r.n FROM ad_reach r JOIN unnest($1::text[], $2::text[]) x (ad_id, who) ON x.ad_id = r.ad_id AND x.who = r.who WHERE r.day = $3::date', [rows.map((r) => r.id), codes, today])).map((r) => [r.ad_id, r.n]));
  // For one ad over several formats, every format it was seen in counts together (they share the ad's own code).
  const groups = rows.filter((r) => r.bring_id);
  const together = new Map(groups.length ? (await db.query<{ bring_id: string; n: string | number }>('SELECT y.bring_id, sum(r.n) AS n FROM ad_reach r JOIN ads y ON y.id = r.ad_id JOIN unnest($1::text[], $2::text[]) x (bring, who) ON x.bring = y.bring_id AND x.who = r.who WHERE r.day = $3::date GROUP BY y.bring_id', [groups.map((r) => r.bring_id), groups.map((r) => whoCode(r.key!, userId)), today])).map((r) => [r.bring_id, Number(r.n)] as const) : []);
  const often = new Set(rows.filter((r) => ((r.bring_id ? together.get(r.bring_id) : seenToday.get(r.id)) ?? 0) >= Math.min(R.limits.perPersonADay, Math.max(R.cap.min, r.cap ?? R.limits.perPersonADay))).map((r) => r.id));
  // Phrase of the day: one business per country a day; the first that showed it there today keeps it.
  if (ask.place === 'today') {
    const held = (await db.query<{ ad_id: string }>("SELECT ad_id FROM ad_today WHERE country = $1 AND day = $2::date", [where ?? '', today]))[0]?.ad_id;
    if (held) rows = rows.filter((r) => r.id === held);
  }
  // Better ads cost less: the fewer people hide and report one, the more it is worth (registers/ads.v1.json quality).
  let left = rows.filter((r) => r.format === 'mission' || !often.has(r.id)).map((r) => ({ row: r, id: r.id, org: r.org_id, pay: r.pay_by, cents: r.bid_cents, views: Number(r.views), clicks: Number(r.clicks), quality: qualityOf(Number(r.views), Number(r.hides), Number(r.reports)) }));
  while (left.length) {
    const won = auction(left, share, Math.random())!;
    const a = won.ad.row;
    // What it opens was taken down, sold out of view or ended: the ad ends by itself.
    const moving = a.video_id ? await videoOf(db, a, a.video_id, now) : null;
    if ((a.thing_kind && a.thing_kind !== 'link' && a.thing_kind !== 'form' && a.thing_kind !== 'talk' && !(await thingOf(db, a.thing_kind, a.thing_id!, now))?.live) || (a.video_id && !moving?.live)) {
      const lent = a.video_id && !moving ? (await db.query('SELECT 1 FROM campaign_video_ads WHERE video_id = $1 AND org_id = $2', [a.video_id, a.org_id])).length > 0 : false;
      await db.query("UPDATE ads SET state = 'ended', reason = $2 WHERE id = $1 AND state = 'running'", [a.id, lent ? 'yes' : 'gone']);
      left = left.filter((x) => x !== won.ad);
      continue;
    }
    // A creator's video never comes to someone they are in a block with.
    if (moving?.creator && (await db.query('SELECT 1 FROM blocks WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $2 AND blocked_id = $1)', [userId, moving.creator.id])).length) {
      left = left.filter((x) => x !== won.ad);
      continue;
    }
    // Sold out for now, or too few of its cards can be had: it waits, and comes back by itself (registers/ads.v1.json follow).
    const spec = adFormat(a.format);
    if ((await soldOut(db, a.thing_kind, a.thing_id, now)) || ((spec.cards || spec.items) && (await cardsNow(db, a.id, now, u.country)).length < R.follow.least)) {
      left = left.filter((x) => x !== won.ad);
      continue;
    }
    const { pair, ad: said } = await wordsFor(db, a, ask.lang);
    const photo = await photoFor(db, a);
    const show = newId('adShow', now.getTime());
    await db.query('INSERT INTO ad_shows (id, ad_id, who, pay_by, milli, at, place, host_video, creator_id, pair, photo) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)', [show, a.id, whoCode(a.key!, userId), a.pay_by, won.milli, now.toISOString(), ask.place, host ? ask.video : null, host?.owner ?? null, pair, photo]);
    if (ask.place === 'today') await db.query('INSERT INTO ad_today (country, day, ad_id) VALUES ($1, $2::date, $3) ON CONFLICT DO NOTHING', [where ?? '', today, a.id]);
    return { show, ad: said, org: a.org, photo: photo ?? 0 };
  }
  return null;
}
/** The words this screen shows: the reader's language where the business wrote it, else one of the pairs (registers/ads.v1.json versions, moreWords). */
async function wordsFor<T extends Ad>(db: Db, a: T, lang: string): Promise<{ pair: number | null; ad: T }> {
  if (!adFormat(a.format).headline) return { pair: null, ad: a };
  const own = lang === a.lang ? undefined : a.versions.find((v) => v.lang === lang);
  if (own) return { pair: null, ad: { ...a, lang: own.lang, headline: own.headline, words: own.words } };
  const [heads, texts] = [[a.headline, ...a.headlines], [a.words, ...a.texts]];
  const all = pairsOf(heads, texts);
  if (all.length < 2) return { pair: null, ad: a };
  const had = await db.query<{ pair: number; views: string | number; clicks: string | number }>('SELECT pair, sum(views) AS views, sum(clicks) AS clicks FROM ad_pair_days WHERE ad_id = $1 GROUP BY pair', [a.id]);
  const pair = pickPair(all.length, had.map((x) => ({ pair: x.pair, views: Number(x.views), clicks: Number(x.clicks) })), Math.random(), Math.random());
  return { pair, ad: { ...a, headline: heads[all[pair]!.h]!, words: texts[all[pair]!.t] ?? '' } };
}

/** Which of an ad's photos this screen shows; null where it has one (registers/ads.v1.json photos). */
async function photoFor(db: Db, a: Ad): Promise<number | null> {
  if (!takesPhotos(a.format) || a.video_id) return null;
  const all = [0, ...(await morePhotos(db, a.id)).filter((p) => p.status === 'shown').map((p) => p.n)];
  if (all.length < 2) return null;
  const had = await db.query<{ photo: number; views: string | number; clicks: string | number }>('SELECT photo, sum(views) AS views, sum(clicks) AS clicks FROM ad_photo_days WHERE ad_id = $1 GROUP BY photo', [a.id]);
  return all[pickPair(all.length, had.filter((x) => all.includes(x.photo)).map((x) => ({ pair: all.indexOf(x.photo), views: Number(x.views), clicks: Number(x.clicks) })), Math.random(), Math.random())]!;
}

/**
 * YuhLetter's one sponsor block (registers/ads.v1.json places.letter): chosen once for an issue, a country and a
 * language, by the topics the issue carries, never by anything about a reader. Each issue sent with it counts as one
 * view and is paid for at the country's price level; nothing is known of whether it was opened.
 */
export type Sponsor = { id: string; org: string; headline: string; words: string; lang: string; link: string | null; eventId: string | null };
export async function letterSponsor(ctx: AppContext, o: { country: string | null; lang: string }): Promise<Sponsor | null> {
  const { db } = ctx;
  const now = ctx.now();
  const today = dayOf(now);
  if (!(await featureOnFor(ctx, 'yuhads', o.country))) return null;
  const share = priceBands[bandOf(o.country) as PriceBand];
  type Row = Ad & { org: string; views: string | number; clicks: string | number; today: string | number; left: string | number; camp_daily: number | null; camp_total: number | null; camp_today: string | number; camp_used: string | number };
  const rows = (await withOffers(db, await db.query<Row>(
    `SELECT ${AD}, o.name AS org, coalesce(d.views, 0) AS views, coalesce(d.clicks, 0) AS clicks, coalesce(d.today, 0) AS today, coalesce(m.n, 0) AS left, c.daily_cents AS camp_daily, c.total_cents AS camp_total, coalesce(cu.today, 0) AS camp_today, coalesce(cu.used, 0) AS camp_used
       FROM ads a JOIN orgs o ON o.id = a.org_id
       LEFT JOIN ad_campaigns c ON c.id = a.campaign_id
       LEFT JOIN ad_always w ON w.org_id = a.org_id
       LEFT JOIN LATERAL (SELECT sum(x.milli) AS used, sum(x.milli) FILTER (WHERE x.day = $3::date) AS today FROM ad_days x JOIN ads y ON y.id = x.ad_id WHERE y.campaign_id = a.campaign_id) cu ON true
       LEFT JOIN LATERAL (SELECT sum(views) AS views, sum(clicks) AS clicks, sum(milli) FILTER (WHERE day = $3::date) AS today FROM ad_days WHERE ad_id = a.id) d ON true
       LEFT JOIN LATERAL (SELECT sum(left_milli) AS n FROM ad_money WHERE org_id = a.org_id) m ON true
      WHERE a.state = 'running' AND NOT a.paused AND NOT coalesce(c.paused, false) AND NOT 'letter' = ANY(coalesce(w.avoid, '{}')) AND (coalesce(cardinality(w.countries_out), 0) = 0 OR ($1::text IS NOT NULL AND NOT $1::text = ANY(w.countries_out))) AND a.format = 'letter' AND (a.countries = '{}' OR $1::text = ANY(a.countries)) AND (a.countries_out = '{}' OR ($1::text IS NOT NULL AND NOT $1::text = ANY(a.countries_out))) AND (a.languages = '{}' OR $2 = ANY(a.languages))
        AND a.starts_on <= $3::date AND (a.ends_on IS NULL OR a.ends_on >= $3::date) AND (a.rights_until IS NULL OR a.rights_until >= $4::date) AND NOT EXISTS (SELECT 1 FROM ad_holds z WHERE z.org_id = a.org_id)
        AND NOT EXISTS (SELECT 1 FROM ad_helps e WHERE e.org_id = a.org_id AND e.ended_at IS NULL AND e.to_at > $5::timestamptz AND e.thing_kind = a.thing_kind AND e.thing_id = a.thing_id AND ($1::text IS NULL OR $1 = ANY(e.out))) LIMIT 100`,
    [o.country, o.lang, today, rightsDay(now), now.toISOString()],
  ))).filter((r) => {
    const one = unitMilli('views', r.bid_cents, share);
    return Number(r.left) >= one && Number(r.today) + one <= dailyOn(r.daily_cents, r.busy, today) * MILLI && (r.camp_daily === null || Number(r.camp_today) + one <= r.camp_daily * MILLI) && (r.camp_total === null || Number(r.camp_used) + one <= r.camp_total * MILLI);
  });
  const won = auction(rows.map((r) => ({ row: r, id: r.id, org: r.org_id, pay: 'views' as const, cents: r.bid_cents, views: Number(r.views), clicks: Number(r.clicks) })), share, Math.random());
  if (!won) return null;
  const a = won.ad.row;
  return { id: a.id, org: a.org, headline: a.headline, words: a.words, lang: a.lang, link: a.thing_kind === 'link' ? a.link : null, eventId: a.thing_kind === 'event' ? a.thing_id : null };
}
/** One issue went out with the sponsor block: one view, paid for; with the money or the day used up, it stays free for them. */
export async function letterSent(ctx: AppContext, adId: string, country: string | null): Promise<void> {
  const now = ctx.now();
  const today = dayOf(now);
  await ctx.db.transaction(async (tx) => {
    const a = (await tx.query<Ad>(`SELECT ${AD} FROM ads a WHERE a.id = $1 FOR UPDATE`, [adId]))[0];
    if (!a) return;
    const offer = (await withOffers(tx, [a]))[0]!.bid_cents;
    const took = await takeMoney(tx, a, await keepTarget(tx, a, unitMilli('views', offer, priceBands[bandOf(country) as PriceBand])), today, now);
    await tx.query('INSERT INTO ad_days (ad_id, day, views, milli) VALUES ($1, $2, 1, $3) ON CONFLICT (ad_id, day) DO UPDATE SET views = ad_days.views + 1, milli = ad_days.milli + $3', [adId, today, took]);
  });
}

/**
 * YuhShi's own card for a list place with no paid ad (registers/ads.v1.json house): only where an ad could have shown,
 * to the same people, never between matches or sets. It says "From YuhShi" and is never paid for.
 */
export async function houseCard(ctx: AppContext, userId: string, place: AdPlace): Promise<string | null> {
  const now = ctx.now();
  const u = (await ctx.db.query<{ plan: string; created_at: string | Date }>('SELECT pass_plan AS plan, created_at FROM users WHERE id = $1', [userId]))[0];
  if (!u || u.plan !== 'free' || now.getTime() - new Date(u.created_at).getTime() < R.newMemberDays * DAY) return null;
  return houseFor(place, Math.floor(now.getTime() / DAY));
}

/**
 * Results without tracking (registers/ads.v1.json results): a sale inside YuhShi of what an ad opens, by someone who
 * tapped it in the last salesDays, found by the ad's own code and added to its day as a number only.
 */
export const SALE_KIND: Partial<Record<AdThing, string>> = { listing: 'listing', course: 'course', app: 'app', event: 'ticket', experience: 'ticket' };
export async function countSales(ctx: AppContext): Promise<number> {
  const { db } = ctx;
  const now = ctx.now();
  const since = new Date(now.getTime() - R.results.salesDays * DAY).toISOString();
  type Tap = { id: string; ad_id: string; who: string; tapped_at: string | Date; thing_kind: AdThing; thing_id: string; key: string | null };
  const taps = await db.query<Tap>(
    `SELECT s.id, s.ad_id, s.who, s.tapped_at, a.thing_kind, a.thing_id, a.key FROM ad_shows s JOIN ads a ON a.id = s.ad_id
      WHERE s.tapped_at IS NOT NULL AND s.tapped_at > $1 AND NOT s.counted_sale AND a.thing_kind IS NOT NULL AND a.thing_kind <> 'link' ORDER BY s.tapped_at LIMIT 500`,
    [since],
  );
  let n = 0;
  for (const t of taps) {
    const kind = SALE_KIND[t.thing_kind];
    if (!kind || !t.key) continue;
    const at = new Date(t.tapped_at).toISOString();
    const buyers = await db.query<{ id: string; user_id: string; seller_minor: number; currency: string }>("SELECT id, user_id, seller_minor, currency FROM pay_orders WHERE kind = $1 AND item_id = $2 AND status = 'paid' AND paid_at > $3 AND paid_at < $4 ORDER BY paid_at", [kind, t.thing_id, at, new Date(new Date(at).getTime() + R.results.salesDays * DAY).toISOString()]);
    // Someone who tapped twice bought once: each order counts one time for an ad.
    for (const sale of buyers.filter((b) => whoCode(t.key!, b.user_id) === t.who)) {
      // What the seller really gets of it, for What is left; only the owner sees it, as a total.
      const got = sale.currency === 'USD' ? sale.seller_minor : 0;
      const counted = await db.transaction(async (tx) => {
        if (!(await tx.query("INSERT INTO ad_counted (ad_id, kind, code, thing_kind, thing_id, day) VALUES ($1, 'sale', $2, $3, $4, $5::date) ON CONFLICT DO NOTHING RETURNING code", [t.ad_id, orderCode(t.key!, sale.id), t.thing_kind, t.thing_id, dayOf(now)])).length) return false;
        await tx.query('UPDATE ad_shows SET counted_sale = true WHERE id = $1', [t.id]);
        await tx.query('INSERT INTO ad_days (ad_id, day, sales, sales_cents) VALUES ($1, $2::date, 1, $3) ON CONFLICT (ad_id, day) DO UPDATE SET sales = ad_days.sales + 1, sales_cents = ad_days.sales_cents + $3', [t.ad_id, dayOf(now), got]);
        return true;
      });
      if (!counted) continue;
      n += 1;
      break;
    }
  }
  return n;
}

/** Places people took, free or paid, at the event, experience or course an ad opens, by someone who tapped it in the last salesDays (the goals for event and course places). */
export const PLACES: Partial<Record<AdThing, string>> = {
  event: 'SELECT user_id FROM yuh_event_people WHERE event_id = $1 AND removed_at IS NULL AND going_at > $2 AND going_at < $3',
  experience: 'SELECT p.user_id FROM explore_people p JOIN explore_sessions s ON s.id = p.session_id WHERE s.experience_id = $1 AND p.removed_at IS NULL AND p.booked_at > $2 AND p.booked_at < $3',
  course: 'SELECT user_id FROM learn_enrolments WHERE course_id = $1 AND at > $2 AND at < $3',
};
export async function countPlaces(ctx: AppContext): Promise<number> {
  const { db } = ctx;
  const since = new Date(ctx.now().getTime() - R.results.salesDays * DAY).toISOString();
  let n = 0;
  for (const t of await db.query<{ id: string; ad_id: string; who: string; tapped_at: string | Date; thing_kind: AdThing; thing_id: string; key: string | null }>("SELECT s.id, s.ad_id, s.who, s.tapped_at, a.thing_kind, a.thing_id, a.key FROM ad_shows s JOIN ads a ON a.id = s.ad_id WHERE s.tapped_at > $1 AND NOT s.counted_place AND a.thing_kind IN ('event', 'experience', 'course') ORDER BY s.tapped_at LIMIT 500", [since])) {
    if (!t.key) continue;
    const at = new Date(t.tapped_at).toISOString();
    const who = await db.query<{ user_id: string }>(PLACES[t.thing_kind]!, [t.thing_id, at, new Date(new Date(at).getTime() + R.results.salesDays * DAY).toISOString()]);
    if (!who.some((w) => whoCode(t.key!, w.user_id) === t.who)) continue;
    await db.transaction(async (tx) => {
      // Someone who tapped twice took one place.
      if (!(await tx.query('UPDATE ad_shows SET counted_place = true WHERE ad_id = $1 AND who = $2 AND tapped_at IS NOT NULL AND NOT counted_place RETURNING id', [t.ad_id, t.who])).length) return;
      await tx.query("INSERT INTO ad_counted (ad_id, kind, code, thing_kind, thing_id, day, looked_on) VALUES ($1, 'place', $2, $3, $4, $5::date, $5::date) ON CONFLICT DO NOTHING", [t.ad_id, t.who, t.thing_kind, t.thing_id, dayOf(ctx.now())]);
      await tx.query('INSERT INTO ad_days (ad_id, day, places) VALUES ($1, $2::date, 1) ON CONFLICT (ad_id, day) DO UPDATE SET places = ad_days.places + 1', [t.ad_id, dayOf(ctx.now())]);
      n += 1;
    });
  }
  return n;
}

/** A person answers the poll or question of an ad they were shown: once, free for the business, kept as a total only (registers/ads.v1.json extra). */
export async function countAnswer(ctx: AppContext, userId: string, showId: string, answer: number): Promise<boolean> {
  const now = ctx.now();
  return ctx.db.transaction(async (tx) => {
    const s = (await tx.query<{ ad_id: string; who: string; key: string | null; at: string | Date; extra: AdExtra | null }>('SELECT s.ad_id, s.who, s.at, a.key, a.extra FROM ad_shows s JOIN ads a ON a.id = s.ad_id WHERE s.id = $1', [showId]))[0];
    if (!s?.key || !s.extra || whoCode(s.key, userId) !== s.who || now.getTime() - new Date(s.at).getTime() > R.showMinutes * 60_000 || !Number.isInteger(answer) || answer < 0 || answer >= answersOf(s.extra)) return false;
    if ((await tx.query('INSERT INTO ad_answered (ad_id, who) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING ad_id', [s.ad_id, s.who])).length) await tx.query('INSERT INTO ad_answers (ad_id, answer, n) VALUES ($1, $2, 1) ON CONFLICT (ad_id, answer) DO UPDATE SET n = ad_answers.n + 1', [s.ad_id, answer]);
    return true;
  });
}
/** A creator's yes ended, taken back or its last day over: every ad with the video stops, and whoever made it is told. */
export async function endLentAds(db: Db, now: Date, videoIds: readonly string[]): Promise<number> {
  const rows = videoIds.length ? await db.query<{ id: string; maker_id: string | null }>("UPDATE ads SET state = 'ended', reason = 'yes' WHERE video_id = ANY($1) AND state IN ('running', 'team', 'checking') AND EXISTS (SELECT 1 FROM campaign_video_ads y WHERE y.video_id = ads.video_id AND y.org_id = ads.org_id) RETURNING id, maker_id", [videoIds]) : [];
  for (const a of rows) if (a.maker_id) await notify(db, { userId: a.maker_id, kind: 'ad-answered', subject: `ad:${a.id}:${now.getTime()}`, now });
  return rows.length;
}

/** A video ad played to its end, or for watched.seconds: once for each time it was shown, and never a price of its own. */
export async function countWatched(ctx: AppContext, userId: string, showId: string): Promise<boolean> {
  const now = ctx.now();
  return ctx.db.transaction(async (tx) => {
    const s = (await tx.query<{ ad_id: string; who: string; key: string | null; at: string | Date; video_id: string | null }>('SELECT s.ad_id, s.who, s.at, a.key, a.video_id FROM ad_shows s JOIN ads a ON a.id = s.ad_id WHERE s.id = $1 FOR UPDATE OF s', [showId]))[0];
    if (!s?.key || !s.video_id || whoCode(s.key, userId) !== s.who || now.getTime() - new Date(s.at).getTime() > R.showMinutes * 60_000) return false;
    if (!(await tx.query('UPDATE ad_shows SET watched_at = $2 WHERE id = $1 AND watched_at IS NULL RETURNING id', [showId, now.toISOString()])).length) return true;
    await tx.query('INSERT INTO ad_days (ad_id, day, watched) VALUES ($1, $2::date, 1) ON CONFLICT (ad_id, day) DO UPDATE SET watched = ad_days.watched + 1', [s.ad_id, dayOf(now)]);
    return true;
  });
}

/** How far a video ad really played (registers/ads.v1.json results.video): each step once for each time it was shown, and every step before it. */
export async function countPlayed(ctx: AppContext, userId: string, showId: string, step: number): Promise<boolean> {
  const now = ctx.now();
  if (!Number.isInteger(step) || step < 0 || step >= R.results.video.steps.length) return false;
  return ctx.db.transaction(async (tx) => {
    const s = (await tx.query<{ ad_id: string; who: string; key: string | null; at: string | Date; video_id: string | null; played: number | null }>('SELECT s.ad_id, s.who, s.at, s.played, a.key, a.video_id FROM ad_shows s JOIN ads a ON a.id = s.ad_id WHERE s.id = $1 FOR UPDATE OF s', [showId]))[0];
    if (!s?.key || !s.video_id || whoCode(s.key, userId) !== s.who || now.getTime() - new Date(s.at).getTime() > R.showMinutes * 60_000) return false;
    const from = s.played === null ? 0 : s.played + 1;
    if (step < from) return true;
    const cols = Array.from({ length: step - from + 1 }, (_, i) => `v${from + i}`);
    await tx.query('UPDATE ad_shows SET played = $2 WHERE id = $1', [showId, step]);
    await tx.query(`INSERT INTO ad_days (ad_id, day, ${cols.join(', ')}) VALUES ($1, $2::date, ${cols.map(() => '1').join(', ')}) ON CONFLICT (ad_id, day) DO UPDATE SET ${cols.map((c) => `${c} = ad_days.${c} + 1`).join(', ')}`, [s.ad_id, dayOf(now)]);
    return true;
  });
}

/** YuhStore installs of an app an ad opens, by someone who tapped it in the last salesDays (the Installs goal). */
export async function countInstalls(ctx: AppContext): Promise<number> {
  const { db } = ctx;
  const since = new Date(ctx.now().getTime() - R.results.salesDays * DAY).toISOString();
  let n = 0;
  const taps = await db.query<{ id: string; ad_id: string; who: string; tapped_at: string | Date; thing_id: string; key: string | null }>("SELECT s.id, s.ad_id, s.who, s.tapped_at, a.thing_id, a.key FROM ad_shows s JOIN ads a ON a.id = s.ad_id WHERE s.tapped_at > $1 AND NOT s.counted_sale AND a.thing_kind = 'app' LIMIT 500", [since]);
  for (const t of taps) {
    if (!t.key) continue;
    const at = new Date(t.tapped_at).toISOString();
    const who = await db.query<{ user_id: string }>('SELECT user_id FROM store_installs WHERE app_id = $1 AND added_at > $2 AND added_at < $3', [t.thing_id, at, new Date(new Date(at).getTime() + R.results.salesDays * DAY).toISOString()]);
    if (!who.some((w) => whoCode(t.key!, w.user_id) === t.who)) continue;
    await db.transaction(async (tx) => {
      if (!(await tx.query('UPDATE ad_shows SET counted_sale = true WHERE id = $1 AND NOT counted_sale RETURNING id', [t.id])).length) return;
      await tx.query('INSERT INTO ad_days (ad_id, day, installs) VALUES ($1, $2::date, 1) ON CONFLICT (ad_id, day) DO UPDATE SET installs = ad_days.installs + 1', [t.ad_id, dayOf(ctx.now())]);
    });
    n += 1;
  }
  return n;
}

/** Results of an ad, for its test: taps, leads, conversations, sales and installs. */
const RESULTS = 'coalesce(sum(clicks + leads + messages + sales + installs + done + places), 0)';
/** A/B tests with both versions seen enough: the better one is said, and with Keep the better one the other pauses. */
export async function decideTests(ctx: AppContext): Promise<number> {
  const { db } = ctx;
  let n = 0;
  for (const b of await db.query<{ id: string; test_of: string; test_keep: boolean }>("SELECT id, test_of, test_keep FROM ads WHERE test_of IS NOT NULL AND test_won IS NULL AND state = 'running' LIMIT 100")) {
    const of = async (id: string) => {
      const r = (await db.query<{ views: string | number; results: string | number }>(`SELECT coalesce(sum(views), 0) AS views, ${RESULTS} AS results FROM ad_days WHERE ad_id = $1`, [id]))[0]!;
      return { id, views: Number(r.views), results: Number(r.results) };
    };
    const won = betterOf(await of(b.test_of), await of(b.id));
    if (!won) continue;
    await db.query('UPDATE ads SET test_won = $3 WHERE id IN ($1, $2)', [b.id, b.test_of, won]);
    if (b.test_keep) await db.query('UPDATE ads SET paused = true WHERE id IN ($1, $2) AND id <> $3', [b.id, b.test_of, won]);
    n += 1;
  }
  return n;
}

/** Takes a price from a business's money, oldest first; what was taken, or 0 when the day's most or the money doesn't reach. */
async function takeMoney(tx: Db, a: Ad, milli: number, today: string, now: Date, parts?: Array<{ order: string; milli: number }>): Promise<number> {
  const spent = Number((await tx.query<{ milli: string | number }>('SELECT milli FROM ad_days WHERE ad_id = $1 AND day = $2::date', [a.id, today]))[0]?.milli ?? 0);
  const lots = await tx.query<{ order_id: string; user_id: string; paid_cents: number; left_milli: string | number; told: boolean }>('SELECT order_id, user_id, paid_cents, left_milli, told FROM ad_money WHERE org_id = $1 AND left_milli > 0 ORDER BY at, order_id FOR UPDATE', [a.org_id]);
  const have = lots.reduce((n, l) => n + Number(l.left_milli), 0);
  if (!milli || milli > have || spent + milli > dailyOn(a.daily_cents, a.busy, today) * MILLI || a.state !== 'running') return 0;
  // Spending stopped after a strange sign-in: what is still on a screen uses nothing either.
  if ((await tx.query('SELECT 1 FROM ad_holds WHERE org_id = $1', [a.org_id])).length) return 0;
  // A second person hasn't agreed to more than this a day for the whole business.
  if ((await dayLeft(tx, [a.org_id!], today)).get(a.org_id!)! < milli) return 0;
  // A campaign's daily budget is shared by all its ads.
  if (a.campaign_id) {
    const c = (await tx.query<{ daily: number | null; total: number | null; used: string | number; n: string | number }>('SELECT c.daily_cents AS daily, c.total_cents AS total, coalesce((SELECT sum(x.milli) FROM ad_days x JOIN ads y ON y.id = x.ad_id WHERE c.total_cents IS NOT NULL AND y.campaign_id = c.id), 0) AS used, coalesce((SELECT sum(x.milli) FROM ad_days x JOIN ads y ON y.id = x.ad_id WHERE y.campaign_id = c.id AND x.day = $2::date), 0) AS n FROM ad_campaigns c WHERE c.id = $1', [a.campaign_id, today]))[0];
    if (c?.daily && Number(c.n) + milli > c.daily * MILLI) return 0;
    // Nor does it ever go over what the whole campaign may use.
    if (c?.total && Number(c.used) + milli > c.total * MILLI) return 0;
  }
  let need = milli;
  for (const l of lots) {
    if (!need) break;
    const part = Math.min(need, Number(l.left_milli));
    need -= part;
    parts?.push({ order: l.order_id, milli: part });
    await tx.query('UPDATE ad_money SET left_milli = left_milli - $2 WHERE order_id = $1', [l.order_id, part]);
  }
  const last = lots.at(-1);
  if (last && !last.told && have - milli <= last.paid_cents * MILLI * R.money.nearlyUsed) {
    await tx.query('UPDATE ad_money SET told = true, told_at = $2 WHERE order_id = $1', [last.order_id, now.toISOString()]);
    await notify(tx, { userId: last.user_id, kind: 'ad-money', subject: `ads:${last.order_id}`, now });
  }
  return milli;
}

/**
 * Sponsored missions someone finished since the last look: a YuhGlint or YuhYarn on the mission's own YuhTopic that
 * everyone can watch. Each person counts once, never the business's own people; with the day's most or the money used up,
 * they are counted (and paid for) on a later day.
 */
export async function countMissions(ctx: AppContext): Promise<number> {
  const now = ctx.now();
  const today = dayOf(now);
  let n = 0;
  for (const a of await ctx.db.query<Ad>(`SELECT ${AD} FROM ads a WHERE a.state = 'running' AND a.format = 'mission' AND NOT a.paused AND NOT EXISTS (SELECT 1 FROM ad_campaigns c WHERE c.id = a.campaign_id AND c.paused) AND a.starts_on <= $1::date LIMIT 500`, [today])) {
    const who = await ctx.db.query<{ id: string; country: string | null }>(
      `SELECT DISTINCT u.id, u.country FROM video_posts v JOIN users u ON u.id = v.owner_id
        WHERE lower(v.topic) = lower($1) AND v.format IN ('glints', 'yarns') AND v.status = 'posted' AND v.visibility = 'everyone' AND v.removed_at IS NULL AND v.deleted_at IS NULL AND v.posted_at >= $2 AND v.posted_at < $3
          AND (cardinality($4::text[]) = 0 OR u.country = ANY($4)) AND (cardinality($6::text[]) = 0 OR (u.country IS NOT NULL AND NOT u.country = ANY($6))) AND NOT EXISTS (SELECT 1 FROM org_people p WHERE p.org_id = $5 AND p.user_id = u.id)
        LIMIT 1000`,
      [a.tag, new Date(a.decided_at ?? a.created_at).toISOString(), a.ends_on ? new Date(Date.parse(dayOf(a.ends_on)) + DAY).toISOString() : new Date(now.getTime() + 1000).toISOString(), a.countries, a.org_id, [...a.countries_out, ...((await ctx.db.query<{ countries_out: string[] }>('SELECT countries_out FROM ad_always WHERE org_id = $1', [a.org_id]))[0]?.countries_out ?? [])]]);
    for (const p of who) {
      const price = unitMilli('done', a.bid_cents, priceBands[bandOf(p.country) as PriceBand]);
      const counted = await ctx.db.transaction(async (tx) => {
        const f = (await tx.query<Ad>(`SELECT ${AD} FROM ads a WHERE a.id = $1 FOR UPDATE`, [a.id]))[0];
        if (!f?.key) return false;
        const code = whoCode(f.key, p.id);
        if ((await tx.query('SELECT 1 FROM ad_done WHERE ad_id = $1 AND who = $2', [a.id, code])).length) return false;
        const took = await takeMoney(tx, f, price, today, now);
        if (!took) return false;
        await tx.query('INSERT INTO ad_done (ad_id, who) VALUES ($1, $2)', [a.id, code]);
        await tx.query('INSERT INTO ad_days (ad_id, day, done, milli) VALUES ($1, $2, 1, $3) ON CONFLICT (ad_id, day) DO UPDATE SET done = ad_days.done + 1, milli = ad_days.milli + $3', [a.id, today, took]);
        return true;
      });
      if (counted) n += 1;
    }
  }
  return n;
}

/** A creator's part of a business's payment (`pay_seller_credits.part`), beside a partner's. */
export const INSTREAM_PART = 'instream-';

/** A creator's share of in-stream money, kept by month and by the business's payment it came from (registers/ads.v1.json instream). */
async function earn(tx: Db, creator: string, parts: Array<{ order: string; milli: number }>, now: Date): Promise<void> {
  const month = `${dayOf(now).slice(0, 7)}-01`;
  for (const p of parts) {
    const mine = creatorPart(p.milli);
    if (mine > 0) await tx.query('INSERT INTO ad_earnings (creator_id, order_id, month, milli) VALUES ($1, $2, $3::date, $4) ON CONFLICT (creator_id, order_id, month) DO UPDATE SET milli = ad_earnings.milli + $4', [creator, p.order, month, mine]);
  }
}

/** What a creator earned from one payment becomes theirs in whole cents; what is left of a cent is carried on. In its own transaction. */
async function creditEarned(tx: Db, creator: string, order: string, before: string, now: Date): Promise<number> {
  const rows = await tx.query<{ milli: string | number }>('DELETE FROM ad_earnings WHERE creator_id = $1 AND order_id = $2 AND NOT credited AND month < $3::date RETURNING milli', [creator, order, before]);
  const milli = rows.reduce((n, r) => n + Number(r.milli), 0);
  const cents = Math.floor(milli / MILLI);
  const rest = milli - cents * MILLI;
  if (rest > 0) await tx.query('INSERT INTO ad_earnings (creator_id, order_id, month, milli) VALUES ($1, $2, $3::date, $4) ON CONFLICT (creator_id, order_id, month) DO UPDATE SET milli = ad_earnings.milli + $4', [creator, order, before, rest]);
  if (cents < 1) return 0;
  // Its own part of the payment: an earlier month's part may already be on its way to them.
  const part = `${INSTREAM_PART}${now.getTime()}`;
  await tx.query("INSERT INTO pay_seller_credits (order_id, user_id, part, amount_minor, currency, at) VALUES ($1, $2, $3, $4, 'USD', $5)", [order, creator, part, cents, now.toISOString()]);
  await post(tx, `${order}:${part}:${creator}`, order, [
    { account: accountName('yuhshi', 'ads'), amount: money(cents, 'USD') },
    { account: accountName('user', 'ready', creator), amount: money(-cents, 'USD') },
  ], now);
  return cents;
}

/**
 * On the 1st of each month, what in-stream ads earned creators before it becomes ready in Getting paid: one credit for
 * each business payment it came from. While a bank looks at that payment, it waits.
 */
export async function creditCreators(ctx: AppContext): Promise<number> {
  const now = ctx.now();
  const month = `${dayOf(now).slice(0, 7)}-01`;
  let n = 0;
  for (const e of await ctx.db.query<{ creator_id: string; order_id: string }>('SELECT DISTINCT e.creator_id, e.order_id FROM ad_earnings e JOIN pay_orders o ON o.id = e.order_id WHERE NOT e.credited AND e.month < $1::date AND o.bank_asked_at IS NULL LIMIT 500', [month]))
    if (await ctx.db.transaction((tx) => creditEarned(tx, e.creator_id, e.order_id, month, now))) n += 1;
  return n;
}

/**
 * A bank took a business's payment back. The ads were shown, so what creators earned from it stays theirs, also what was
 * still waiting for the 1st; YuhShi bears it. Returns what stays, by account.
 */
export async function keepEarned(tx: Db, orderId: string, now: Date): Promise<Map<string, number>> {
  for (const e of await tx.query<{ creator_id: string }>('SELECT DISTINCT creator_id FROM ad_earnings WHERE order_id = $1 AND NOT credited', [orderId])) await creditEarned(tx, e.creator_id, orderId, `${new Date(now.getTime() + 32 * DAY).toISOString().slice(0, 7)}-01`, now);
  await tx.query('DELETE FROM ad_earnings WHERE order_id = $1', [orderId]);
  const kept = new Map<string, number>();
  for (const r of await tx.query<{ user_id: string; n: number | string }>('SELECT user_id, sum(amount_minor) AS n FROM pay_seller_credits WHERE order_id = $1 AND part LIKE $2 GROUP BY user_id', [orderId, `${INSTREAM_PART}%`])) kept.set(accountName('user', 'ready', r.user_id), Number(r.n));
  return kept;
}

/**
 * A result paid for once (registers/ads.v1.json): a lead form sent or a conversation started from a show, counted on
 * its day and taken from the money when the ad is paid that way. Each person's once per ad, by the ad's own code.
 */
export async function countResult(tx: Db, a: Ad, showId: string | null, what: 'leads' | 'messages', now: Date): Promise<void> {
  const today = dayOf(now);
  const s = showId ? (await tx.query<{ milli: number; pay_by: AdPay; creator_id: string | null }>('SELECT milli, pay_by, creator_id FROM ad_shows WHERE id = $1', [showId]))[0] : null;
  const parts: Array<{ order: string; milli: number }> = [];
  // One at a time for an ad, so two results at once can't both use the same room under its target.
  if (a.bid_way === 'target') await tx.query('SELECT 1 FROM ads WHERE id = $1 FOR UPDATE', [a.id]);
  const took = a.pay_by === what && s ? await takeMoney(tx, a, await keepTarget(tx, a, s.milli), today, now, parts) : 0;
  await tx.query(`INSERT INTO ad_days (ad_id, day, ${what}, milli) VALUES ($1, $2, 1, $3) ON CONFLICT (ad_id, day) DO UPDATE SET ${what} = ad_days.${what} + 1, milli = ad_days.milli + $3`, [a.id, today, took]);
  if (s?.creator_id) await earn(tx, s.creator_id, parts, now);
}

/** Counts a view or a tap once, and takes its price from the business's money. Free for them when the money or the day is used up. */
export async function countShow(ctx: AppContext, userId: string, showId: string, did: 'seen' | 'tap', of: Partial<Record<'language' | 'topic' | 'device' | 'hour', string | null>> = {}): Promise<Ad | null> {
  const now = ctx.now();
  const today = dayOf(now);
  return ctx.db.transaction(async (tx) => {
    const s = (await tx.query<{ ad_id: string; who: string; pay_by: AdPay; milli: number; at: string | Date; seen_at: unknown; tapped_at: unknown; place: string | null; creator_id: string | null; host_video: string | null; pair: number | null; photo: number | null }>('SELECT * FROM ad_shows WHERE id = $1 FOR UPDATE', [showId]))[0];
    if (!s) return null;
    const a = (await tx.query<Ad>(`SELECT ${AD} FROM ads a WHERE a.id = $1 FOR UPDATE`, [s.ad_id]))[0];
    if (!a?.key || !a.org_id || whoCode(a.key, userId) !== s.who) return null;
    const old = now.getTime() - new Date(s.at).getTime() > R.showMinutes * 60_000;
    const views = s.seen_at || old ? 0 : 1;
    const clicks = did === 'tap' && !s.tapped_at && !old ? 1 : 0;
    if (!views && !clicks) return a;
    await tx.query('UPDATE ad_shows SET seen_at = coalesce(seen_at, $2), tapped_at = CASE WHEN $3 THEN $2 ELSE tapped_at END WHERE id = $1', [showId, now.toISOString(), clicks > 0]);
    const parts: Array<{ order: string; milli: number }> = [];
    const price = s.pay_by === 'views' ? views * s.milli : s.pay_by === 'clicks' ? clicks * s.milli : 0;
    const take = await takeMoney(tx, a, s.pay_by === a.pay_by ? await keepTarget(tx, a, price) : price, today, now, parts);
    await tx.query('INSERT INTO ad_days (ad_id, day, views, clicks, milli) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (ad_id, day) DO UPDATE SET views = ad_days.views + $3, clicks = ad_days.clicks + $4, milli = ad_days.milli + $5', [a.id, today, views, clicks, take]);
    // Results by place, so a business sees where its ad does best.
    if (s.place) await tx.query('INSERT INTO ad_place_days (ad_id, day, place, views, clicks) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (ad_id, day, place) DO UPDATE SET views = ad_place_days.views + $4, clicks = ad_place_days.clicks + $5', [a.id, today, s.place, views, clicks]);
    if (s.pair !== null) await tx.query('INSERT INTO ad_pair_days (ad_id, day, pair, views, clicks) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (ad_id, day, pair) DO UPDATE SET views = ad_pair_days.views + $4, clicks = ad_pair_days.clicks + $5', [a.id, today, s.pair, views, clicks]);
    if (s.photo !== null) await tx.query('INSERT INTO ad_photo_days (ad_id, day, photo, views, clicks) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (ad_id, day, photo) DO UPDATE SET views = ad_photo_days.views + $4, clicks = ad_photo_days.clicks + $5', [a.id, today, s.photo, views, clicks]);
    // In-stream: the creator's share of what this view or tap earned, from each payment it came from.
    if (s.creator_id) await earn(tx, s.creator_id, parts, now);
    await countBy(tx, a.id, s.who, userId, today, { views, clicks }, { ...of, topic: of.topic ?? (s.host_video ? ((await tx.query<{ topic: string | null }>('SELECT topic FROM video_posts WHERE id = $1', [s.host_video]))[0]?.topic ?? null) : null) });
    if (views) await tx.query('INSERT INTO ad_reach (ad_id, who, day, n) VALUES ($1, $2, $3, 1) ON CONFLICT (ad_id, day, who) DO UPDATE SET n = ad_reach.n + 1', [a.id, s.who, today]);
    return a;
  });
}

/** Every five minutes: what was used is written in the ledger, waiting ads are checked again, pages are looked at once a day, and what is old goes. */
export async function sweepAds(ctx: AppContext): Promise<{ checked: number; cleared: number }> {
  const { db } = ctx;
  const now = ctx.now();
  await countMissions(ctx);
  const ago = (days: number) => new Date(now.getTime() - days * DAY).toISOString();
  for (const l of await db.query<{ order_id: string }>(`SELECT order_id FROM ad_money WHERE paid_cents - back_cents - posted_cents > ceil(left_milli / ${MILLI}.0) LIMIT 500`))
    await db.transaction(async (tx) => {
      const x = (await tx.query<Lot & { back_cents: number }>('SELECT order_id, paid_cents, left_milli, posted_cents, back_cents FROM ad_money WHERE order_id = $1 FOR UPDATE', [l.order_id]))[0]!;
      if (!x.back_cents) await ledgerUsed(tx, x, now);
    });
  // Sent but not finished (a picture still in the scan, or a server that stopped half-way).
  const waiting = await db.query<Ad>(`SELECT ${AD} FROM ads a WHERE a.state = 'checking' AND a.sent_at < $1 ORDER BY a.sent_at LIMIT 20`, [new Date(now.getTime() - 60_000).toISOString()]);
  for (const a of waiting) await settleAd(ctx, a);
  // Reported by several people: it stops until a person has looked.
  await db.query(
    `UPDATE ads a SET state = 'team', reason = 'reported', sent_at = $1 WHERE a.state = 'running' AND (SELECT count(DISTINCT r.reporter_id) FROM reports r WHERE r.subject_kind = 'ad' AND (r.subject_id = a.id OR r.subject_id IN (SELECT y.id FROM ads y WHERE y.bring_id = a.bring_id)) AND r.created_at > coalesce(a.decided_at, a.created_at)) >= $2`,
    [now.toISOString(), R.reportsStop],
  );
  await db.query("UPDATE ads SET state = 'ended' WHERE state = 'running' AND ends_on < $1::date", [dayOf(now)]);
  // A creator's yes whose last day is over anywhere on Earth.
  await endLentAds(db, now, (await db.query<{ video_id: string }>("UPDATE campaign_video_ads SET state = 'ended' WHERE state = 'yes' AND until < $1::date RETURNING video_id", [rightsDay(now)])).map((x) => x.video_id));
  // A right ended: the business is told, and can send the ad again with a new date.
  for (const a of await db.query<{ id: string; maker_id: string | null }>("UPDATE ads SET state = 'ended', reason = 'rights' WHERE state IN ('running', 'team', 'checking') AND rights_until < $1::date RETURNING id, maker_id", [rightsDay(now)]))
    if (a.maker_id) await notify(db, { userId: a.maker_id, kind: 'ad-answered', subject: `ad:${a.id}:${now.getTime()}`, now });
  // A page can change after it was approved: the ad's own and its cards' are looked at once a day.
  for (const a of await db.query<Ad>(`SELECT ${AD} FROM ads a WHERE a.state = 'running' AND (a.link IS NOT NULL OR EXISTS (SELECT 1 FROM ad_cards c WHERE c.ad_id = a.id AND c.link IS NOT NULL)) AND a.link_at < $1 ORDER BY a.link_at LIMIT 20`, [ago(1)])) {
    const pages = [a.link, ...(await cardsOf(db, a.id)).map((c) => c.link)].filter((x): x is string => !!x);
    const seen = await Promise.all(pages.map((u) => landing(ctx, u)));
    const wrong = seen.find((p, i) => p.why === 'password' || p.why === 'blocked' || p.why === 'notSafe' || (i === 0 && !!a.link && !p.why && p.host !== a.link_host));
    // A page that doesn't answer once may be busy: it is asked again every hour, and the ad stops when it still doesn't.
    const fails = !wrong && seen.some((p) => p.why === 'closed') ? a.link_fails + 1 : 0;
    const bad = !!wrong || fails >= R.running.watch.pageLooks;
    const next = fails && !bad ? new Date(now.getTime() - DAY + 3_600_000).toISOString() : now.toISOString();
    await db.query("UPDATE ads SET link_at = $2, link_fails = $5, state = CASE WHEN $3 THEN 'fix' ELSE state END, checks = CASE WHEN $3 THEN $4::jsonb ELSE checks END WHERE id = $1 AND state = 'running'", [a.id, next, bad, JSON.stringify(a.checks.map((c) => (c.id === 'landing' ? { id: 'landing', state: 'fix', why: wrong ? (wrong.why ?? 'moved') : 'noAnswer' } : c))), bad ? 0 : fails]);
    if (bad && a.maker_id) await notify(db, { userId: a.maker_id, kind: 'ad-answered', subject: `ad:${a.id}:${now.getTime()}`, now });
  }
  await applyLater(ctx);
  await endBusy(ctx);
  await countSales(ctx);
  await countPlaces(ctx);
  await countInstalls(ctx);
  await countReturns(ctx);
  await endHelps(ctx);
  await decideTests(ctx);
  await runRules(ctx);
  await creditCreators(ctx);
  // Lead forms go after leads.keepDays, for the business too (registers/ads.v1.json leads).
  await db.query('DELETE FROM ad_leads WHERE at < $1', [ago(R.leads.keepDays)]);
  // A report's link that ended; and codes of what was counted, once a return no longer counts.
  await db.query('UPDATE ad_reports SET code = NULL, link_until = NULL WHERE link_until <= $1', [now.toISOString()]);
  await db.query('DELETE FROM ad_counted WHERE day < $1::date', [dayOf(ago(R.results.returns.days))]);
  // Shows go the next day; a tapped one stays salesDays for its sale to be counted, then goes too.
  await db.query('DELETE FROM ad_shows WHERE at < $1 AND (tapped_at IS NULL OR at < $2)', [ago(1), ago(R.results.salesDays)]);
  await db.query('DELETE FROM ad_area_days WHERE day < $1::date', [dayOf(ago(R.areas.keepDays))]);
  await db.query('DELETE FROM ad_chance_days WHERE day < $1::date', [dayOf(ago(R.chances.keepDays))]);
  await db.query('DELETE FROM ad_today WHERE day < $1::date', [dayOf(ago(2))]);
  await db.query('DELETE FROM ad_asks WHERE asked_at < $1', [ago(R.ask.keepDays)]);
  await db.query('DELETE FROM ad_reach WHERE day < $1::date', [dayOf(ago(R.reachDays))]);
  // The logo of a business that closed.
  for (const p of await db.query<{ id: string; user_id: string; file_key: string | null; sizes: string | null }>("SELECT p.id, p.user_id, p.file_key, p.sizes FROM profile_photos p WHERE p.kind = 'logo' AND p.status <> 'escalated' AND NOT EXISTS (SELECT 1 FROM orgs o WHERE o.id = p.live_id) LIMIT 100")) await removePhoto(ctx, p);
  const gone = await db.query<{ id: string }>("SELECT id FROM ads WHERE state = 'gone' LIMIT 100");
  for (const g of gone) {
    for (const p of await db.query<{ id: string; user_id: string; file_key: string | null; sizes: string | null }>("SELECT id, user_id, file_key, sizes FROM profile_photos WHERE live_id = $1 AND kind = 'ad' AND status <> 'escalated'", [g.id])) await removePhoto(ctx, p);
    await db.query('DELETE FROM ads WHERE id = $1', [g.id]);
  }
  return { checked: waiting.length, cleared: gone.length };
}
export { adPlaces };
