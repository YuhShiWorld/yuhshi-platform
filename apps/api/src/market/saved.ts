/** YuhMarket items kept in someone's lists beside their videos (rule 34), as one viewer may see them. */
import type { Db } from '@yuhshi/db';
import { SHOWN } from '../modules/market';
import { people } from '../modules/posts';
import { blockedWith } from '../modules/spaces';

export type SavedThing = { id: string; title: string; category: string; seller: { username: string | null; displayName: string | null } };
type Row = { id: string; list_id: string; owner_id: string; live: { title: string; category: string } };

const shown = async (db: Db, listIds: readonly string[], viewerId: string): Promise<Row[]> => {
  const rows = await db.query<Row>(`SELECT l.id, l.owner_id, l.live, i.list_id FROM market_list_items i JOIN market_listings l ON l.id = i.listing_id WHERE i.list_id = ANY($1) AND ${SHOWN} ORDER BY i.at DESC LIMIT 2000`, [listIds]);
  if (!rows.length) return [];
  const blocked = await blockedWith(db, viewerId);
  return rows.filter((r) => !blocked.has(r.owner_id));
};
/** How many each list holds. Only for its rows: a list of items alone still opens. */
export async function savedCounts(db: Db, listIds: readonly string[], viewerId: string): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (const r of await shown(db, listIds, viewerId)) out.set(r.list_id, (out.get(r.list_id) ?? 0) + 1);
  return out;
}
export async function savedThings(db: Db, listId: string, viewerId: string, now: Date): Promise<SavedThing[]> {
  const rows = await shown(db, [listId], viewerId);
  const who = await people(db, [...new Set(rows.map((r) => r.owner_id))], now);
  return rows.slice(0, 200).map((r) => ({ id: r.id, title: r.live.title, category: r.live.category, seller: { username: who.get(r.owner_id)?.username ?? null, displayName: who.get(r.owner_id)?.displayName ?? null } }));
}
