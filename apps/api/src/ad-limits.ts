/**
 * Two things every ad obeys, beside its own rules (registers/ads.v1.json): what is counted of an area (areas), and how
 * much all of a business's ads may use in a day until a second person has said yes to more (second).
 */
import type { Db } from '@yuhshi/db';
import { ads as R, adPlaces, MILLI, roundReach, secondLimit, type AdPlace } from '@yuhshi/registers/ads';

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

// ---- A second person for a big daily amount ----

export type Second = { from_cents: number | null; ok_cents: number | null; ok_by: string | null; ask_cents: number | null; ask_by: string | null; ask_at: string | Date | null; raisers: string[] };
export const secondOf = async (db: Db, orgId: string): Promise<Second | null> => (await db.query<Second>('SELECT from_cents, ok_cents, ok_by, ask_cents, ask_by, ask_at, raisers FROM ad_second WHERE org_id = $1', [orgId]))[0] ?? null;

/** What all of a business's ads together would use in a day: every shared amount once, and each ad that has its own. */
export async function dayTotal(db: Db, orgId: string): Promise<number> {
  const on = "a.org_id = $1 AND a.state IN ('running', 'team', 'checking') AND NOT a.paused";
  const r = (await db.query<{ shared: string | number; own: string | number }>(
    `SELECT (SELECT coalesce(sum(c.daily_cents), 0) FROM ad_campaigns c WHERE c.org_id = $1 AND c.daily_cents IS NOT NULL AND NOT c.paused AND EXISTS (SELECT 1 FROM ads a WHERE a.campaign_id = c.id AND ${on})) AS shared,
            (SELECT coalesce(sum(a.daily_cents), 0) FROM ads a LEFT JOIN ad_campaigns c ON c.id = a.campaign_id WHERE ${on} AND c.daily_cents IS NULL AND NOT coalesce(c.paused, false)) AS own`, [orgId]))[0]!;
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
