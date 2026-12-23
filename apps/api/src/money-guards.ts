import type { Db } from '@yuhshi/db';

/** In the 24 hours after a recovery, money waits (sign-in.ts `requireNotRestricted`, for work done by the clock). */
export async function restrictedNow(db: Db, now: Date, userId: string): Promise<boolean> {
  const until = (await db.query<{ restricted_until: string | Date | null }>('SELECT restricted_until FROM users WHERE id = $1', [userId]))[0]?.restricted_until;
  return !!until && new Date(until) > now;
}
