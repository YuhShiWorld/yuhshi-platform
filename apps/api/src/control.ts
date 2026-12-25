/** What the staff page shows (registers/control.v1.json): growth, what people do, money, safety, and what each country costs. Totals only. */
import type { Db } from '@yuhshi/db';
import { budgetFor, budgetState, control as R, stepFor, type BudgetState, type CostThing } from '@yuhshi/registers/control';
import { dayOf, forgetNets } from './meter';
import type { AppContext } from './server';

export const EVERYWHERE = '*';
const DAY = 86_400_000;
export type Month = { id: string; from: string; to: string; now: boolean; days: number };
/** "2026-12", or null when it isn't a month this page looks back to. */
export function monthOf(id: unknown, now: Date): Month | null {
  const this_ = dayOf(now).slice(0, 7);
  const m = id === undefined || id === '' ? this_ : id;
  if (typeof m !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(m) || m > this_) return null;
  const [y, n] = m.split('-').map(Number) as [number, number];
  if ((now.getUTCFullYear() - y) * 12 + now.getUTCMonth() + 1 - n > R.limits.monthsBack) return null;
  return { id: m, from: `${m}-01`, to: dayOf(new Date(Date.UTC(y, n, 1))), now: m === this_, days: new Date(Date.UTC(y, n, 0)).getUTCDate() };
}
const numbers = async (db: Db, sql: string, values: unknown[] = []): Promise<Record<string, number>> => Object.fromEntries(Object.entries((await db.query<Record<string, unknown>>(sql, values))[0] ?? {}).map(([k, v]) => [k, Number(v ?? 0)]));

export type Costs = Record<CostThing, number>;
type Line = { country: string; people: number; free: number; amounts: Costs };
const nothing = (): Costs => ({ video: 0, kept: 0, translate: 0, texts: 0, emails: 0, age: 0 });

/** The price of one unit of each thing, in US dollars, as it was at the end of that month. */
export async function pricesIn(db: Db, m: Month): Promise<Record<CostThing, { usd: number; from: string; set: boolean }>> {
  const set = await db.query<{ thing: CostThing; usd: string; note: string }>('SELECT DISTINCT ON (thing) thing, usd, note FROM control_prices WHERE at < $1::date ORDER BY thing, at DESC, id DESC', [m.to]);
  return Object.fromEntries(R.things.map((t) => {
    const s = set.find((x) => x.thing === t.id);
    return [t.id, s ? { usd: Number(s.usd), from: s.note, set: true } : { usd: t.usd, from: t.from, set: false }];
  })) as Record<CostThing, { usd: number; from: string; set: boolean }>;
}
/** What a Free member may cost in a month, by country; `*` is every country without its own. */
async function budgetsIn(db: Db, m: Month): Promise<Map<string, number>> {
  const set = await db.query<{ place: string; usd: string }>('SELECT DISTINCT ON (place) place, usd FROM control_budgets WHERE at < $1::date ORDER BY place, at DESC, id DESC', [m.to]);
  return new Map([[EVERYWHERE, R.budget.usdPerPerson], ...set.map((s) => [s.place, Number(s.usd)] as [string, number])]);
}

/** What was used in a month: by Free members of each country, by people with a paid plan, and what is nobody's in particular. */
async function used(db: Db, m: Month): Promise<{ lines: Line[]; paid: Costs; shared: Costs }> {
  const lines = new Map<string, Line>();
  const at = (country: string): Line => {
    let l = lines.get(country);
    if (!l) lines.set(country, (l = { country, people: 0, free: 0, amounts: nothing() }));
    return l;
  };
  const paid = nothing();
  const shared = nothing();
  const add = (thing: CostThing, country: string | null, who: string, amount: number) => {
    if (!country || who === 'shared') shared[thing] += amount;
    else if (who === 'paid') paid[thing] += amount;
    else at(country).amounts[thing] += amount;
  };
  for (const r of await db.query<{ country: string; who: string; thing: string; amount: string }>('SELECT country, who, thing, sum(amount) AS amount FROM control_days WHERE day >= $1::date AND day < $2::date GROUP BY 1, 2, 3', [m.from, m.to])) {
    const n = Number(r.amount);
    if (r.thing === 'month') {
      at(r.country).people += n;
      if (r.who === 'free') at(r.country).free += n;
    } else if (r.thing === 'video' || r.thing === 'translate' || r.thing === 'texts') add(r.thing, r.country, r.who, n);
    // Kept files are looked at once a day, so a month of days is one month.
    else if (r.thing === 'kept') add('kept', r.country, r.who, n / m.days);
  }
  const who = "CASE WHEN COALESCE(u.pass_plan, 'free') = 'free' THEN 'free' ELSE 'paid' END";
  for (const [thing, sql] of [
    ['emails', `SELECT u.country, ${who} AS who, count(*) AS n FROM post_log p LEFT JOIN users u ON u.id = p.user_id WHERE p.state = 'sent' AND p.sent_at >= $1::date AND p.sent_at < $2::date GROUP BY 1, 2`],
    ['age', `SELECT u.country, ${who} AS who, count(*) AS n FROM age_checks c JOIN users u ON u.id = c.user_id WHERE c.created_at >= $1::date AND c.created_at < $2::date GROUP BY 1, 2`],
  ] as const)
    for (const r of await db.query<{ country: string | null; who: string; n: string }>(sql, [m.from, m.to])) add(thing, r.country, r.who, Number(r.n));
  return { lines: [...lines.values()], paid, shared };
}

export type CountryCost = { country: string; people: number; free: number; costs: Costs; usd: number; each: number; budget: number; eachBudget: number; own: boolean; state: BudgetState; step: number };
const inUsd = (amounts: Costs, prices: Awaited<ReturnType<typeof pricesIn>>): Costs =>
  Object.fromEntries(R.things.map((t) => [t.id, (amounts[t.id as CostThing] / t.per) * prices[t.id as CostThing].usd])) as Costs;
const total = (c: Costs): number => Object.values(c).reduce((a, b) => a + b, 0);

export async function costsIn(db: Db, m: Month) {
  const prices = await pricesIn(db, m);
  const budgets = await budgetsIn(db, m);
  const u = await used(db, m);
  const countries: CountryCost[] = u.lines.map((l) => {
    const costs = inUsd(l.amounts, prices);
    const usd = total(costs);
    const own = budgets.get(l.country);
    const each = own ?? budgets.get(EVERYWHERE)!;
    const budget = budgetFor(l.free, each);
    return { country: l.country, people: l.people, free: l.free, costs, usd, each: l.free ? usd / l.free : 0, budget, eachBudget: each, own: own !== undefined, state: budgetState(usd, budget), step: stepFor(usd, budget) };
  });
  return { prices, budgetForAll: budgets.get(EVERYWHERE)!, countries: countries.sort((a, b) => b.usd - a.usd || (a.country < b.country ? -1 : 1)), paid: inUsd(u.paid, prices), shared: inUsd(u.shared, prices) };
}

/** Every hour: what is kept today, once; then which countries are over their budget. */
export async function sweepControl(ctx: Pick<AppContext, 'db' | 'now'>): Promise<{ over: number }> {
  const { db } = ctx;
  const now = ctx.now();
  const today = dayOf(now);
  await db.query('DELETE FROM control_use WHERE day < $1::date', [today]);
  if (!(await db.query("SELECT 1 FROM control_days WHERE day = $1::date AND thing IN ('kept', 'looked') LIMIT 1", [today])).length)
    await db.transaction(async (tx) => {
      // Two servers may look at once: the first line can only be written by one of them.
      if (!(await tx.query("INSERT INTO control_days (day, country, who, thing, amount) VALUES ($1::date, '', 'shared', 'looked', 1) ON CONFLICT DO NOTHING RETURNING day", [today])).length) return;
      await tx.query(
        `INSERT INTO control_days (day, country, who, thing, amount)
         SELECT $1::date, COALESCE(u.country, ''), CASE WHEN u.country IS NULL THEN 'shared' WHEN COALESCE(u.pass_plan, 'free') = 'free' THEN 'free' ELSE 'paid' END, 'kept', sum(k.bytes)
           FROM (SELECT owner_id, (c.value ->> 'bytes')::bigint AS bytes FROM video_posts, jsonb_each(copies) c WHERE deleted_at IS NULL AND removed_at IS NULL AND jsonb_typeof(c.value) = 'object' AND c.value ? 'bytes'
                 UNION ALL SELECT owner_id, bytes FROM media_items WHERE deleted_at IS NULL) k JOIN users u ON u.id = k.owner_id
          GROUP BY 2, 3 HAVING sum(k.bytes) > 0
         ON CONFLICT DO NOTHING`, [today]);
    });
  const m = monthOf(undefined, now)!;
  const over = (await costsIn(db, m)).countries.filter((c) => c.step > 0);
  await db.transaction(async (tx) => {
    await tx.query('DELETE FROM control_nets WHERE month <> $1::date OR NOT (country = ANY($2))', [m.from, over.map((c) => c.country)]);
    for (const c of over) await tx.query('INSERT INTO control_nets (country, month, step, since) VALUES ($1, $2, $3, $4) ON CONFLICT (country) DO UPDATE SET step = $3', [c.country, m.from, c.step, now.toISOString()]);
  });
  forgetNets(db);
  return { over: over.length };
}

/** Money that isn’t YuhShi’s yet, or never was. What comes in is written below zero in the ledger, so the sum is turned round. */
const NOT_INCOME = '(-unused|-waiting|to-give-back)$';
export async function moneyIn(db: Db, m: Month, environment: string) {
  const rows = await db.query<{ kind: string; country: string | null; minor: string }>(
    `SELECT o.kind, o.country, -sum(l.amount_minor) AS minor FROM pay_ledger l JOIN pay_orders o ON o.id = l.order_id
      WHERE l.account LIKE 'yuhshi:%' AND l.account !~ $4 AND l.currency = 'USD' AND o.environment = $3 AND l.at >= $1::date AND l.at < $2::date GROUP BY 1, 2`, [m.from, m.to, environment, NOT_INCOME]);
  const by = (of: 'kind' | 'country') => {
    const sums = new Map<string, number>();
    for (const r of rows) sums.set(r[of] ?? '', (sums.get(r[of] ?? '') ?? 0) + Number(r.minor));
    return sums;
  };
  const bills = (await db.query<{ id: string; name: string; usd_minor: string }>('SELECT id, name, usd_minor FROM control_bills WHERE month = $1::date AND removed_at IS NULL ORDER BY usd_minor DESC, id', [m.from])).map((b) => ({ id: b.id, name: b.name, usdMinor: Number(b.usd_minor) }));
  return { byKind: [...by('kind')].map(([kind, minor]) => ({ kind, minor })).filter((x) => x.minor).sort((a, b) => b.minor - a.minor), byCountry: by('country'), minor: rows.reduce((a, r) => a + Number(r.minor), 0), bills, billsMinor: bills.reduce((a, b) => a + b.usdMinor, 0) };
}

export async function growthIn(db: Db, m: Month, now: Date) {
  const range = [m.from, m.to];
  const last = m.now ? dayOf(now) : dayOf(new Date(Date.parse(m.to) - DAY));
  const joined = new Map((await db.query<{ d: string; n: string }>("SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS d, count(*) AS n FROM users WHERE created_at >= $1::date AND created_at < $2::date GROUP BY 1", range)).map((r) => [r.d, Number(r.n)]));
  const here = new Map((await db.query<{ d: string; n: string }>("SELECT day::text AS d, sum(amount) AS n FROM control_days WHERE thing = 'day' AND day >= $1::date AND day < $2::date GROUP BY 1", range)).map((r) => [r.d, Number(r.n)]));
  const days: Array<{ day: string; joined: number; here: number }> = [];
  for (let t = Date.parse(m.from); dayOf(new Date(t)) <= last; t += DAY) {
    const day = dayOf(new Date(t));
    days.push({ day, joined: joined.get(day) ?? 0, here: here.get(day) ?? 0 });
  }
  const n = await numbers(db, `SELECT (SELECT count(*) FROM users WHERE age_checked_at >= $1::date AND age_checked_at < $2::date) AS checked,
    (SELECT count(*) FROM invite_joins WHERE at >= $1::date AND at < $2::date) AS invited,
    (SELECT COALESCE(sum(amount), 0) FROM control_days WHERE thing = 'month' AND day >= $1::date AND day < $2::date) AS people,
    (SELECT COALESCE(sum(people), 0) FROM account_reasons WHERE month = $3) AS left`, [...range, m.id]);
  // Four weeks later: only for this month, because only the last day someone was here is kept.
  let back: { of: number; share: number } | null = null;
  if (m.now) {
    const b = await numbers(db, 'SELECT count(*) AS n, count(*) FILTER (WHERE active_on >= (created_at + interval \'28 days\')::date) AS b FROM users WHERE frozen_at IS NULL AND created_at >= $1::timestamptz - interval \'56 days\' AND created_at < $1::timestamptz - interval \'28 days\'', [now.toISOString()]);
    if (b.n! >= R.few) back = { of: b.n!, share: b.b! / b.n! };
  }
  return { days, joined: days.reduce((a, d) => a + d.joined, 0), checked: n.checked!, invited: n.invited!, people: n.people!, left: n.left!, back };
}
export const useIn = (db: Db, m: Month) => numbers(db, `SELECT
  (SELECT count(*) FROM exchanges WHERE created_at >= $1::date AND created_at < $2::date) AS started,
  (SELECT count(*) FROM exchanges WHERE created_at >= $1::date AND created_at < $2::date AND completed_at IS NOT NULL) AS finished,
  (SELECT count(*) FROM exchanges WHERE created_at >= $1::date AND created_at < $2::date AND completed_at IS NULL AND ended_at IS NOT NULL AND matched_at IS NULL) AS "nobodyFound",
  (SELECT count(*) FROM exchanges WHERE created_at >= $1::date AND created_at < $2::date AND completed_at IS NULL AND ended_at IS NOT NULL AND matched_at IS NOT NULL) AS stopped,
  (SELECT count(*) FROM now_calls WHERE started_at >= $1::date AND started_at < $2::date AND on_at IS NOT NULL) AS calls,
  (SELECT count(*) FROM go_rooms WHERE started_at >= $1::date AND started_at < $2::date) AS rooms,
  (SELECT count(*) FROM pub_streams WHERE started_at >= $1::date AND started_at < $2::date) AS pubs,
  (SELECT count(*) FROM video_posts WHERE posted_at >= $1::date AND posted_at < $2::date) AS videos`, [m.from, m.to]);

/** How safety stands now, and how it went in that month. */
export async function safetyIn(db: Db, m: Month, now: Date) {
  const n = await numbers(db, `SELECT
    (SELECT count(*) FROM reports WHERE status = 'open' AND queue = 'urgent') AS urgent,
    (SELECT count(*) FROM reports WHERE status = 'open' AND queue <> 'urgent') AS waiting,
    (SELECT extract(epoch FROM $3::timestamptz - min(created_at)) / 3600 FROM reports WHERE status = 'open' AND queue = 'urgent') AS "urgentHours",
    (SELECT count(*) FROM appeals WHERE status = 'open') AS appeals,
    (SELECT count(*) FROM video_posts WHERE status = 'review' AND deleted_at IS NULL) AS videos,
    (SELECT count(*) FROM cases WHERE status = 'open' AND due_at < $3::timestamptz) AS late,
    (SELECT count(*) FROM support_cases WHERE state = 'open' AND urgent) AS help,
    (SELECT count(*) FROM reports WHERE created_at >= $1::date AND created_at < $2::date) AS reports,
    (SELECT count(*) FROM decisions d JOIN reports r ON r.id = d.report_id WHERE d.decided_at >= $1::date AND d.decided_at < $2::date) AS decided,
    (SELECT count(*) FROM decisions d JOIN reports r ON r.id = d.report_id WHERE d.decided_at >= $1::date AND d.decided_at < $2::date AND d.decided_at - r.created_at <= interval '24 hours') AS "inADay",
    (SELECT count(*) FROM appeals WHERE decided_at >= $1::date AND decided_at < $2::date) AS "appealsDecided",
    (SELECT count(*) FROM appeals WHERE decided_at >= $1::date AND decided_at < $2::date AND outcome = 'overturned') AS changed`, [m.from, m.to, now.toISOString()]);
  return { ...n, urgentHours: Math.floor(n.urgentHours!) } as Record<string, number>;
}
