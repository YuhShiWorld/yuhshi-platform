/**
 * Culture gifts and patterns the advisors approved (registers/lenses.v1.json culture.kinds). They wait for the same two yeses
 * as a lens and are looked up each time, so one that is changed or taken down is gone at once: not sold, sent or drawn.
 */
import type { Db } from '@yuhshi/db';
import { isCultureId, type CultureGift, type CulturePart, type CulturePattern } from '@yuhshi/registers/culture-art';
import { cultureGiftOf, giving as G, type Gift } from '@yuhshi/registers/gifts';

const COLUMNS = 'id, name, origin, meaning, artist, places';
export const openCultureGifts = (db: Db): Promise<CultureGift[]> => db.query<CultureGift>(`SELECT ${COLUMNS} FROM culture_lenses WHERE way = 'gift' AND status = 'open' ORDER BY name, id`);
export const openPatterns = (db: Db): Promise<CulturePattern[]> => db.query<CulturePattern>(`SELECT ${COLUMNS}, pattern AS d FROM culture_lenses WHERE way = 'pattern' AND status = 'open' ORDER BY name, id`);

/** A gift people can send now: YuhShi's own, or an approved culture gift. Null for anything else. */
export async function giftFor(db: Db, id: unknown): Promise<Gift | null> {
  if (typeof id !== 'string') return null;
  if (!isCultureId(id)) return (G.gifts.find((g) => g.id === id) as Gift | undefined) ?? null;
  const r = (await db.query<CultureGift>(`SELECT ${COLUMNS} FROM culture_lenses WHERE id = $1 AND way = 'gift' AND status = 'open'`, [id]))[0];
  return r ? cultureGiftOf(r) : null;
}
/** The names of culture gifts someone bought, gave or was given that aren't offered now, so theirs keep their name. */
export const theirCultureGifts = (db: Db, userId: string): Promise<CultureGift[]> =>
  db.query<CultureGift>(`SELECT ${COLUMNS} FROM culture_lenses WHERE way = 'gift' AND status <> 'open' AND id IN (SELECT gift_id FROM gift_lots WHERE user_id = $1 UNION SELECT gift_id FROM gifts_given WHERE giver_id = $1 OR recipient_id = $1)`, [userId]);

/** What is kept of someone's avatar or cover: which pattern, never its line. False when that pattern isn't offered. */
export async function keptPart<T extends { culture?: CulturePart }>(db: Db, spec: T): Promise<T | false> {
  if (!spec.culture) return spec;
  const open = (await db.query("SELECT 1 FROM culture_lenses WHERE id = $1 AND way = 'pattern' AND status = 'open'", [spec.culture.id])).length > 0;
  return open && { ...spec, culture: { id: spec.culture.id } };
}
/** The same, ready to draw: with the pattern's line, or without the pattern when it isn't offered any more. */
export async function drawnPart<T extends { culture?: CulturePart }>(db: Db, spec: T | null): Promise<T | null> {
  if (!spec?.culture) return spec;
  const { culture, ...rest } = spec;
  const d = (await db.query<{ pattern: string }>("SELECT pattern FROM culture_lenses WHERE id = $1 AND way = 'pattern' AND status = 'open'", [culture.id]))[0]?.pattern;
  return (d ? { ...rest, culture: { id: culture.id, d } } : rest) as T;
}
