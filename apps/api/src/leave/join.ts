import type { Db } from '@yuhshi/db';
import { hashToken } from '../auth';

// What signing up and signing in ask about accounts that were deleted or are waiting to be. Kept apart from
// delete.ts, which needs most of the server, so the sign-in modules can use it.

/** Said only to someone who has just proved the email or number is theirs, so it tells nobody else anything. */
export const BARRED_WORDS = "This email or number can't be used for a YuhShi account. If you think that's a mistake, write to YuhSupport at yuhshi.com/support.";

/** Whether someone banned from YuhShi is trying to join again after deleting their account. */
export async function barred(db: Db, who: { email?: string | null; phoneHash?: string | null }, now: Date): Promise<boolean> {
  const hashes = [who.email ? hashToken(`email:${who.email.trim().toLowerCase()}`) : null, who.phoneHash ? hashToken(`phone:${who.phoneHash}`) : null].filter((x): x is string => !!x);
  return hashes.length > 0 && (await db.query('SELECT 1 FROM account_bars WHERE hash = ANY($1) AND until > $2 LIMIT 1', [hashes, now.toISOString()])).length > 0;
}
/** The account a username belongs to while it waits to be deleted, so its owner can still sign in with it. */
export async function leavingOwner(db: Db, name: string): Promise<string | null> {
  return (await db.query<{ user_id: string }>("SELECT user_id FROM account_leaving WHERE gone_at IS NULL AND parked->'names' @> $1::jsonb", [JSON.stringify([{ name, status: 'current' }])]))[0]?.user_id ?? null;
}
