/**
 * Pause kindly (NOTICE 92; registers/notice.v1.json kindly): people someone doesn't want to be reminded of, after a loss
 * or a break-up or for no reason given. YuhShi stops bringing them up by itself. Nothing is deleted, what the person
 * looks for themselves is still found, and the other one is never told. A new list or reminder that shows people nobody
 * asked for reads this too.
 */
import { notice as N } from '@yuhshi/registers/notice';
import type { Db } from '@yuhshi/db';

/** Still told about them: money, work, safety and a yes only this person can give. */
export const STILL: readonly string[] = N.kindly.still;
/** For a query: `me` doesn't want to be reminded of `who`. */
export const notAway = (me: string, who: string) => `NOT EXISTS (SELECT 1 FROM kind_pauses kp WHERE kp.user_id = ${me} AND kp.person_id = ${who})`;
export async function awayFor(db: Pick<Db, 'query'>, me: string): Promise<Set<string>> {
  return new Set((await db.query<{ person_id: string }>('SELECT person_id FROM kind_pauses WHERE user_id = $1', [me])).map((r) => r.person_id));
}
export const isAway = async (db: Pick<Db, 'query'>, me: string, who: string): Promise<boolean> => (await db.query('SELECT 1 FROM kind_pauses WHERE user_id = $1 AND person_id = $2', [me, who])).length > 0;
