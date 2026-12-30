/**
 * What an ad brought (registers/ads.v1.json results; YA-37 to YA-44): by country, language, topic, device and hour; how
 * far its video played; returns taken off; what changed; whether it really helped; and reports that never change. Totals
 * only: nothing here says who.
 */
import { createHmac } from 'node:crypto';
import type { Db } from '@yuhshi/db';
import { isAdDevice, ads as R, adFormat, bestOf, byKinds, byRows, helped, hourBlock, keptOut, MILLI, mostFrom, moved, qualityOf, qualityWords, type AdChange, type AdReport, type AdThing, type ByKind, type ByRow, type Orders, type QualityFix, type QualityWord, type ReportFacts } from '@yuhshi/registers/ads';
import { languageCodes } from '@yuhshi/registers';
import { dayOf, PLACES, SALE_KIND, whoCode, type Ad } from './ads';
import { howItGoes } from './ads-running';
import type { AppContext } from './server';

const DAY = 86_400_000;
const T = R.results;
const few = (n: number) => (n === 0 || n >= R.few ? n : null);
const plus = (day: string, n: number) => dayOf(new Date(Date.parse(day) + n * DAY));

// ---- Seen and tapped, by one thing at a time ----

/** Adds a view or a tap to its country, language, topic, device and hour, each apart; `people` counts who had not seen this ad before. */
export async function countBy(tx: Db, adId: string, who: string, userId: string, day: string, n: { views: number; clicks: number }, of: Partial<Record<'language' | 'topic' | 'device' | 'hour', string | null>>): Promise<void> {
  const country = (await tx.query<{ country: string | null }>('SELECT country FROM users WHERE id = $1', [userId]))[0]?.country ?? null;
  const fresh = n.views > 0 && !(await tx.query('SELECT 1 FROM ad_reach WHERE ad_id = $1 AND who = $2 LIMIT 1', [adId, who])).length;
  const all: Partial<Record<ByKind, string | null>> = { country, ...of };
  // Always in the register's order, so two at once never wait for each other.
  const keys = byKinds.flatMap((kind) => (all[kind] ? [[kind, all[kind]!] as const] : []));
  if (!keys.length) return;
  await tx.query(
    `INSERT INTO ad_by_days (ad_id, day, kind, key, views, clicks, people) SELECT $1, $2::date, x.kind, x.key, $5, $6, $7 FROM unnest($3::text[], $4::text[]) WITH ORDINALITY x (kind, key, n) ORDER BY x.n
      ON CONFLICT (ad_id, day, kind, key) DO UPDATE SET views = ad_by_days.views + $5, clicks = ad_by_days.clicks + $6, people = ad_by_days.people + $7`,
    [adId, day, keys.map((k) => k[0]), keys.map((k) => k[1]), n.views, n.clicks, fresh ? 1 : 0]);
}
/** What a screen says with a view or a tap: only what fits the lists, the rest is left out. */
export function readOf(x: unknown, a?: { topics: readonly string[] }): Partial<Record<'language' | 'topic' | 'device' | 'hour', string | null>> {
  const o = (x && typeof x === 'object' ? x : {}) as { language?: unknown; topic?: unknown; device?: unknown; hour?: unknown };
  return {
    language: (languageCodes as readonly unknown[]).includes(o.language) ? (o.language as string) : null,
    topic: typeof o.topic === 'string' && (a ? a.topics.includes(o.topic) : o.topic.length > 0 && o.topic.length <= 40) ? o.topic : null,
    device: isAdDevice(o.device) ? o.device : null,
    hour: Number.isInteger(o.hour) && (o.hour as number) >= 0 && (o.hour as number) <= 23 ? String(hourBlock(o.hour as number)) : null,
  };
}
type Counted = ByRow & { people: number | null };
async function countedBy(db: Db, adId: string, from: string | null, to: string): Promise<Record<ByKind, Counted[]>> {
  const out = Object.fromEntries(byKinds.map((k) => [k, [] as Counted[]])) as Record<ByKind, Counted[]>;
  for (const r of await db.query<{ place: string; views: string | number; clicks: string | number }>('SELECT place, sum(views) AS views, sum(clicks) AS clicks FROM ad_place_days WHERE ad_id = $1 AND ($2::date IS NULL OR day >= $2::date) AND day <= $3::date GROUP BY place', [adId, from, to]))
    out.place.push({ key: r.place, views: Number(r.views), clicks: Number(r.clicks), people: null });
  // How many people is asked of all its days: someone who saw it before the period still is one of them.
  for (const r of await db.query<{ kind: ByKind; key: string; views: string | number; clicks: string | number; people: string | number }>(
    'SELECT kind, key, coalesce(sum(views) FILTER (WHERE ($2::date IS NULL OR day >= $2::date) AND day <= $3::date), 0) AS views, coalesce(sum(clicks) FILTER (WHERE ($2::date IS NULL OR day >= $2::date) AND day <= $3::date), 0) AS clicks, sum(people) AS people FROM ad_by_days WHERE ad_id = $1 GROUP BY kind, key', [adId, from, to]))
    if (Number(r.views) || Number(r.clicks)) out[r.kind]?.push({ key: r.key, views: Number(r.views), clicks: Number(r.clicks), people: Number(r.people) });
  return out;
}

// ---- Totals ----

const SUMS = ['views', 'clicks', 'milli', 'watched', 'leads', 'messages', 'installs', 'done', 'places', 'sales', 'returned', 'v0', 'v1', 'v2', 'v3', 'v4'] as const;
type Sums = Record<(typeof SUMS)[number], number>;
async function sumsOf(db: Db, adId: string, from: string | null, to: string): Promise<Sums> {
  const r = (await db.query<Record<string, string | number>>(`SELECT ${SUMS.map((s) => `coalesce(sum(${s}), 0) AS ${s}`).join(', ')} FROM ad_days WHERE ad_id = $1 AND ($2::date IS NULL OR day >= $2::date) AND day <= $3::date`, [adId, from, to]))[0]!;
  return Object.fromEntries(SUMS.map((s) => [s, Number(r[s])])) as Sums;
}
const PLACED = ['event', 'experience', 'course'];
/** The totals a business and its reports see. */
export function factsOf(a: Ad, n: Sums): ReportFacts {
  const f = adFormat(a.format);
  const has = [...(PLACED.includes(a.thing_kind ?? '') ? (['places'] as const) : []), ...(a.thing_kind && SALE_KIND[a.thing_kind] ? (['sales'] as const) : [])];
  return {
    views: n.views, clicks: n.clicks, spentCents: Math.round(n.milli / MILLI), watched: a.video_id ? n.watched : null, video: a.video_id && n.v0 ? [n.v0, n.v1, n.v2, n.v3, n.v4] : null,
    leads: f.form ? n.leads : null, messages: a.format === 'message' || n.messages ? n.messages : null, installs: a.thing_kind === 'app' ? n.installs : null, done: a.pay_by === 'done' ? n.done : null,
    has, places: has.includes('places') ? few(n.places) : 0, sales: has.includes('sales') ? few(n.sales) : 0, returned: few(n.returned),
    offer: a.offer && a.offer_count !== null && a.offer_on ? { code: a.offer, count: a.offer_count, on: dayOf(a.offer_on) } : null,
  };
}

// ---- Returns (registers/ads.v1.json results.returns) ----

/** The mark of an order, made with the ad's own key: it can be found again when the order is given back, and says nothing by itself. */
export const orderCode = (key: string, orderId: string): string => createHmac('sha256', key).update(`order:${orderId}`).digest('hex').slice(0, 32);
const HERE: Record<string, string> = {
  event: 'SELECT user_id FROM yuh_event_people WHERE event_id = $1 AND removed_at IS NULL AND going_at IS NOT NULL',
  experience: 'SELECT p.user_id FROM explore_people p JOIN explore_sessions s ON s.id = p.session_id WHERE s.experience_id = $1 AND p.removed_at IS NULL AND p.booked_at IS NOT NULL',
  course: 'SELECT user_id FROM learn_enrolments WHERE course_id = $1',
};
/** Orders given back and places given up are taken off the day they were counted on. */
export async function countReturns(ctx: AppContext): Promise<number> {
  const { db } = ctx;
  const today = dayOf(ctx.now());
  let n = 0;
  type Group = { ad_id: string; key: string; kind: 'sale' | 'place'; thing_kind: AdThing; thing_id: string; first: string };
  const groups = await db.query<Group>(
    `SELECT c.ad_id, a.key, c.kind, c.thing_kind, c.thing_id, min(c.day)::text AS first FROM ad_counted c JOIN ads a ON a.id = c.ad_id
      WHERE NOT c.back AND a.key IS NOT NULL AND (c.kind = 'sale' OR c.looked_on < $1::date) GROUP BY c.ad_id, a.key, c.kind, c.thing_kind, c.thing_id LIMIT 2000`, [today]);
  for (const g of groups) {
    if (g.kind === 'sale') {
      const back = await db.query<{ id: string; seller_minor: number; currency: string }>("SELECT id, seller_minor, currency FROM pay_orders WHERE kind = $1 AND item_id = $2 AND status IN ('refunding', 'refunded') AND paid_at > $3::date", [SALE_KIND[g.thing_kind], g.thing_id, plus(g.first, -(T.salesDays + 1))]);
      for (const o of back)
        await db.transaction(async (tx) => {
          const c = (await tx.query<{ day: string }>("UPDATE ad_counted SET back = true WHERE ad_id = $1 AND kind = 'sale' AND code = $2 AND NOT back RETURNING day::text AS day", [g.ad_id, orderCode(g.key, o.id)]))[0];
          if (!c) return;
          await tx.query('UPDATE ad_days SET sales = greatest(0, sales - 1), sales_cents = greatest(0, sales_cents - $3), returned = returned + 1 WHERE ad_id = $1 AND day = $2::date', [g.ad_id, c.day, o.currency === 'USD' ? o.seller_minor : 0]);
          n += 1;
        });
      continue;
    }
    const here = new Set((await db.query<{ user_id: string }>(HERE[g.thing_kind]!, [g.thing_id])).map((p) => whoCode(g.key, p.user_id)));
    for (const c of await db.query<{ code: string; day: string }>("SELECT code, day::text AS day FROM ad_counted WHERE ad_id = $1 AND kind = 'place' AND thing_id = $2 AND NOT back AND looked_on < $3::date", [g.ad_id, g.thing_id, today])) {
      if (here.has(c.code)) continue;
      await db.transaction(async (tx) => {
        if (!(await tx.query("UPDATE ad_counted SET back = true WHERE ad_id = $1 AND kind = 'place' AND code = $2 AND NOT back RETURNING code", [g.ad_id, c.code])).length) return;
        await tx.query('UPDATE ad_days SET places = greatest(0, places - 1) WHERE ad_id = $1 AND day = $2::date', [g.ad_id, c.day]);
        n += 1;
      });
    }
    // Looked at once a day.
    await db.query("UPDATE ad_counted SET looked_on = $3::date WHERE ad_id = $1 AND kind = 'place' AND thing_id = $2", [g.ad_id, g.thing_id, today]);
  }
  return n;
}

// ---- What the business changed ----

const COLS: Record<AdChange, Array<keyof Ad>> = {
  amount: ['daily_cents', 'bid_cents', 'target_cents', 'busy', 'worth'], pay: ['pay_by', 'bid_way'], times: ['days', 'hours', 'starts_on', 'ends_on'], pause: ['paused'], picture: ['video_id', 'cut_from', 'cut_seconds'],
  audience: ['countries', 'countries_out', 'languages', 'topics', 'towns', 'devices', 'avoid', 'places', 'cap', 'search_words'],
  words: ['headline', 'words', 'headlines', 'texts', 'versions', 'lang', 'extra', 'offer', 'button', 'tag', 'reward', 'ready'],
};
export const whatChanged = (before: Ad, after: Ad): AdChange[] => (Object.keys(COLS) as AdChange[]).filter((k) => COLS[k].some((c) => JSON.stringify(before[c] ?? null) !== JSON.stringify(after[c] ?? null)));
/** Kept only for an ad people have seen. */
export async function logChange(db: Db, adId: string, whats: readonly AdChange[], now: Date): Promise<void> {
  if (whats.length) await db.query('INSERT INTO ad_changes (ad_id, day, what) SELECT $1, $2::date, x FROM unnest($3::text[]) x WHERE EXISTS (SELECT 1 FROM ad_days WHERE ad_id = $1) ON CONFLICT DO NOTHING', [adId, dayOf(now), whats]);
}

// ---- Did it really help ----

/** Orders of a thing by the country of whoever took it, all of them, whatever brought them. */
export async function ordersBy(db: Db, kind: AdThing, id: string, from: Date, to: Date): Promise<Map<string, number>> {
  const at = [id, from.toISOString(), to.toISOString()];
  const people = kind === 'app' ? 'SELECT user_id FROM store_installs WHERE app_id = $1 AND added_at > $2 AND added_at < $3' : PLACES[kind];
  const rows = people
    ? await db.query<{ country: string; n: string | number }>(`SELECT u.country, count(*) AS n FROM (${people}) p JOIN users u ON u.id = p.user_id WHERE u.country IS NOT NULL GROUP BY u.country`, at)
    : SALE_KIND[kind] ? await db.query<{ country: string; n: string | number }>(`SELECT country, count(*) AS n FROM pay_orders WHERE kind = '${SALE_KIND[kind]}' AND item_id = $1 AND status = 'paid' AND paid_at > $2 AND paid_at < $3 AND country IS NOT NULL GROUP BY country`, at) : [];
  return new Map(rows.map((r) => [r.country, Number(r.n)]));
}
export const canHelp = (a: Pick<Ad, 'thing_kind' | 'thing_id'>): boolean => !!a.thing_id && (!!PLACES[a.thing_kind as AdThing] || !!SALE_KIND[a.thing_kind as AdThing]);
export type Help = { ad_id: string; org_id: string; thing_kind: AdThing; thing_id: string; out: string[]; ins: string[]; from_at: string | Date; to_at: string | Date; ended_at: string | Date | null; word: 'yes' | 'no' | 'unsure' | 'stopped' | null; by_share: number | null };
export const helpOf = async (db: Db, adId: string): Promise<Help | null> => (await db.query<Help>('SELECT * FROM ad_helps WHERE ad_id = $1', [adId]))[0] ?? null;
/** Starts it, or says why it can't: `few` orders in too few countries yet, or `busy` with another ad for the same thing. */
export async function startHelp(ctx: AppContext, a: Ad): Promise<'ok' | 'few' | 'busy'> {
  const now = ctx.now();
  const before = await ordersBy(ctx.db, a.thing_kind!, a.thing_id!, new Date(now.getTime() - T.help.days * DAY), now);
  const mine = [...before].map(([country, n]) => ({ country, n })).filter((x) => (!a.countries.length || a.countries.includes(x.country)) && !a.countries_out.includes(x.country));
  const out = keptOut(mine);
  if (!out) return 'few';
  if ((await ctx.db.query('SELECT 1 FROM ad_helps WHERE org_id = $1 AND thing_kind = $2 AND thing_id = $3 AND ended_at IS NULL', [a.org_id, a.thing_kind, a.thing_id])).length) return 'busy';
  await ctx.db.query(
    `INSERT INTO ad_helps (ad_id, org_id, thing_kind, thing_id, out, ins, from_at, to_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      ON CONFLICT (ad_id) DO UPDATE SET thing_kind = $3, thing_id = $4, out = $5, ins = $6, from_at = $7, to_at = $8, ended_at = NULL, word = NULL, by_share = NULL`,
    [a.id, a.org_id, a.thing_kind, a.thing_id, out, mine.map((x) => x.country).filter((c) => !out.includes(c)), now.toISOString(), new Date(now.getTime() + T.help.days * DAY).toISOString()]);
  return 'ok';
}
/** Ends every check whose days are over, or whose ad no longer runs; the countries that waited see the ad again. */
export async function endHelps(ctx: AppContext): Promise<number> {
  const now = ctx.now();
  const rows = await ctx.db.query<Help & { running: boolean }>("SELECT e.*, (a.state IN ('running', 'checking', 'team')) AS running FROM ad_helps e JOIN ads a ON a.id = e.ad_id WHERE e.ended_at IS NULL AND (e.to_at <= $1 OR a.state NOT IN ('running', 'checking', 'team')) LIMIT 200", [now.toISOString()]);
  for (const e of rows) {
    const [from, to] = [new Date(e.from_at), new Date(e.to_at)];
    const over = to.getTime() <= now.getTime();
    let end: { word: string; by: number | null } = { word: 'stopped', by: null };
    if (over) {
      const [was, is] = [await ordersBy(ctx.db, e.thing_kind, e.thing_id, new Date(from.getTime() - (to.getTime() - from.getTime())), from), await ordersBy(ctx.db, e.thing_kind, e.thing_id, from, to)];
      const sum = (m: Map<string, number>, l: string[]) => l.reduce((n, c) => n + (m.get(c) ?? 0), 0);
      const o: Orders = { withBefore: sum(was, e.ins), withNow: sum(is, e.ins), outBefore: sum(was, e.out), outNow: sum(is, e.out) };
      end = helped(o);
    }
    await ctx.db.query('UPDATE ad_helps SET ended_at = $2, word = $3, by_share = $4 WHERE ad_id = $1 AND ended_at IS NULL', [e.ad_id, now.toISOString(), end.word, end.by]);
  }
  return rows.length;
}

// ---- All of it, for a period ----

/** Taps for each view of the same kind of ad of other businesses; null while there are too few of them. */
async function usualTaps(db: Db, a: Ad, today: string): Promise<number | null> {
  const r = (await db.query<{ views: string | number; clicks: string | number; orgs: string | number }>('SELECT coalesce(sum(d.views), 0) AS views, coalesce(sum(d.clicks), 0) AS clicks, count(DISTINCT x.org_id) AS orgs FROM ad_days d JOIN ads x ON x.id = d.ad_id WHERE x.format = $1 AND x.org_id <> $2 AND d.day >= $3::date AND d.views > 0', [a.format, a.org_id, plus(today, -T.quality.days)]))[0]!;
  return Number(r.orgs) >= R.few && Number(r.views) >= T.quality.minViews ? Number(r.clicks) / Number(r.views) : null;
}
export type Changed = { views: number | null; clicks: number | null; spent: number | null; /** Where most of the rise or fall came from. */ from: { kind: ByKind; key: string } | null; /** Too little before to compare with. */ early: boolean; whats: Array<{ day: string; what: AdChange }> };
export type Results = { range: { from: string | null; to: string }; facts: ReportFacts; by: AdReport['by']; best: Partial<Record<ByKind, string>>; quality: { word: QualityWord; fix: QualityFix[] }; changed: Changed | null };
export async function resultsOf(ctx: AppContext, a: Ad, days: number): Promise<Results> {
  const { db } = ctx;
  const today = dayOf(ctx.now());
  // A period is whole days, up to yesterday, so it can be compared with as many days before.
  const to = days ? plus(today, -1) : today;
  const from = days ? plus(to, 1 - days) : null;
  const [n, counted] = [await sumsOf(db, a.id, from, to), await countedBy(db, a.id, from, to)];
  const by = Object.fromEntries(byKinds.flatMap((k) => (counted[k].length ? [[k, byRows(k, counted[k])] as const] : []))) as AdReport['by'];
  const best = Object.fromEntries(byKinds.flatMap((k) => { const b = by[k] && bestOf(by[k]!.rows); return b ? [[k, b] as const] : []; }));
  const all = days ? await sumsOf(db, a.id, null, today) : n;
  const against = Number((await db.query<{ n: string | number }>("SELECT count(*) AS n FROM hidden_items WHERE subject_kind = 'ad' AND subject_id = $1", [a.id]))[0]!.n);
  const reports = Number((await db.query<{ n: string | number }>("SELECT count(DISTINCT reporter_id) AS n FROM reports WHERE subject_kind = 'ad' AND subject_id = $1", [a.id]))[0]!.n);
  const quality = qualityWords({ views: all.views, clicks: all.clicks, tired: (await howItGoes(db, a, ctx.now())).tired !== null, started: all.v0, quarter: all.v1, usual: await usualTaps(db, a, today),
    // Said only from few people on.
    quality: against + reports >= R.few ? qualityOf(all.views, against, reports) : 1 });
  let changed: Changed | null = null;
  if (days) {
    const [f0, t0] = [plus(from!, -days), plus(from!, -1)];
    const [m, was] = [await sumsOf(db, a.id, f0, t0), await countedBy(db, a.id, f0, t0)];
    const early = m.views < T.changed.minViews;
    const share = early ? null : moved(m.views, n.views);
    // Only rows that are named may be said to be where it came from.
    const source = share ? (['country', 'place', 'hour', 'device', 'topic', 'language'] as const).map((kind) => {
      const named = (l: Counted[]) => l.filter((r) => r.people === null || r.people >= R.few);
      const key = mostFrom(named(was[kind]), named(counted[kind]));
      return key && (by[kind]?.rows.some((r) => r.key === key) || share < 0) ? { kind, key } : null;
    }).find((x) => x) ?? null : null;
    changed = {
      early, views: share, clicks: early ? null : moved(m.clicks, n.clicks), spent: early ? null : moved(m.milli, n.milli), from: source,
      whats: (await db.query<{ day: string; what: AdChange }>('SELECT day::text AS day, what FROM ad_changes WHERE ad_id = $1 AND day >= $2::date AND day <= $3::date ORDER BY day DESC, what LIMIT 12', [a.id, from, today])),
    };
  }
  return { range: { from: from ?? (await db.query<{ d: string | null }>('SELECT min(day)::text AS d FROM ad_days WHERE ad_id = $1', [a.id]))[0]!.d, to }, facts: factsOf(a, n), by, best, quality, changed };
}
/** A report, exactly as it is now. */
export async function reportOf(ctx: AppContext, a: Ad, business: string, days: number): Promise<AdReport> {
  const r = await resultsOf(ctx, a, days);
  return { name: a.name, business, format: a.format, from: r.range.from ?? r.range.to, to: r.range.to, madeAt: ctx.now().toISOString(), salesDays: T.salesDays, returnDays: T.returns.days, facts: r.facts, by: r.by };
}
