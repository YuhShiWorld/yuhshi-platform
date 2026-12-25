/**
 * YuhPartners' money (registers/yuhpartners.v1.json): whose customer a payment is, the partner's part of it, and adding a
 * month of parts together. A share comes only from a real payment, waits until it can no longer simply be given back, and
 * says nothing about who paid. Everything here is worked out from the orders themselves.
 */
import { accountName, money } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { countsUntil, linkDays, monthStart, paysFor, shareOf, yuhpartners as R, type Programme, type ShareOf } from '@yuhshi/registers/yuhpartners';
import { onPaid, post, type PaidOrder } from './entitlements';
import { notify } from './modules/notifications';
import type { AppContext } from './server';

const DAY = 86_400_000;
type Customer = { userId: string } | { orgId: string };
type Counted = { place_id: string; user_id: string; programme: Programme; first_at: string | Date; until: string | Date | null };

/** Whose customer this is at this moment, or null. Only while the partner is in: a paused or ended one earns nothing new. */
async function countedFor(tx: Db, c: Customer, at: Date): Promise<Counted | null> {
  const [column, id] = 'userId' in c ? ['user_id', c.userId] : ['org_id', c.orgId];
  return (await tx.query<Counted>(
    `SELECT c.place_id, p.user_id, p.programme, c.first_at, c.until FROM partner_customers c JOIN partners p ON p.id = c.place_id
      WHERE c.${column} = $1 AND c.ended_at IS NULL AND (c.until IS NULL OR c.until > $2) AND p.state = 'in'`, [id, at.toISOString()]))[0] ?? null;
}

/** A first payment: if they chose to come through someone's link in time, they are counted from now on. */
async function firstPayment(tx: Db, c: Customer, of: ShareOf, orderId: string, at: Date): Promise<void> {
  const org = 'orgId' in c ? c.orgId : null;
  const payer = 'userId' in c ? c.userId : (await tx.query<{ owner_id: string }>('SELECT owner_id FROM orgs WHERE id = $1', [org]))[0]?.owner_id;
  if (!payer) return;
  // The person who chose the link is the one whose payment it is: for a business, its owner.
  const l = (await tx.query<{ place_id: string; programme: Programme; partner: string }>(
    `SELECT l.place_id, p.programme, p.user_id AS partner FROM partner_links l JOIN partners p ON p.id = l.place_id
      WHERE l.user_id = $1 AND l.opened_at <= $2 AND l.opened_at > $3 AND p.state = 'in' FOR UPDATE OF l`,
    [payer, at.toISOString(), new Date(at.getTime() - linkDays * DAY).toISOString()]))[0];
  if (!l || !paysFor(l.programme, of) || l.partner === payer) return;
  const paidBefore = org
    ? await tx.query("SELECT 1 FROM pay_orders WHERE kind IN ('org', 'ads') AND details->>'orgId' = $1 AND id <> $2 AND paid_at IS NOT NULL LIMIT 1", [org, orderId])
    : await tx.query("SELECT 1 FROM pay_orders WHERE kind = 'plan' AND user_id = $1 AND id <> $2 AND paid_at IS NOT NULL LIMIT 1", [payer, orderId]);
  if (paidBefore.length) return;
  await tx.query('INSERT INTO partner_customers (user_id, org_id, place_id, first_at, until) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING', [org ? null : payer, org, l.place_id, at.toISOString(), countsUntil(l.programme, at)?.toISOString() ?? null]);
}

/** In the payment's own transaction. */
async function noteShare(tx: Db, order: PaidOrder, of: ShareOf): Promise<void> {
  const c: Customer = of === 'plan' ? { userId: order.userId } : { orgId: (order.details as { orgId: string }).orgId };
  await firstPayment(tx, c, of, order.orderId, order.paidAt);
  // What ads used is counted each month (sweepShares): money that isn't used goes back to the business.
  if (of === 'ads' || order.amountMinor <= 0) return;
  const k = await countedFor(tx, c, order.paidAt);
  if (!k || !paysFor(k.programme, of) || k.user_id === order.userId) return;
  const tax = Number((await tx.query<{ n: number }>('SELECT tax_minor AS n FROM pay_orders WHERE id = $1', [order.orderId]))[0]?.n ?? 0);
  const base = order.amountMinor - tax;
  if (base > 0) await addShare(tx, { orderId: order.orderId, part: 'partner', k, base, due: new Date(order.paidAt.getTime() + R.money.waitDays * DAY) });
}
const addShare = (tx: Db, x: { orderId: string; part: string; k: Counted; base: number; due: Date }) =>
  tx.query('INSERT INTO partner_shares (order_id, part, place_id, user_id, base_minor, amount_minor, due_at) VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT DO NOTHING', [x.orderId, x.part, x.k.place_id, x.k.user_id, x.base, shareOf(x.k.programme, x.base), x.due.toISOString()]);

/** Connected once, when the module is made (never while files are still being read). */
let connected = false;
export function connectShares(): void {
  if (connected) return;
  connected = true;
  for (const of of ['plan', 'org', 'ads'] as const) onPaid(of, ({ tx, order }) => noteShare(tx, order, of));
}

/** What a business's ads really used since the last time, for a reseller who brought it. */
async function noteAds(db: Db, before: Date): Promise<void> {
  const part = `ads-${new Date(before.getTime() - 1).toISOString().slice(0, 7)}`;
  const lots = await db.query<{ order_id: string; org_id: string; more: number | string }>(
    `SELECT m.order_id, m.org_id, m.posted_cents - coalesce((SELECT sum(s.base_minor) FROM partner_shares s WHERE s.order_id = m.order_id), 0) AS more
       FROM ad_money m JOIN pay_orders o ON o.id = m.order_id JOIN partner_customers c ON c.org_id = m.org_id AND c.ended_at IS NULL AND m.at >= c.first_at JOIN partners p ON p.id = c.place_id JOIN orgs g ON g.id = m.org_id AND g.owner_id <> p.user_id
      WHERE m.at < $1 AND o.bank_asked_at IS NULL AND coalesce(o.note_why, '') <> 'bank' AND NOT EXISTS (SELECT 1 FROM partner_shares s WHERE s.order_id = m.order_id AND s.part = $2)`, [before.toISOString(), part]);
  for (const l of lots) {
    if (Number(l.more) <= 0) continue;
    const k = await countedFor(db, { orgId: l.org_id }, before);
    if (k && paysFor(k.programme, 'ads')) await addShare(db, { orderId: l.order_id, part, k, base: Number(l.more), due: new Date(before.getTime() - 1) });
  }
}

/**
 * Asked every hour; it has something to do once a month. Every share that was ready before this month began is added to
 * its partner's money in one go, and they are told once. A payment given back has no share; one a bank looks at waits.
 */
export async function sweepShares(ctx: Pick<AppContext, 'db' | 'now'>): Promise<{ added: number; dropped: number }> {
  const now = ctx.now();
  const before = monthStart(now);
  await noteAds(ctx.db, before);
  const out = { added: 0, dropped: 0 };
  const due = await ctx.db.query<{ user_id: string }>("SELECT DISTINCT user_id FROM partner_shares WHERE state = 'waiting' AND due_at < $1", [before.toISOString()]);
  for (const { user_id } of due)
    await ctx.db.transaction(async (tx) => {
      const rows = await tx.query<{ order_id: string; part: string; amount_minor: number; status: string; asked: boolean; why: string | null; partner: string | null }>(
        `SELECT s.order_id, s.part, s.amount_minor, o.status, o.bank_asked_at IS NOT NULL AS asked, o.note_why AS why, p.state AS partner FROM partner_shares s JOIN pay_orders o ON o.id = s.order_id LEFT JOIN partners p ON p.id = s.place_id
          WHERE s.user_id = $1 AND s.state = 'waiting' AND s.due_at < $2 ORDER BY s.order_id, s.part FOR UPDATE OF s`, [user_id, before.toISOString()]);
      let sum = 0;
      for (const r of rows) {
        // While a bank looks, or while the partner is paused, nothing is decided yet.
        if (r.asked || r.partner === 'paused') continue;
        // Money for ads that wasn't used may be on its way back; what was used was used.
        const good = r.partner !== null && r.why !== 'bank' && (r.status === 'paid' || (r.part !== 'partner' && ['refunding', 'refunded'].includes(r.status)));
        await tx.query('UPDATE partner_shares SET state = $3, added_at = $4 WHERE order_id = $1 AND part = $2', [r.order_id, r.part, good ? 'added' : 'dropped', now.toISOString()]);
        if (!good) out.dropped += 1;
        if (!good || r.amount_minor <= 0) continue;
        await tx.query("INSERT INTO pay_seller_credits (order_id, user_id, part, amount_minor, currency, at) VALUES ($1, $2, $3, $4, 'USD', $5) ON CONFLICT (order_id, user_id, part) DO NOTHING", [r.order_id, user_id, r.part, r.amount_minor, now.toISOString()]);
        await post(tx, `${r.order_id}:${r.part}`, r.order_id, [
          { account: accountName('yuhshi', 'partner-shares'), amount: money(r.amount_minor, 'USD') },
          { account: accountName('user', 'ready', user_id), amount: money(-r.amount_minor, 'USD') },
        ], now);
        out.added += 1;
        sum += r.amount_minor;
      }
      if (sum > 0) await notify(tx, { userId: user_id, kind: 'partner-share', subject: `shares:${before.toISOString().slice(0, 7)}`, now });
    });
  return out;
}

/** A bank took the payment back: its shares end. What was sent to a partner stays theirs, and YuhShi bears it (`kept`). */
export async function undoShares(tx: Db, orderId: string, kept: Map<string, number>): Promise<void> {
  await tx.query("UPDATE partner_shares SET state = 'dropped' WHERE order_id = $1 AND state = 'waiting'", [orderId]);
  for (const r of await tx.query<{ user_id: string; n: number | string }>("SELECT user_id, sum(amount_minor) AS n FROM pay_seller_credits WHERE order_id = $1 AND (part = 'partner' OR part LIKE 'ads-%') AND status IN ('paying', 'paid') GROUP BY user_id", [orderId])) {
    const account = accountName('user', 'ready', r.user_id);
    kept.set(account, (kept.get(account) ?? 0) + Number(r.n));
  }
  await tx.query("UPDATE pay_seller_credits SET status = 'back' WHERE order_id = $1 AND (part = 'partner' OR part LIKE 'ads-%') AND status IN ('ready', 'asked-back')", [orderId]);
}

/** Their first payment for this has happened, or a link still waits for it: what the customer is told, and can end. */
export async function cameThrough(db: Db, c: Customer, now: Date): Promise<{ partnerId: string; programme: Programme; until: string | null; paid: boolean } | null> {
  const k = await countedFor(db, c, now);
  if (k) return { partnerId: k.place_id, programme: k.programme, until: k.until ? new Date(k.until).toISOString() : null, paid: true };
  const [column, id] = 'userId' in c ? ['user_id', c.userId] : ['org_id', c.orgId];
  if ((await db.query(`SELECT 1 FROM partner_customers WHERE ${column} = $1`, [id])).length) return null;
  const owner = 'userId' in c ? c.userId : (await db.query<{ owner_id: string }>('SELECT owner_id FROM orgs WHERE id = $1', [c.orgId]))[0]?.owner_id;
  const l = (await db.query<{ place_id: string; programme: Programme; opened_at: string | Date; partner: string }>("SELECT l.place_id, p.programme, l.opened_at, p.user_id AS partner FROM partner_links l JOIN partners p ON p.id = l.place_id WHERE l.user_id = $1 AND p.state = 'in'", [owner]))[0];
  const until = l && new Date(new Date(l.opened_at).getTime() + linkDays * DAY);
  if (!l || !until || until <= now || l.partner === owner || !paysFor(l.programme, 'userId' in c ? 'plan' : 'org')) return null;
  const paidBefore = 'userId' in c
    ? await db.query("SELECT 1 FROM pay_orders WHERE kind = 'plan' AND user_id = $1 AND paid_at IS NOT NULL LIMIT 1", [c.userId])
    : await db.query("SELECT 1 FROM pay_orders WHERE kind IN ('org', 'ads') AND details->>'orgId' = $1 AND paid_at IS NOT NULL LIMIT 1", [c.orgId]);
  return paidBefore.length ? null : { partnerId: l.place_id, programme: l.programme, until: until.toISOString(), paid: false };
}
