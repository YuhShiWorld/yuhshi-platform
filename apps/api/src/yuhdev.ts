/**
 * YuhDev and YuhAPI behind their screens (registers/yuhdev.v1.json): an account's allowance, the money added before, one
 * call counted, and what is on yuhshi.com for everyone, said in the shapes the register promises.
 */
import { createHash } from 'node:crypto';
import { accountName, ecosystemNames, money, type PriceBand } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { callsStepMilli, charsStepMilli, devItem, included, MILLI, proCents, yuhdev as R, type DevTier } from '@yuhshi/registers/yuhdev';
import { bandOf } from './billing-plans';
import { CantGive, onPaid, onPrice, post } from './entitlements';
import { notify } from './modules/notifications';
import { orgById, roleIn } from './orgs';
import { chargeOf, giveBack } from './refunds';
import type { AppContext } from './server';

const DAY = 86_400_000;
const MINUTE = 60_000;
export type DevAccount = {
  id: string; user_id: string; org_id: string | null; what: string; month: string; calls: number; chars: number; minute: string | Date | null; minute_n: number; calls_left: number; chars_left: number;
  pro_until: string | Date | null; near_month: string | null; out_month: string | null; off_at: string | Date | null; off_reason: string | null; off_note: string | null; created_at: string | Date;
};
export const hashKey = (key: string): string => createHash('sha256').update(key).digest('hex');
export const monthOf = (now: Date): string => now.toISOString().slice(0, 7);
export const tierOf = (a: Pick<DevAccount, 'pro_until'>, now: Date): DevTier => (a.pro_until && new Date(a.pro_until) > now ? 'pro' : 'free');
export const devAccount = async (db: Db, id: string): Promise<DevAccount | null> => (await db.query<DevAccount>('SELECT * FROM dev_accounts WHERE id = $1', [id]))[0] ?? null;
/** Who pays for it: the person, or the business's owner. Null when neither is there any more. */
export async function payerOf(db: Db, a: Pick<DevAccount, 'user_id' | 'org_id'>): Promise<string | null> {
  return a.org_id ? ((await orgById(db, a.org_id))?.owner_id ?? null) : a.user_id;
}
/** What someone may do with an account: a business's admins look after keys, and only its owner sees and moves money. */
export async function devRole(db: Db, a: Pick<DevAccount, 'user_id' | 'org_id'>, userId: string): Promise<'owner' | 'admin' | null> {
  if (!a.org_id) return a.user_id === userId ? 'owner' : null;
  const r = await roleIn(db, a.org_id, userId);
  return r === 'owner' || r === 'admin' ? r : null;
}
export async function bandFor(db: Db, a: Pick<DevAccount, 'user_id' | 'org_id'>): Promise<PriceBand> {
  const payer = await payerOf(db, a);
  return bandOf((await db.query<{ country: string | null }>('SELECT country FROM users WHERE id = $1', [payer]))[0]?.country);
}

// ---- Money ----

onPrice('dev', async (ctx, id, buyerId) => {
  const item = devItem(id);
  const a = item && (await devAccount(ctx.db, item.accountId));
  if (!item || !a || (await payerOf(ctx.db, a)) !== buyerId) return { refuse: 'This isn’t available.', code: 'notFound' };
  if (a.off_at) return { refuse: 'YuhShi switched this off. Write to us in YuhSupport first.', code: 'conflict' };
  const name = a.org_id ? (await orgById(ctx.db, a.org_id))!.name : null;
  const titled = (x: string) => (name ? `${x}, ${name}` : x);
  if (item.what === 'pro') return { title: titled(ecosystemNames.dev.pro), amountMinor: proCents(await bandFor(ctx.db, a)), renews: true, details: { accountId: a.id } };
  return { title: titled('YuhDev'), amountMinor: item.cents, details: { accountId: a.id, cents: item.cents } };
});
onPaid('dev', async ({ tx, order }) => {
  const d = order.details as { accountId: string; cents?: number };
  if (!(await tx.query('SELECT 1 FROM dev_accounts WHERE id = $1 FOR UPDATE', [d.accountId])).length) throw new CantGive('This developer account was closed while this was being paid.', 'gone');
  if (!d.cents) return void (await tx.query('UPDATE dev_accounts SET pro_until = greatest(coalesce(pro_until, $2), $2), pro_order = $3 WHERE id = $1', [d.accountId, order.until!.toISOString(), order.orderId]));
  await tx.query('INSERT INTO dev_money (order_id, account_id, user_id, paid_cents, left_milli, at) VALUES ($1, $2, $3, $4, $5, $6)', [order.orderId, d.accountId, order.userId, d.cents, d.cents * MILLI, order.paidAt.toISOString()]);
  // Not YuhShi's income until it was used.
  await post(tx, `${order.orderId}:dev-kept`, order.orderId, [
    { account: accountName('yuhshi', 'sales-dev'), amount: money(order.amountMinor, order.currency) },
    { account: accountName('yuhshi', 'dev-unused'), amount: money(-order.amountMinor, order.currency) },
  ], order.paidAt);
});

export async function devMoney(db: Db, accountId: string, now: Date): Promise<{ leftMilli: number; backCents: number }> {
  const r = (await db.query<{ n: string | number; back: string | number }>(
    `SELECT coalesce(sum(m.left_milli), 0) AS n, coalesce(sum(floor(m.left_milli / ${MILLI}.0)) FILTER (WHERE m.at > $2 AND o.status = 'paid'), 0) AS back FROM dev_money m JOIN pay_orders o ON o.id = m.order_id WHERE m.account_id = $1`,
    [accountId, new Date(now.getTime() - R.money.backDays * DAY).toISOString()],
  ))[0]!;
  return { leftMilli: Number(r.n), backCents: Number(r.back) };
}
type Lot = { order_id: string; paid_cents: number; left_milli: string | number; posted_cents: number };
async function ledgerUsed(tx: Db, l: Lot, now: Date): Promise<void> {
  const used = l.paid_cents - Math.ceil(Number(l.left_milli) / MILLI);
  const more = used - l.posted_cents;
  if (more <= 0) return;
  await post(tx, `${l.order_id}:dev-used-${used}`, l.order_id, [
    { account: accountName('yuhshi', 'dev-unused'), amount: money(more, 'USD') },
    { account: accountName('yuhshi', 'dev'), amount: money(-more, 'USD') },
  ], now);
  await tx.query('UPDATE dev_money SET posted_cents = $2 WHERE order_id = $1', [l.order_id, used]);
}
/** What was used is written in the ledger (hourly; a repeat changes nothing). */
export async function sweepDev(ctx: Pick<AppContext, 'db' | 'now'>): Promise<{ booked: number }> {
  let booked = 0;
  for (const l of await ctx.db.query<{ order_id: string }>(`SELECT order_id FROM dev_money WHERE back_cents = 0 AND paid_cents - posted_cents > ceil(left_milli / ${MILLI}.0) LIMIT 500`))
    await ctx.db.transaction(async (tx) => {
      const x = (await tx.query<Lot & { back_cents: number }>('SELECT * FROM dev_money WHERE order_id = $1 FOR UPDATE', [l.order_id]))[0]!;
      if (x.back_cents) return;
      await ledgerUsed(tx, x, ctx.now());
      booked += 1;
    });
  return { booked };
}
/** Unused money starts on its way back, each payment the way it came. Returns the payments to ask the partner about. */
export async function startDevBack(tx: Db, accountId: string, now: Date): Promise<string[]> {
  const lots = await tx.query<Lot & { amount_minor: number; currency: string; charge_minor: number | string | null; charge_currency: string | null }>(
    `SELECT m.order_id, m.paid_cents, m.left_milli, m.posted_cents, o.amount_minor, o.currency, o.charge_minor, o.charge_currency FROM dev_money m JOIN pay_orders o ON o.id = m.order_id
      WHERE m.account_id = $1 AND m.left_milli >= ${MILLI} AND m.at > $2 AND o.status = 'paid' ORDER BY m.at FOR UPDATE OF m`,
    [accountId, new Date(now.getTime() - R.money.backDays * DAY).toISOString()],
  );
  for (const l of lots) {
    // Whole cents go back; a started cent counts as used.
    const cents = Math.floor(Number(l.left_milli) / MILLI);
    await ledgerUsed(tx, { ...l, left_milli: cents * MILLI }, now);
    const paid = chargeOf(l);
    const back = cents === l.paid_cents ? paid.minor : Math.floor((paid.minor * cents) / l.paid_cents);
    await tx.query('UPDATE dev_money SET left_milli = 0, back_cents = $2 WHERE order_id = $1', [l.order_id, cents]);
    await tx.query("UPDATE pay_orders SET status = 'refunding', back_minor = $2, back_currency = $3, back_usd_minor = $4 WHERE id = $1", [l.order_id, back, paid.currency, cents]);
    await tx.query('UPDATE pay_owned SET removed_at = $2 WHERE order_id = $1 AND removed_at IS NULL', [l.order_id, now.toISOString()]);
    await post(tx, `${l.order_id}:dev-back`, l.order_id, [
      { account: accountName('yuhshi', 'dev-unused'), amount: money(cents, 'USD') },
      { account: accountName('yuhshi', 'to-give-back'), amount: money(-cents, 'USD') },
    ], now);
  }
  return lots.map((l) => l.order_id);
}
export async function giveDevBack(ctx: AppContext, accountId: string): Promise<number> {
  const going = await ctx.db.transaction((tx) => startDevBack(tx, accountId, ctx.now()));
  for (const id of going) await giveBack(ctx, id).catch(() => undefined);
  return going.length;
}
/** The person leaves, or the business closes: keys end at once and unused money goes back. */
export async function dropDev(tx: Db, of: { userId: string } | { orgId: string }, now: Date): Promise<void> {
  const [where, id] = 'userId' in of ? ['user_id = $1 AND org_id IS NULL', of.userId] : ['org_id = $1', of.orgId];
  for (const a of await tx.query<{ id: string }>(`SELECT id FROM dev_accounts WHERE ${where} FOR UPDATE`, [id])) {
    await startDevBack(tx, a.id, now);
    await tx.query("DELETE FROM pay_renewals WHERE kind = 'dev' AND item_id LIKE $1", [`${a.id}|%`]);
    await tx.query('DELETE FROM dev_accounts WHERE id = $1', [a.id]);
  }
}

// ---- One call ----

export type Refused = { status: 401 | 402 | 403 | 429; code: string; message: string; retryAfter?: number };
export type Caller = { account: DevAccount | null; test: boolean; keyId: string };
const NO_KEY: Refused = { status: 401, code: 'unauthenticated', message: 'Send your key as "Authorization: Bearer yk_…". If you did, it is wrong or has ended.' };

/** Whose key this is. Says the same for a wrong key and one that ended. */
export async function callerOf(db: Db, header: string | undefined): Promise<Caller | Refused> {
  const key = /^Bearer (yk_(?:live|test)_[A-Za-z0-9_-]{43})$/.exec(header ?? '')?.[1];
  const k = key && (await db.query<{ id: string; account_id: string; test: boolean }>('SELECT id, account_id, test FROM dev_keys WHERE hash = $1', [hashKey(key)]))[0];
  if (!k) return NO_KEY;
  const account = (await devAccount(db, k.account_id))!;
  if (account.off_at) return { status: 403, code: 'forbidden', message: 'YuhShi switched this developer account off. Open YuhDev to read why.' };
  return { account, test: k.test, keyId: k.id };
}

/**
 * Counts one call, and `chars` characters to translate, in one step: the minute's limit, then the month's free part, then
 * what is left of a paid step, then the next step from the money added before. Refused, nothing is counted.
 */
export async function count(db: Db, c: Caller, chars: number, now: Date): Promise<Refused | null> {
  const minute = new Date(Math.floor(now.getTime() / MINUTE) * MINUTE);
  const wait = Math.max(1, Math.ceil((minute.getTime() + MINUTE - now.getTime()) / 1000));
  const slow = (n: number): Refused => ({ status: 429, code: 'rateLimited', message: `That is more than ${n} calls in a minute. Wait a moment.`, retryAfter: wait });
  return db.transaction(async (tx) => {
    const a = (await tx.query<DevAccount>('SELECT * FROM dev_accounts WHERE id = $1 FOR UPDATE', [c.account!.id]))[0];
    if (!a) return NO_KEY;
    const today = now.toISOString().slice(0, 10);
    const tier = tierOf(a, now);
    const n = a.minute && new Date(a.minute).getTime() === minute.getTime() ? a.minute_n : 0;
    const most = c.test ? R.limits.perMinute.test : R.limits.perMinute[tier];
    if (n >= most) return slow(most);
    const seen = () => tx.query('UPDATE dev_keys SET used_on = $2 WHERE id = $1 AND used_on IS DISTINCT FROM $2', [c.keyId, today]);
    if (c.test) {
      await tx.query('UPDATE dev_accounts SET minute = $2, minute_n = $3 WHERE id = $1', [a.id, minute.toISOString(), n + 1]);
      await seen();
      return null;
    }
    const month = monthOf(now);
    const used = a.month === month ? { calls: a.calls, chars: a.chars } : { calls: 0, chars: 0 };
    const free = included(tier);
    /** How much of `want` the free part doesn't cover, and how many new steps that takes. */
    const paid = (want: number, had: number, freeOf: number, left: number, step: number) => {
      const beyond = Math.max(0, had + want - Math.max(freeOf, had));
      const steps = Math.ceil(Math.max(0, beyond - left) / step);
      return { left: left + steps * step - beyond, steps };
    };
    const calls = paid(1, used.calls, free.calls, a.calls_left, R.money.callsStep);
    const words = paid(chars, used.chars, free.chars, a.chars_left, R.money.charsStep);
    const spent = (calls.steps ? calls.steps * callsStepMilli(await bandFor(tx, a)) : 0) + words.steps * charsStepMilli;
    let cost = spent;
    const payer = await payerOf(tx, a);
    if (cost) {
      // The oldest money first, only from payments that stand.
      const lots = await tx.query<{ order_id: string; left_milli: string | number }>("SELECT m.order_id, m.left_milli FROM dev_money m JOIN pay_orders o ON o.id = m.order_id WHERE m.account_id = $1 AND m.left_milli > 0 AND o.status = 'paid' AND o.bank_asked_at IS NULL ORDER BY m.at, m.order_id FOR UPDATE OF m", [a.id]);
      if (lots.reduce((s, l) => s + Number(l.left_milli), 0) < cost) {
        if (payer && a.out_month !== month) {
          await tx.query('UPDATE dev_accounts SET out_month = $2 WHERE id = $1', [a.id, month]);
          await notify(tx, { userId: payer, kind: 'dev-out', subject: `${a.id}:${month}`, now });
        }
        return { status: 402, code: 'payment', message: `This month’s free ${calls.steps ? 'calls' : 'characters'} are used, and there is no money left. Add some in YuhDev.` };
      }
      for (const l of lots) {
        const take = Math.min(cost, Number(l.left_milli));
        if (!take) break;
        await tx.query('UPDATE dev_money SET left_milli = left_milli - $2 WHERE order_id = $1', [l.order_id, take]);
        cost -= take;
      }
    }
    const after = { calls: used.calls + 1, chars: used.chars + chars };
    const near = payer && a.near_month !== month && (after.calls >= free.calls * R.tell.nearShare || after.chars >= free.chars * R.tell.nearShare);
    await tx.query('UPDATE dev_accounts SET month = $2, calls = $3, chars = $4, minute = $5, minute_n = $6, calls_left = $7, chars_left = $8, near_month = CASE WHEN $9 THEN $2 ELSE near_month END WHERE id = $1', [a.id, month, after.calls, after.chars, minute.toISOString(), n + 1, calls.left, words.left, Boolean(near)]);
    if (near) await notify(tx, { userId: payer!, kind: 'dev-near', subject: `${a.id}:${month}`, now });
    await tx.query('INSERT INTO dev_days (account_id, day, calls, chars, milli) VALUES ($1, $2, 1, $3, $4) ON CONFLICT (account_id, day) DO UPDATE SET calls = dev_days.calls + 1, chars = dev_days.chars + $3, milli = dev_days.milli + $4', [a.id, today, chars, spent]);
    await seen();
    return null;
  });
}
/** Words that couldn't be translated after all are given back: to the paid step first, so nothing paid is lost. */
export async function uncount(db: Db, accountId: string, chars: number, now: Date): Promise<void> {
  await db.transaction(async (tx) => {
    const a = (await tx.query<DevAccount>('SELECT * FROM dev_accounts WHERE id = $1 FOR UPDATE', [accountId]))[0];
    if (!a || a.month !== monthOf(now)) return;
    const beyond = Math.min(chars, Math.max(0, a.chars - included(tierOf(a, now)).chars));
    await tx.query('UPDATE dev_accounts SET chars = greatest(0, chars - $2), chars_left = chars_left + $3 WHERE id = $1', [a.id, chars, beyond]);
    await tx.query('UPDATE dev_days SET chars = greatest(0, chars - $3) WHERE account_id = $1 AND day = $2', [a.id, now.toISOString().slice(0, 10), chars]);
  });
}
