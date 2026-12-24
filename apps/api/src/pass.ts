/**
 * Which plan someone has right now, out of what they pay for themselves, a YuhPass Fam they are in and a seat in a
 * business (registers/business.v1.json plans.own). `users.pass_plan` stays the one place every feature reads.
 */
import type { Db } from '@yuhshi/db';

/** The best running YuhOrg plan this person has a seat in. */
export async function seatOf(db: Db, userId: string, now: Date): Promise<'team' | 'business' | null> {
  const r = await db.query<{ tier: 'team' | 'business' }>("SELECT p.tier FROM org_people m JOIN org_plans p ON p.org_id = m.org_id WHERE m.user_id = $1 AND m.state = 'in' AND p.ends_at > $2 ORDER BY (p.tier = 'business') DESC LIMIT 1", [userId, now.toISOString()]);
  return r[0]?.tier ?? null;
}

/**
 * Writes the plan someone has now. `seated`: they have just got a seat, so a plan they were given without paying (by
 * YuhShi) is remembered and comes back when the seat ends.
 */
export async function settlePass(tx: Db, userId: string, now: Date, seated = false): Promise<void> {
  const u = (await tx.query<{ plan: string; given: string | null }>('SELECT pass_plan AS plan, pass_given AS given FROM users WHERE id = $1 FOR UPDATE', [userId]))[0];
  if (!u || u.plan === 'life') return;
  const own = (await tx.query<{ plan: string }>('SELECT plan FROM pay_plans WHERE user_id = $1 AND (ends_at IS NULL OR ends_at > $2)', [userId, now.toISOString()]))[0]?.plan ?? null;
  const family = (await tx.query("SELECT 1 FROM pay_family WHERE member_id = $1 AND state = 'in'", [userId])).length > 0;
  const seat = await seatOf(tx, userId, now);
  const given = seated && !u.given && !own && !family && !['free', 'team', 'business'].includes(u.plan) ? u.plan : u.given;
  const plan = own === 'life' || own === 'fam' || own === 'max' ? own : family ? 'fam' : given === 'max' ? given : (seat ?? own ?? given ?? 'free');
  await tx.query('UPDATE users SET pass_plan = $2, pass_given = $3 WHERE id = $1', [userId, plan, seat ? given : null]);
}
