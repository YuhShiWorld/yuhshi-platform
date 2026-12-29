/**
 * YuhBusiness on the server (registers/business.v1.json): who is in a business, its seats, and its YuhOrg plan, sold
 * through the one checkout as kind "org". Other services ask `roleIn` before they show or change anything of a business.
 */
import { planNames } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { billing as B, periodEnd } from '@yuhshi/registers/billing';
import { orgItem, orgPlanId, seatPriceCents, seatRange, type OrgKind, type OrgPeriod, type OrgRole, type OrgTier } from '@yuhshi/registers/business';
import { bandOf, NeedsAPerson } from './billing-plans';
import { onPaid, onPrice } from './entitlements';
import { dropAds } from './ads';
import { dropDev } from './yuhdev';
import { closeCampaigns } from './campaigns';
import { closeSurveys } from './surveys';
import { closeProjects } from './talent';
import { settlePass } from './pass';

const DAY = 86_400_000;
export type Org = { id: string; owner_id: string; name: string; kind: OrgKind; country: string | null; about: string | null; seats_next: number };
export type OrgPerson = { user_id: string; role: OrgRole; state: 'invited' | 'in' };
export type OrgPlan = { tier: OrgTier; period: OrgPeriod; seats: number; seatMinor: number; startedAt: Date; endsAt: Date; orderId: string; laterSeats: number | null; laterFrom: Date | null };

export const orgById = async (db: Db, id: string): Promise<Org | null> => (await db.query<Org>('SELECT id, owner_id, name, kind, country, about, seats_next FROM orgs WHERE id = $1', [id]))[0] ?? null;
export const orgPeople = (db: Db, id: string) => db.query<OrgPerson>("SELECT user_id, role, state FROM org_people WHERE org_id = $1 ORDER BY (role = 'owner') DESC, (state = 'in') DESC, (role = 'admin') DESC, at, user_id", [id]);
/** What this person is in a business; null when they are not in it (or have only been asked). */
export async function roleIn(db: Db, orgId: string, userId: string): Promise<OrgRole | null> {
  return (await db.query<{ role: OrgRole }>("SELECT role FROM org_people WHERE org_id = $1 AND user_id = $2 AND state = 'in'", [orgId, userId]))[0]?.role ?? null;
}
/** The YuhOrg plan that runs now, with the seats it has today. */
export async function orgPlan(db: Db, id: string, now: Date): Promise<OrgPlan | null> {
  const r = (await db.query<{ tier: OrgTier; period: OrgPeriod; seats: number; later_seats: number | null; later_from: string | Date | null; seat_minor: number; started_at: string | Date; ends_at: string | Date; order_id: string }>('SELECT * FROM org_plans WHERE org_id = $1 AND ends_at > $2', [id, now.toISOString()]))[0];
  if (!r) return null;
  const later = r.later_from ? new Date(r.later_from) : null;
  const moved = later !== null && later <= now;
  return { tier: r.tier, period: r.period, seats: moved ? r.later_seats! : r.seats, seatMinor: r.seat_minor, startedAt: new Date(r.started_at), endsAt: new Date(r.ends_at), orderId: r.order_id, laterSeats: moved ? null : r.later_seats, laterFrom: moved ? null : later };
}
/** Everyone's plan again, after the business's plan or its people changed. */
export async function settleOrg(tx: Db, orgId: string, now: Date, seated = false): Promise<void> {
  for (const p of await orgPeople(tx, orgId)) if (p.state === 'in') await settlePass(tx, p.user_id, now, seated);
}

/** What the days that are left are worth, for one seat. */
const seatLeft = (p: OrgPlan, now: Date): number => (p.seatMinor * (p.endsAt.getTime() - now.getTime())) / (periodEnd(now, p.period).getTime() - now.getTime());
const small = (cents: number) => (cents < B.plans.smallestChargeCents ? 0 : cents);
const seatsWord = (n: number) => `${n} ${n === 1 ? 'seat' : 'seats'}`;

onPrice('org', async (ctx, id, buyerId) => {
  const item = orgItem(id);
  const org = item && (await orgById(ctx.db, item.orgId));
  if (!item || !org || org.owner_id !== buyerId) return { refuse: 'This plan isn’t available.', code: 'notFound' };
  const now = ctx.now();
  const plan = await orgPlan(ctx.db, org.id, now);
  if (item.what === 'seats') {
    if (!plan) return { refuse: 'Choose a YuhOrg plan first.', code: 'conflict' };
    const name = planNames.org[plan.tier];
    const { max } = seatRange(plan.tier);
    if (plan.seats + item.n > max) return { refuse: `${name} has up to ${max} seats.${plan.tier === 'team' ? ' YuhOrg Business has room for more.' : ''}`, code: 'conflict' };
    return { title: `${name}, ${org.name}`, option: `${seatsWord(item.n)} more`, amountMinor: small(Math.round(seatLeft(plan, now) * item.n)), details: { orgId: org.id, add: item.n, fromOrder: plan.orderId } };
  }
  const { tier, period } = item;
  const name = planNames.org[tier];
  const seats = org.seats_next;
  const { min, max } = seatRange(tier);
  if (seats < min || seats > max) return { refuse: `${name} is for ${min} to ${max} seats.`, code: 'conflict' };
  if (seats < (await orgPeople(ctx.db, org.id)).length) return { refuse: 'There are more people in the team than seats. Add seats or take someone out first.', code: 'conflict' };
  const country = (await ctx.db.query<{ country: string | null }>('SELECT country FROM users WHERE id = $1', [buyerId]))[0]?.country ?? null;
  const seatMinor = seatPriceCents(tier, period, bandOf(country));
  const full = seatMinor * seats;
  const same = plan?.tier === tier && plan.period === period;
  if (plan && same && plan.endsAt.getTime() - now.getTime() > B.plans.aheadDays * DAY) return { refuse: `Your ${name} is already paid well ahead. You can add more time later.`, code: 'conflict' };
  if (plan && !same && ((plan.tier === 'business' && tier === 'team') || (plan.tier === tier && plan.period === 'yearly'))) return { refuse: 'You can move to this when your plan ends.', code: 'conflict' };
  // The unused days of the plan that runs come off; the same plan again starts where it ends, so nothing comes off.
  const unused = plan && !same ? Math.floor(seatLeft(plan, now) * plan.seats) : 0;
  if (unused > full) return { refuse: 'Your plan is paid further ahead than this one costs. You can move to it when your plan ends.', code: 'conflict' };
  return { title: `${name}, ${org.name}`, option: seatsWord(seats), amountMinor: small(full - unused), renews: true, period, details: { orgId: org.id, tier, period, seats, seatMinor, price: full, credit: unused, fromOrder: plan?.orderId ?? null } };
});

onPaid('org', async ({ tx, order }) => {
  const d = order.details as { orgId: string; add?: number; tier: OrgTier; period: OrgPeriod; seats: number; seatMinor: number; fromOrder: string | null };
  const now = order.paidAt;
  const org = (await tx.query<Org>('SELECT * FROM orgs WHERE id = $1 FOR UPDATE', [d.orgId]))[0];
  const plan = org ? await orgPlan(tx, org.id, now) : null;
  // Closed, handed over or changed while this was being paid: someone sorts it out, nothing is lost.
  if (!org || org.owner_id !== order.userId || (plan?.orderId ?? null) !== d.fromOrder) throw new NeedsAPerson('The business or its plan changed while this was being paid.');
  if (d.add) {
    await tx.query('UPDATE org_plans SET seats = $2, later_seats = CASE WHEN $3::boolean THEN NULL ELSE later_seats + $4 END, later_from = CASE WHEN $3::boolean THEN NULL ELSE later_from END WHERE org_id = $1', [org.id, plan!.seats + d.add, plan!.laterSeats === null, d.add]);
    await tx.query('UPDATE orgs SET seats_next = seats_next + $2 WHERE id = $1', [org.id, d.add]);
    return;
  }
  const ends = plan?.tier === d.tier && plan.period === d.period ? periodEnd(plan.endsAt, d.period) : periodEnd(now, d.period);
  if (plan?.tier === d.tier && plan.period === d.period) {
    const fewer = d.seats < plan.seats;
    await tx.query('UPDATE org_plans SET seats = $2, later_seats = $3, later_from = $4, seat_minor = $5, ends_at = $6, order_id = $7 WHERE org_id = $1', [org.id, Math.max(plan.seats, d.seats), fewer ? d.seats : null, fewer ? plan.endsAt.toISOString() : null, d.seatMinor, ends.toISOString(), order.orderId]);
  } else {
    await tx.query(
      `INSERT INTO org_plans (org_id, tier, period, seats, seat_minor, started_at, ends_at, order_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (org_id) DO UPDATE SET tier = $2, period = $3, seats = $4, later_seats = NULL, later_from = NULL, seat_minor = $5, started_at = $6, ends_at = $7, order_id = $8`,
      [org.id, d.tier, d.period, d.seats, d.seatMinor, now.toISOString(), ends.toISOString(), order.orderId],
    );
    // Another plan or period is another price: what was switched on for the old one ends with it.
    await tx.query("DELETE FROM pay_renewals WHERE kind = 'org' AND item_id LIKE $1 AND item_id <> $2", [`${org.id}|%`, order.id]);
  }
  await settleOrg(tx, org.id, now, true);
});

/** Plans whose paid time is over: everyone goes back to what they have themselves (hourly; safe to run twice). */
export async function endOrgPlans(db: Db, now: Date): Promise<{ ended: number }> {
  let ended = 0;
  for (const r of await db.query<{ org_id: string }>('SELECT org_id FROM org_plans WHERE ends_at <= $1', [now.toISOString()]))
    await db.transaction(async (tx) => {
      if (!(await tx.query('DELETE FROM org_plans WHERE org_id = $1 AND ends_at <= $2 RETURNING org_id', [r.org_id, now.toISOString()])).length) return;
      await settleOrg(tx, r.org_id, now);
      ended += 1;
    });
  return { ended };
}

/** Someone's place in a business ends, in it or only asked. Their own plan is theirs again. Never the owner. */
export async function leaveOrg(tx: Db, orgId: string, userId: string, now: Date): Promise<boolean> {
  const gone = await tx.query<{ state: string }>("DELETE FROM org_people WHERE org_id = $1 AND user_id = $2 AND role <> 'owner' RETURNING state", [orgId, userId]);
  await tx.query('DELETE FROM insight_shares WHERE org_id = $1 AND user_id = $2', [orgId, userId]);
  await tx.query('DELETE FROM ad_people WHERE org_id = $1 AND user_id = $2', [orgId, userId]);
  if (gone[0]?.state === 'in') await settlePass(tx, userId, now);
  return gone.length > 0;
}

/** Makes someone who is in the business its owner; who owned it stays as an admin. Nothing renews until they say so. */
export async function handOver(tx: Db, org: Org, to: string, now: Date): Promise<void> {
  await tx.query("UPDATE org_people SET role = 'admin' WHERE org_id = $1 AND role = 'owner'", [org.id]);
  await tx.query("UPDATE org_people SET role = 'owner' WHERE org_id = $1 AND user_id = $2", [org.id, to]);
  await tx.query('UPDATE orgs SET owner_id = $2 WHERE id = $1', [org.id, to]);
  await tx.query("DELETE FROM pay_renewals WHERE (kind = 'org' AND item_id LIKE $1) OR (kind = 'trends' AND item_id = $2) OR (kind = 'dev' AND item_id IN (SELECT id || '|pro' FROM dev_accounts WHERE org_id = $2))", [`${org.id}|%`, org.id]);
  // Reports show what the owner before sold, so they don't pass on.
  await tx.query('DELETE FROM insight_shares WHERE subject_id IN (SELECT id FROM insight_reports WHERE org_id = $1)', [org.id]);
  await tx.query('DELETE FROM insight_reports WHERE org_id = $1', [org.id]);
  const p = await orgPlan(tx, org.id, now);
  if (p) await tx.query("INSERT INTO pay_renewals (user_id, kind, item_id, title, period, ends_at, lang) VALUES ($1, 'org', $2, $3, $4, $5, 'en') ON CONFLICT DO NOTHING", [to, orgPlanId(org.id, p.tier, p.period), `${planNames.org[p.tier]}, ${org.name}`, p.period, p.endsAt.toISOString()]);
}

/** The business ends for everyone in it. */
export async function closeOrg(tx: Db, orgId: string, now: Date): Promise<void> {
  const people = (await orgPeople(tx, orgId)).filter((p) => p.state === 'in');
  await tx.query("DELETE FROM pay_renewals WHERE kind = 'org' AND item_id LIKE $1", [`${orgId}|%`]);
  // Its ads stop and unused ad money goes back the way it came.
  await dropAds(tx, { orgId }, now);
  await dropDev(tx, { orgId }, now);
  await closeCampaigns(tx, orgId, now);
  await closeSurveys(tx, orgId, now);
  await closeProjects(tx, orgId, now);
  await tx.query("DELETE FROM pay_renewals WHERE kind = 'trends' AND item_id = $1", [orgId]);
  await tx.query('DELETE FROM orgs WHERE id = $1', [orgId]);
  for (const p of people) await settlePass(tx, p.user_id, now);
}

/** For Delete account: each business they own goes to its longest-serving admin, or closes. Returns who became an owner. */
export async function leaveAllOrgs(tx: Db, userId: string, now: Date): Promise<Array<{ orgId: string; to: string }>> {
  const handed: Array<{ orgId: string; to: string }> = [];
  for (const o of await tx.query<Org>('SELECT * FROM orgs WHERE owner_id = $1 FOR UPDATE', [userId])) {
    const next = (await tx.query<{ user_id: string }>("SELECT m.user_id FROM org_people m WHERE m.org_id = $1 AND m.role = 'admin' AND m.state = 'in' AND NOT EXISTS (SELECT 1 FROM account_leaving a WHERE a.user_id = m.user_id) ORDER BY m.at LIMIT 1", [o.id]))[0]?.user_id;
    if (next) {
      await handOver(tx, o, next, now);
      handed.push({ orgId: o.id, to: next });
    } else await closeOrg(tx, o.id, now);
  }
  await tx.query('DELETE FROM org_people WHERE user_id = $1', [userId]);
  return handed;
}
