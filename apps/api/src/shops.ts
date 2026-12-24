/**
 * Whose things a public list shows when it is asked for one shop (registers/shops.v1.json onSite): the shop's own code,
 * never a person's id, and only while its owner has it on yuhshi.com. `at` is the parameter's number in the query.
 */
import type { Db } from '@yuhshi/db';
import { isCode, itemPath } from '@yuhshi/registers/links';

export const SHOP_ON_SITE = 'on_site AND live IS NOT NULL';
export const ownedBy = (column: string, at: number) => `($${at}::text IS NULL OR ${column} = (SELECT user_id FROM shops WHERE code = $${at} AND ${SHOP_ON_SITE}))`;
/** The code asked for; one that isn't a code is asked for as it is and finds nothing, never everything. */
export const shopAsked = (q: unknown): string | null => (q === undefined ? null : typeof q === 'string' && isCode(q.toLowerCase()) ? q.toLowerCase() : '-');
/** The address of this person's shop on yuhshi.com, while it is there. */
export async function shopPathOf(db: Db, userId: string): Promise<string | null> {
  const s = (await db.query<{ code: string; name: string }>(`SELECT code, live->>'name' AS name FROM shops WHERE user_id = $1 AND ${SHOP_ON_SITE}`, [userId]))[0];
  return s ? itemPath('shop', { code: s.code, title: s.name }) : null;
}
