/**
 * Two things every ad obeys, beside its own rules (registers/ads.v1.json): what is counted of an area (areas), and how
 * much all of a business's ads may use in a day until a second person has said yes to more (second).
 */
import type { Db } from '@yuhshi/db';
import { ads as R, adPlaces, MILLI, roundReach, secondLimit, type AdPlace, type ChanceKind, type ChanceTable } from '@yuhshi/registers/ads';

const DAY = 86_400_000;
const day = (d: Date) => d.toISOString().slice(0, 10);

// ---- Areas: totals only ----

/** An area could have shown an ad now, and whether it did. Two numbers a day; nothing about who, where or what. */
export async function countArea(db: Db, place: AdPlace, now: Date, shown: boolean): Promise<void> {
  await db.query('INSERT INTO ad_area_days (day, place, slot, could, shown) VALUES ($1::date, $2, $3, 1, $4) ON CONFLICT (day, place, slot) DO UPDATE SET could = ad_area_days.could + 1, shown = ad_area_days.shown + $4', [day(now), place, Math.floor(Math.random() * R.areas.slots), shown ? 1 : 0]);
}
/** A whole day's average for every area over the last full days, exact: for staff. */
export async function areaDays(db: Db, now: Date): Promise<Array<{ place: AdPlace; could: number; shown: number }>> {
  const rows = await db.query<{ place: string; could: string | number; shown: string | number; days: string | number }>(
    'SELECT place, sum(could) AS could, sum(shown) AS shown, count(DISTINCT day) AS days FROM ad_area_days WHERE day >= $1::date AND day < $2::date GROUP BY place',
    [day(new Date(now.getTime() - R.areas.days * DAY)), day(now)]);
  const of = new Map(rows.map((r) => [r.place, r]));
  return adPlaces.map((place) => {
    const r = of.get(place);
    const n = Math.max(1, Number(r?.days ?? 1));
    return { place, could: Math.floor(Number(r?.could ?? 0) / n), shown: Math.floor(Number(r?.shown ?? 0) / n) };
  });
}
/** What a business is told: about how many times a day each area could show an ad, in whole thousands, or null while that is too early to say. */
export async function areaWords(db: Db, now: Date): Promise<Partial<Record<AdPlace, number | null>>> {
  return Object.fromEntries((await areaDays(db, now)).map((a) => [a.place, roundReach(a.could)]));
}

// ---- Chances to be seen (registers/ads.v1.json chances): the same totals, by one thing at a time ----

/** One chance: the area could have shown an ad, and which country, language, topic, device and hour it was, each counted apart. */
export async function countChance(db: Db, place: AdPlace, now: Date, of: Record<ChanceKind, string | null>): Promise<void> {
  // Always in the register's order, so two at once never wait for each other.
  const keys = (R.chances.kinds as ChanceKind[]).flatMap((kind) => (of[kind] ? [[kind, of[kind]!.slice(0, R.chances.keyMax)] as const] : []));
  if (!keys.length) return;
  await db.query(
    `INSERT INTO ad_chance_days (day, place, kind, key, slot, could) SELECT $1::date, $2, x.kind, x.key, $5, 1 FROM unnest($3::text[], $4::text[]) WITH ORDINALITY x (kind, key, n) ORDER BY x.n
      ON CONFLICT (day, place, kind, key, slot) DO UPDATE SET could = ad_chance_days.could + 1`,
    [day(now), place, keys.map((k) => k[0]), keys.map((k) => k[1]), Math.floor(Math.random() * R.chances.slots)]);
}
/** What a business is told of some areas: a day's average over the last whole days, in whole thousands; what is smaller is left out. */
export async function chanceTable(db: Db, now: Date, places: readonly AdPlace[]): Promise<ChanceTable> {
  const from = day(new Date(now.getTime() - R.chances.days * DAY));
  const args = [from, day(now), places];
  const rows = await db.query<{ place: string; kind: string | null; key: string | null; n: string | number }>(
    `SELECT place, NULL AS kind, NULL AS key, sum(could) AS n FROM ad_area_days WHERE day >= $1::date AND day < $2::date AND place = ANY($3) GROUP BY place
      UNION ALL SELECT place, kind, key, sum(could) FROM ad_chance_days WHERE day >= $1::date AND day < $2::date AND place = ANY($3) GROUP BY place, kind, key`, args);
  // Whole days since this began to be counted; an area nobody opened on one of them had none that day.
  const days = Number((await db.query<{ n: string | number }>('SELECT count(DISTINCT day) AS n FROM ad_chance_days WHERE day >= $1::date AND day < $2::date', [from, day(now)]))[0]?.n ?? 0);
  const out: ChanceTable = { ready: days >= R.chances.minDays, places: {} };
  if (!out.ready) return out;
  for (const r of rows) {
    const n = Math.floor(Number(r.n) / days / R.estimate.round) * R.estimate.round;
    if (!n) continue;
    const p = (out.places[r.place] ??= { all: 0 });
    if (r.kind === null) p.all = n;
    else ((p[r.kind as ChanceKind] ??= {}) as Record<string, number>)[r.key!] = n;
  }
  return out;
}

// ---- A second person for a big daily amount ----

export type Second = { from_cents: number | null; ok_cents: number | null; ok_by: string | null; ask_cents: number | null; ask_by: string | null; ask_at: string | Date | null; raisers: string[] };
export const secondOf = async (db: Db, orgId: string): Promise<Second | null> => (await db.query<Second>('SELECT from_cents, ok_cents, ok_by, ask_cents, ask_by, ask_at, raisers FROM ad_second WHERE org_id = $1', [orgId]))[0] ?? null;

/** What all of a business's ads together would use in a day: every shared amount once, and each ad that has its own. */
export async function dayTotal(db: Db, orgId: string): Promise<number> {
  const on = "a.org_id = $1 AND a.state IN ('running', 'team', 'checking') AND NOT a.paused";
  const r = (await db.query<{ shared: string | number; own: string | number }>(
    `SELECT (SELECT coalesce(sum(c.daily_cents), 0) FROM ad_campaigns c WHERE c.org_id = $1 AND c.daily_cents IS NOT NULL AND NOT c.paused AND EXISTS (SELECT 1 FROM ads a WHERE a.campaign_id = c.id AND ${on})) AS shared,
            (SELECT coalesce(sum(greatest(a.daily_cents, (a.busy->>'cents')::int)), 0) FROM ads a LEFT JOIN ad_campaigns c ON c.id = a.campaign_id WHERE ${on} AND c.daily_cents IS NULL AND NOT coalesce(c.paused, false)) AS own`, [orgId]))[0]!;
  return Number(r.shared) + Number(r.own);
}
/** Someone raised what the ads may use: remembered while the choice is on, so they can't be the second person too. */
export async function raised(db: Db, orgId: string, userId: string): Promise<void> {
  await db.query('UPDATE ad_second SET raisers = array_append(raisers, $2) WHERE org_id = $1 AND from_cents IS NOT NULL AND NOT $2 = ANY(raisers)', [orgId, userId]);
}

/** For each business that switched the choice on: what its ads may still use today, in thousandths of a cent. Others are left out. */
export async function dayLeft(db: Db, orgIds: readonly string[], today: string): Promise<Map<string, number>> {
  if (!orgIds.length) return new Map();
  const rows = await db.query<{ org_id: string; from_cents: number; ok_cents: number | null; used: string | number }>(
    `SELECT s.org_id, s.from_cents, s.ok_cents, coalesce((SELECT sum(d.milli) FROM ad_days d JOIN ads a ON a.id = d.ad_id WHERE a.org_id = s.org_id AND d.day = $2::date), 0) AS used
       FROM ad_second s WHERE s.org_id = ANY($1) AND s.from_cents IS NOT NULL`, [[...new Set(orgIds)], today]);
  return new Map(rows.map((r) => [r.org_id, secondLimit(r.from_cents, r.ok_cents)! * MILLI - Number(r.used)]));
}
