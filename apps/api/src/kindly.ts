import type { Db } from '@yuhshi/db';

/** Inside a query: true when `me` hasn't paused the person in `col` (registers/notice.v1.json pauseKindly). */
export const NOT_REMINDED = (me: string, col: string) => `NOT EXISTS (SELECT 1 FROM kind_pauses kp WHERE kp.user_id = ${me} AND kp.person_id = ${col})`;
/** Whether `me` doesn't want to be reminded of this person. */
export const pausedKindly = async (db: Pick<Db, 'query'>, me: string, person: string): Promise<boolean> => (await db.query('SELECT 1 FROM kind_pauses WHERE user_id = $1 AND person_id = $2', [me, person])).length > 0;
