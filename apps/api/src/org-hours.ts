/**
 * YuhPub hours of a business (registers/business.v1.json plans.gives; @yuhshi/contracts liveRules.orgHoursPerSeat): ten
 * for each paid seat, one pool for the whole team, new each month. Only a YuhPub started with a seat uses them, and it
 * stays counted for the team when its host leaves. Hours someone bought for themselves stay theirs alone. The business
 * is never told who used what.
 */
import { liveRules } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { orgPlan } from './orgs';

/** The business whose seat gives this person their plan now, with the month's minutes of its team; null for everyone else. */
export async function teamHours(db: Pick<Db, 'query'>, userId: string, now: Date): Promise<{ orgId: string; included: number } | null> {
  const plan = (await db.query<{ plan: string }>('SELECT pass_plan AS plan FROM users WHERE id = $1', [userId]))[0]?.plan;
  if (plan !== 'team' && plan !== 'business') return null;
  // In several businesses: always the same one, the one they have been in longest.
  const org = (await db.query<{ id: string }>("SELECT m.org_id AS id FROM org_people m JOIN org_plans p ON p.org_id = m.org_id WHERE m.user_id = $1 AND m.state = 'in' AND p.tier = $2 AND p.ends_at > $3 ORDER BY m.at, m.org_id LIMIT 1", [userId, plan, now.toISOString()]))[0];
  const paid = org && (await orgPlan(db as Db, org.id, now));
  return paid ? { orgId: org.id, included: paid.seats * liveRules.orgHoursPerSeat * 60 } : null;
}
