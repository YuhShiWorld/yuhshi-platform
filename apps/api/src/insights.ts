/**
 * YuhInsights on the server (registers/insights.v1.json): who opened what a business's owner offers, the owner's own
 * numbers, and YuhInsights Trends. Numbers about people show only from groups of `few`; a trend is an order and a
 * direction, never a number. What is in a YuhCart, messages and calls are never read here.
 */
import { createHmac, randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { ecosystemNames } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { listPriceCents } from '@yuhshi/registers/billing';
import { insights as R, trendLevel, trendsMonthlyCents, type TrendKind, type TrendLevel } from '@yuhshi/registers/insights';
import { hashToken, requestToken } from './auth';
import { bandOf } from './billing-plans';
import { onPaid, onPrice } from './entitlements';
import { orgById, orgPlan } from './orgs';
import type { AppContext } from './server';

const DAY = 86_400_000;
export const dayOf = (d: Date): string => d.toISOString().slice(0, 10);
export const dayAfter = (day: string, n: number): string => dayOf(new Date(Date.parse(day) + n * DAY));
const opens = new Map(R.opens.map((o) => [o.route, o]));

// ---- Visitors ----

/** Counts someone who opened something of a business's owner: once a day, by a code made for that owner alone. */
export async function countVisit(ctx: Pick<AppContext, 'db' | 'now'>, route: string, id: string, token: string): Promise<void> {
  const o = opens.get(route);
  if (!o || !token) return;
  const { db } = ctx;
  const now = ctx.now();
  // Only where the owner has a business: nothing is kept for anyone else. The owner and the team don't count.
  const v = (await db.query<{ owner: string; me: string; country: string | null }>(
    `SELECT x.${o.owner} AS owner, u.id AS me, u.country FROM ${o.table} x JOIN sessions s ON s.token_hash = $2 AND s.revoked_at IS NULL AND s.expires_at > $3 JOIN users u ON u.id = s.user_id
      WHERE x.id = $1 AND u.id <> x.${o.owner} AND EXISTS (SELECT 1 FROM orgs g WHERE g.owner_id = x.${o.owner})
        AND NOT EXISTS (SELECT 1 FROM org_people p JOIN orgs g ON g.id = p.org_id WHERE g.owner_id = x.${o.owner} AND p.user_id = u.id AND p.state = 'in')`,
    [id, hashToken(token), now.toISOString()]))[0];
  if (!v) return;
  await db.query('INSERT INTO insight_keys (user_id, key) VALUES ($1, $2) ON CONFLICT DO NOTHING', [v.owner, randomBytes(24).toString('hex')]);
  const key = (await db.query<{ key: string }>('SELECT key FROM insight_keys WHERE user_id = $1', [v.owner]))[0]!.key;
  await db.query('INSERT INTO insight_visits (owner_id, day, who, country) VALUES ($1, $2::date, $3, $4) ON CONFLICT DO NOTHING', [v.owner, dayOf(now), createHmac('sha256', key).update(v.me).digest('hex').slice(0, 32), v.country]);
}
/** Stands in front of every route, beside the switches; it never slows or breaks the answer. */
export function countVisits(ctx: AppContext, app: FastifyInstance): void {
  app.addHook('onResponse', async (req, reply) => {
    if (req.method !== 'GET' || reply.statusCode !== 200 || !opens.has(req.routeOptions.url ?? '')) return;
    await countVisit(ctx, req.routeOptions.url!, (req.params as { id: string }).id, requestToken(req).token).catch(() => undefined);
  });
}

// ---- The owner's own numbers ----

export type Point = { from: string; to: string; orders: number };
export type Numbers = {
  /** Null: some, but fewer than `few` people. */
  visitors: number | null; orders: number; repeat: number | null; countries: number | null; series: Point[]; byCountry: Array<{ country: string; orders: number }>; others: number;
};
const orFew = (n: number): number | null => (n === 0 ? 0 : n >= R.few ? n : null);

/** What this person sold and who came, from the first day to the last, both counted. Days are UTC. */
export async function numbersOf(db: Db, ownerId: string, from: string, to: string, environment: string): Promise<Numbers> {
  const end = dayAfter(to, 1);
  const visits = await db.query<{ who: string; country: string | null }>('SELECT DISTINCT who, country FROM insight_visits WHERE owner_id = $1 AND day >= $2::date AND day < $3::date', [ownerId, from, end]);
  const sold = await db.query<{ user_id: string; country: string | null; at: string | Date; before: boolean }>(
    `SELECT o.user_id, o.country, o.paid_at AS at, EXISTS (SELECT 1 FROM pay_orders p WHERE p.seller_id = $1 AND p.user_id = o.user_id AND p.status = 'paid' AND p.environment = $4 AND p.paid_at < $2::timestamptz) AS before
       FROM pay_orders o WHERE o.seller_id = $1 AND o.status = 'paid' AND o.environment = $4 AND o.paid_at >= $2::timestamptz AND o.paid_at < $3::timestamptz`,
    [ownerId, `${from}T00:00:00.000Z`, `${end}T00:00:00.000Z`, environment]);
  const buyers = new Map<string, { n: number; before: boolean; country: string | null }>();
  for (const s of sold) {
    const b = buyers.get(s.user_id);
    buyers.set(s.user_id, { n: (b?.n ?? 0) + 1, before: s.before, country: s.country ?? b?.country ?? null });
  }
  const visitors = new Set(visits.map((v) => v.who)).size;
  const reached = new Set([...visits.map((v) => v.country), ...sold.map((s) => s.country)].filter(Boolean)).size;
  const days = Math.round((Date.parse(end) - Date.parse(from)) / DAY);
  // One bar a day up to a month, then one a week, so a bar is never thinner than a finger can tell apart.
  const step = days <= 31 ? 1 : 7;
  const series: Point[] = [];
  for (let i = 0; i < days; i += step) series.push({ from: dayAfter(from, i), to: dayAfter(from, Math.min(i + step, days) - 1), orders: 0 });
  for (const s of sold) series[Math.floor((new Date(s.at).getTime() - Date.parse(from)) / DAY / step)]!.orders += 1;
  const per = new Map<string, { orders: number; people: Set<string> }>();
  for (const s of sold) {
    if (!s.country) continue;
    const c = per.get(s.country) ?? { orders: 0, people: new Set<string>() };
    c.orders += 1;
    c.people.add(s.user_id);
    per.set(s.country, c);
  }
  const byCountry = [...per].filter(([, c]) => c.people.size >= R.few).map(([country, c]) => ({ country, orders: c.orders })).sort((a, b) => b.orders - a.orders || (a.country < b.country ? -1 : 1)).slice(0, 8);
  return {
    visitors: orFew(visitors), orders: sold.length, repeat: orFew([...buyers.values()].filter((b) => b.n > 1 || b.before).length),
    countries: reached === 0 ? 0 : Math.max(visitors, buyers.size) >= R.few ? reached : null, series, byCountry, others: sold.length - byCountry.reduce((n, c) => n + c.orders, 0),
  };
}

// ---- YuhInsights Trends ----

/** Until when a business has Trends: with YuhOrg Business, or paid by the month. Null: it doesn't. */
export async function trendsUntil(db: Db, orgId: string, now: Date): Promise<{ until: Date; included: boolean } | null> {
  const plan = await orgPlan(db, orgId, now);
  if (plan?.tier === 'business') return { until: plan.endsAt, included: true };
  const r = (await db.query<{ until: string | Date }>('SELECT until FROM insight_trends WHERE org_id = $1 AND until > $2', [orgId, now.toISOString()]))[0];
  return r ? { until: new Date(r.until), included: false } : null;
}
onPrice('trends', async (ctx, id, buyerId) => {
  const org = await orgById(ctx.db, id);
  if (!org || org.owner_id !== buyerId) return { refuse: 'This isn’t available.', code: 'notFound' };
  if ((await trendsUntil(ctx.db, id, ctx.now()))?.included) return { refuse: 'YuhInsights Trends is already in your YuhOrg Business.', code: 'conflict' };
  const country = (await ctx.db.query<{ country: string | null }>('SELECT country FROM users WHERE id = $1', [buyerId]))[0]?.country ?? null;
  return { title: `${ecosystemNames.insights.trends}, ${org.name}`, amountMinor: listPriceCents(trendsMonthlyCents, bandOf(country)), renews: true };
});
onPaid('trends', async ({ tx, order }) => {
  await tx.query('INSERT INTO insight_trends (org_id, until, order_id) VALUES ($1, $2, $3) ON CONFLICT (org_id) DO UPDATE SET until = greatest(insight_trends.until, $2), order_id = $3', [order.id, order.until!.toISOString(), order.orderId]);
});

const SOURCES: Record<TrendKind, string> = {
  // A business's own sponsored mission is paid for, so it is not a trend.
  topics: "SELECT lower(v.topic) AS k, v.topic AS name, u.country, v.owner_id AS person, v.posted_at AS at FROM video_posts v JOIN users u ON u.id = v.owner_id WHERE v.topic IS NOT NULL AND v.status = 'posted' AND v.visibility = 'everyone' AND NOT EXISTS (SELECT 1 FROM ads a WHERE a.tag IS NOT NULL AND lower(a.tag) = lower(v.topic))",
  market: "SELECT l.category AS k, l.category AS name, o.country, o.user_id AS person, o.paid_at AS at FROM pay_orders o JOIN market_listings l ON l.id = split_part(o.item_id, ':', 1) WHERE o.kind = 'listing' AND o.status = 'paid'",
  events: "SELECT e.topic AS k, e.topic AS name, u.country, e.host_id AS person, e.created_at AS at FROM yuh_events e JOIN users u ON u.id = e.host_id WHERE e.audience = 'public' AND e.space_id IS NULL AND e.cancelled_at IS NULL",
};
/** Works the trends out again, once a day. */
export async function makeTrends(ctx: Pick<AppContext, 'db' | 'now'>): Promise<{ rows: number }> {
  const now = ctx.now();
  const today = dayOf(now);
  if ((await ctx.db.query('SELECT 1 FROM insight_trend_rows WHERE day = $1::date LIMIT 1', [today])).length) return { rows: 0 };
  const [mid, first] = [new Date(now.getTime() - R.trends.days * DAY).toISOString(), new Date(now.getTime() - 2 * R.trends.days * DAY).toISOString()];
  const rows: Array<{ country: string; kind: string; place: number; name: string; level: TrendLevel }> = [];
  for (const kind of R.trends.kinds as TrendKind[]) {
    const found = await ctx.db.query<{ country: string; name: string; n: string | number; before: string | number }>(
      `SELECT coalesce(s.country, '') AS country, min(s.name) AS name, count(DISTINCT s.person) FILTER (WHERE s.at >= $1) AS n, count(DISTINCT s.person) FILTER (WHERE s.at < $1) AS before
         FROM (${SOURCES[kind]}) s WHERE s.at >= $2 AND s.at <= $3 AND s.country IS NOT NULL GROUP BY GROUPING SETS ((s.k, s.country), (s.k)) HAVING count(DISTINCT s.person) FILTER (WHERE s.at >= $1) >= ${R.few}`,
      [mid, first, now.toISOString()]);
    const per = new Map<string, typeof found>();
    for (const f of found) per.set(f.country, [...(per.get(f.country) ?? []), f]);
    for (const [country, all] of per)
      all.sort((a, b) => Number(b.n) - Number(a.n) || (a.name < b.name ? -1 : 1)).slice(0, R.trends.top).forEach((f, i) => rows.push({ country, kind, place: i + 1, name: f.name, level: trendLevel(Number(f.n), Number(f.before))! }));
  }
  await ctx.db.transaction(async (tx) => {
    await tx.query('DELETE FROM insight_trend_rows');
    for (const r of rows) await tx.query('INSERT INTO insight_trend_rows (country, kind, place, name, level, day) VALUES ($1, $2, $3, $4, $5, $6::date)', [r.country, r.kind, r.place, r.name, r.level, today]);
  });
  return { rows: rows.length };
}

/** Every hour: today's trends, and what is too old goes. */
export async function sweepInsights(ctx: AppContext): Promise<{ rows: number; removed: number }> {
  const old = await ctx.db.query('DELETE FROM insight_visits WHERE day < $1::date RETURNING day', [dayAfter(dayOf(ctx.now()), -R.backDays)]);
  await ctx.db.query('DELETE FROM insight_trends WHERE until <= $1', [ctx.now().toISOString()]);
  return { ...(await makeTrends(ctx)), removed: old.length };
}
