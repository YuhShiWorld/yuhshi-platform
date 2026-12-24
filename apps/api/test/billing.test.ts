/** The one checkout and the money doors (registers/billing.v1.json; claude/build-split-m1-m5.md). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { entitlements, onPaid, onPrice } from '../src/entitlements';
import { sweepOrders, sweepPlans } from '../src/modules/billing';
import { buildServer, type AppContext } from '../src/server';

let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let pay: TestPaymentsProvider;
let clock: Date;
const ctx = () => ({ db, now: () => clock, providers: { payments: pay }, environment: 'test' }) as unknown as AppContext;

// A stand-in for M3's listings: sold by the person named in the id, delivered at once, one that breaks.
const delivered: string[] = [];
let breaks = false;
// YuhMarket's own prices stay out of this file, so the stand-in can take their place.
vi.mock('../src/market/money', () => ({ marketMoneyModule: () => async () => undefined }));
onPrice('listing', async (_ctx, id) => (id.startsWith('gone') ? { refuse: 'This listing isn’t for sale any more.', code: 'notFound' } : { title: 'Cloth patterns', amountMinor: 1999, sellerId: id.split('|')[1]!, sellerShare: 0.9, details: { version: 3 } }));
onPaid('listing', async ({ tx, order }) => {
  if (breaks) throw new Error('the library is down');
  await tx.query('SELECT 1');
  delivered.push(`${order.orderId} ${order.details.version}`);
});

async function start(environment: 'test' | 'live' = 'test') {
  app = await buildServer({ db, providers: { email: mail, ageCheck: new TestAgeCheckProvider(), payments: pay, textMessages: new TestTextMessageProvider(), imageScan: new TestImageScanner() }, siteOrigin: 'https://yuhshi.com', now: () => clock, environment });
}
beforeEach(async () => {
  clock = new Date('2026-12-01T10:00:00.000Z');
  delivered.length = 0;
  breaks = false;
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  pay = new TestPaymentsProvider();
  await start();
});
afterEach(async () => {
  await app.close();
  await db.close();
});

type Who = { userId: string; h: { authorization: string } };
async function member(email: string, country = 'US', phone = true): Promise<Who> {
  await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email } });
  const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
  const r = (await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } })).json() as { userId: string; sessionToken: string };
  await db.query('UPDATE users SET country = $2, email_confirmed_at = $3, phone_confirmed_at = $4, age_checked_at = $3 WHERE id = $1', [r.userId, country, clock.toISOString(), phone ? clock.toISOString() : null]);
  return { userId: r.userId, h: { authorization: `Bearer ${r.sessionToken}` } };
}
const price = async (u: Who, kind: string, id: string) => (await app.inject({ url: `/v1/pay/price?kind=${kind}&id=${encodeURIComponent(id)}`, headers: u.h })).json();
let n = 0;
const order = async (u: Who, kind: string, id: string, seenMinor?: number, key = `try-key-${++n}`) => {
  const seen = seenMinor ?? (await price(u, kind, id)).amountMinor;
  return app.inject({ method: 'POST', url: '/v1/pay/orders', headers: u.h, payload: { kind, id, key, seenMinor: seen } });
};
const look = async (u: Who, orderId: string) => (await app.inject({ url: `/v1/pay/orders/${orderId}`, headers: u.h })).json();
/** Long after: people are still signed in. */
async function later(at: string) {
  clock = new Date(at);
  await db.query('UPDATE sessions SET expires_at = $1', [new Date(clock.getTime() + 86_400_000).toISOString()]);
}
const refOf = async (orderId: string) => (await db.query<{ partner_ref: string }>('SELECT partner_ref FROM pay_orders WHERE id = $1', [orderId]))[0]!.partner_ref;
async function bought(u: Who, kind: string, id: string) {
  const o = (await order(u, kind, id)).json();
  if (o.status === 'waiting') pay.succeed(await refOf(o.orderId));
  return look(u, o.orderId);
}
const plan = async (u: Who) => entitlements(ctx()).planOf(u.userId);
const balance = async () => (await db.query<{ n: string | null }>('SELECT coalesce(sum(amount_minor), 0) AS n FROM pay_ledger'))[0]!.n;
const account = async (name: string) => Number((await db.query<{ n: string }>('SELECT coalesce(sum(amount_minor), 0) AS n FROM pay_ledger WHERE account = $1', [name]))[0]!.n);

describe('prices', () => {
  it('come from the server, in the buyer’s price band', async () => {
    const us = await member('us@example.com');
    expect(await price(us, 'plan', 'plus:monthly')).toMatchObject({ title: 'YuhPass Plus', amountMinor: 999, currency: 'USD', period: 'monthly', owned: false, open: true, test: true, missing: [] });
    const rw = await member('rw@example.com', 'RW');
    // Band D: a fifth of the price, on a price people expect.
    expect((await price(rw, 'plan', 'plus:monthly')).amountMinor).toBe(199);
    expect(await price(us, 'plan', 'life')).toMatchObject({ amountMinor: 49900, founders: true, period: 'once' });
    expect((await app.inject({ url: '/v1/pay/price?kind=plan&id=gold:monthly', headers: us.h })).statusCode).toBe(404);
    expect((await app.inject({ url: '/v1/pay/price?kind=horse&id=1', headers: us.h })).statusCode).toBe(422);
  });

  it('a price that changed since it was shown starts nothing', async () => {
    const u = await member('a@example.com');
    const r = await order(u, 'plan', 'plus:monthly', 499);
    expect(r.statusCode).toBe(409);
    expect(r.json().field).toBe('price');
    expect(await db.query('SELECT 1 FROM pay_orders')).toHaveLength(0);
  });

  it('a kind nobody sells yet says so', async () => {
    const u = await member('a@example.com');
    const r = await app.inject({ url: '/v1/pay/price?kind=ticket&id=zzz_1', headers: u.h });
    expect(r.statusCode).toBe(403);
    expect(r.json().code).toBe('notOpenYet');
  });
});

describe('paying', () => {
  it('gives the plan only once the partner says it is paid', async () => {
    const u = await member('a@example.com');
    const o = (await order(u, 'plan', 'plus:monthly')).json();
    expect(o).toMatchObject({ status: 'waiting', amountMinor: 999, test: true });
    expect((await look(u, o.orderId)).status).toBe('waiting');
    expect(await plan(u)).toBe('free');
    pay.succeed(await refOf(o.orderId));
    expect(await look(u, o.orderId)).toMatchObject({ status: 'paid', next: null });
    expect(await plan(u)).toBe('plus');
    expect(await entitlements(ctx()).owns(u.userId, 'plan', 'plus:yearly')).toBe(true);
    expect(await entitlements(ctx()).owns(u.userId, 'plan', 'pro')).toBe(false);
    // Asking again, and the clock's round, change nothing.
    await look(u, o.orderId);
    await sweepOrders(ctx());
    expect(await account('provider:receivable')).toBe(999);
    expect(await account('yuhshi:sales-plan')).toBe(-999);
    expect(Number(await balance())).toBe(0);
    expect((await app.inject({ url: '/v1/me/orders', headers: u.h })).json().items).toHaveLength(1);
  });

  it('the same try twice is one order, and another person never sees it', async () => {
    const u = await member('a@example.com');
    const one = (await order(u, 'plan', 'plus:monthly', 999, 'same-key-1')).json();
    const two = (await order(u, 'plan', 'plus:monthly', 999, 'same-key-1')).json();
    expect(two.orderId).toBe(one.orderId);
    expect(await db.query('SELECT 1 FROM pay_orders')).toHaveLength(1);
    expect((await order(u, 'plan', 'pro:monthly', 2499, 'same-key-1')).statusCode).toBe(409);
    const other = await member('b@example.com');
    expect((await app.inject({ url: `/v1/pay/orders/${one.orderId}`, headers: other.h })).statusCode).toBe(404);
    expect((await app.inject({ method: 'POST', url: `/v1/pay/orders/${one.orderId}/test-pay`, headers: other.h })).statusCode).toBe(404);
  });

  it('a payment finished after the app closed is given by the clock', async () => {
    const u = await member('a@example.com');
    const o = (await order(u, 'plan', 'max:yearly')).json();
    pay.succeed(await refOf(o.orderId));
    expect(await sweepOrders(ctx())).toEqual({ checked: 1, problems: 0 });
    expect(await plan(u)).toBe('max');
  });

  it('an order left alone runs out, and still counts if it was paid after all', async () => {
    const u = await member('a@example.com');
    const o = (await order(u, 'plan', 'plus:monthly')).json();
    clock = new Date(clock.getTime() + 25 * 3_600_000);
    await sweepOrders(ctx());
    expect((await db.query<{ status: string }>('SELECT status FROM pay_orders'))[0]!.status).toBe('expired');
    pay.succeed(await refOf(o.orderId));
    expect((await look(u, o.orderId)).status).toBe('paid');
    expect(await plan(u)).toBe('plus');
  });

  it('another amount than the order’s gives nothing and goes to a person', async () => {
    const u = await member('a@example.com');
    const o = (await order(u, 'plan', 'max:monthly')).json();
    const intent = await pay.getIntent(await refOf(o.orderId));
    intent.amount = { minor: 1, currency: 'USD' };
    intent.status = 'succeeded';
    expect((await look(u, o.orderId)).status).toBe('needs-attention');
    expect(await plan(u)).toBe('free');
  });

  it('the partner not answering charges nothing, and the same try carries on', async () => {
    const u = await member('a@example.com');
    const real = pay.createIntent.bind(pay);
    pay.createIntent = async () => { throw new Error('down'); };
    const r = await order(u, 'plan', 'plus:monthly', 999, 'keep-key-1');
    expect(r.statusCode).toBe(503);
    pay.createIntent = real;
    expect((await order(u, 'plan', 'plus:monthly', 999, 'keep-key-1')).json().status).toBe('waiting');
    expect(await db.query('SELECT 1 FROM pay_orders')).toHaveLength(1);
  });

  it('needs a confirmed email and phone, and waits after a recovery', async () => {
    const u = await member('a@example.com', 'US', false);
    expect((await price(u, 'plan', 'plus:monthly')).missing).toEqual(['phone']);
    expect((await order(u, 'plan', 'plus:monthly')).json().code).toBe('contactsNeeded');
    const v = await member('b@example.com');
    await db.query('UPDATE users SET restricted_until = $2 WHERE id = $1', [v.userId, new Date(clock.getTime() + 3_600_000).toISOString()]);
    expect((await order(v, 'plan', 'plus:monthly')).json().code).toBe('restricted');
  });

  it('live payments stay closed until the country is open to money, and there is no test button', async () => {
    const u = await member('a@example.com');
    await app.close();
    await start('live');
    expect((await price(u, 'plan', 'plus:monthly')).open).toBe(false);
    expect((await order(u, 'plan', 'plus:monthly')).json().code).toBe('notOpenYet');
    expect((await app.inject({ method: 'POST', url: '/v1/pay/orders/ord_1/test-pay', headers: u.h })).json().message).toBe('There is nothing here.');
  });
});

describe('plans', () => {
  it('moving up takes off the unused part and starts a new period', async () => {
    const u = await member('a@example.com');
    await bought(u, 'plan', 'plus:monthly');
    clock = new Date('2026-12-17T10:00:00.000Z');
    // 15 of 31 days left of $9.99: $4.83 comes off $24.99.
    expect(await price(u, 'plan', 'pro:monthly')).toMatchObject({ fullMinor: 2499, creditMinor: 483, amountMinor: 2016, extraDays: 0 });
    await bought(u, 'plan', 'pro:monthly');
    expect(await plan(u)).toBe('pro');
    const p = (await db.query<{ ends_at: string; paid_minor: number }>('SELECT ends_at, paid_minor FROM pay_plans'))[0]!;
    expect(new Date(p.ends_at).toISOString()).toBe('2027-01-17T10:00:00.000Z');
    expect(p.paid_minor).toBe(2499);
  });

  it('when the unused part is worth more than the price, the rest becomes days and nothing is charged', async () => {
    const u = await member('a@example.com');
    await bought(u, 'plan', 'pro:yearly');
    const q = await price(u, 'plan', 'max:monthly');
    expect(q).toMatchObject({ amountMinor: 0, creditMinor: 3499 });
    expect(q.extraDays).toBe(Math.floor(((19999 - 3499) / 3499) * 31));
    expect(await bought(u, 'plan', 'max:monthly')).toMatchObject({ status: 'paid', amountMinor: 0 });
    expect(await plan(u)).toBe('max');
  });

  it('never sells a step down, or anything after Life', async () => {
    const u = await member('a@example.com');
    await bought(u, 'plan', 'max:monthly');
    expect((await app.inject({ url: '/v1/pay/price?kind=plan&id=plus:monthly', headers: u.h })).statusCode).toBe(409);
    expect((await price(u, 'plan', 'fam:monthly')).title).toBe('YuhPass Fam');
    await bought(u, 'plan', 'life');
    expect((await price(u, 'plan', 'life')).note).toContain('nothing more to pay');
    clock = new Date('2036-12-01T10:00:00.000Z');
    await sweepPlans(ctx());
    expect(await plan(u)).toBe('life');
  });

  it('the same plan again adds its time after the running period, and nothing is lost', async () => {
    const u = await member('a@example.com');
    await bought(u, 'plan', 'plus:monthly');
    clock = new Date('2026-12-20T10:00:00.000Z');
    expect(await price(u, 'plan', 'plus:yearly')).toMatchObject({ owned: true, amountMinor: 7999, creditMinor: 0, startsAt: '2027-01-01T10:00:00.000Z' });
    await bought(u, 'plan', 'plus:yearly');
    const p = (await db.query<{ started_at: string; ends_at: string; paid_minor: number }>('SELECT started_at, ends_at, paid_minor FROM pay_plans'))[0]!;
    expect(new Date(p.ends_at).toISOString()).toBe('2028-01-01T10:00:00.000Z');
    expect(p.paid_minor).toBe(999 + 7999);
    await later('2027-06-01T10:00:00.000Z');
    await sweepPlans(ctx());
    expect(await plan(u)).toBe('plus');
    // Two years ahead is enough: more can be added later.
    await bought(u, 'plan', 'plus:yearly');
    expect((await price(u, 'plan', 'plus:yearly')).note).toContain('already paid well ahead');
  });

  it('two plans paid at once: the second goes to a person, never lost and never given twice', async () => {
    const u = await member('a@example.com');
    const a = (await order(u, 'plan', 'plus:monthly')).json();
    const b = (await order(u, 'plan', 'pro:monthly')).json();
    pay.succeed(await refOf(a.orderId));
    pay.succeed(await refOf(b.orderId));
    await sweepOrders(ctx());
    expect(await plan(u)).toBe('plus');
    expect((await look(u, b.orderId)).status).toBe('needs-attention');
  });

  it('ends with its period, and a plan staff gave is left alone', async () => {
    const u = await member('a@example.com');
    const v = await member('b@example.com');
    await db.query("UPDATE users SET pass_plan = 'max' WHERE id = $1", [v.userId]);
    await bought(u, 'plan', 'plus:monthly');
    clock = new Date('2026-12-31T10:00:00.000Z');
    await sweepPlans(ctx());
    expect(await plan(u)).toBe('plus');
    clock = new Date('2027-01-01T10:00:00.000Z');
    expect(await sweepPlans(ctx())).toEqual({ ended: 1 });
    expect(await plan(u)).toBe('free');
    expect(await plan(v)).toBe('max');
  });

  it('YuhPub Hours add to this month’s minutes, from Plus up', async () => {
    const u = await member('a@example.com');
    expect((await app.inject({ url: '/v1/pay/price?kind=hours&id=liveHours', headers: u.h })).json().message).toContain('Plus and above');
    await bought(u, 'plan', 'plus:monthly');
    await bought(u, 'hours', 'liveHours');
    await bought(u, 'hours', 'liveHours');
    expect((await db.query<{ minutes: number }>('SELECT minutes FROM pub_hour_credits')).map((r) => r.minutes)).toEqual([600, 600]);
  });
});

describe('what other people sell', () => {
  it('keeps the seller’s part with the partner until the buyer has received it', async () => {
    const seller = await member('s@example.com');
    const u = await member('a@example.com');
    const id = `lst|${seller.userId}`;
    const o = await bought(u, 'listing', id);
    expect(o.status).toBe('paid');
    expect(delivered).toEqual([`${o.orderId} 3`]);
    expect(await entitlements(ctx()).owns(u.userId, 'listing', id)).toBe(true);
    expect(await account(`user:${seller.userId}:held`)).toBe(-1799);
    expect(await account('yuhshi:fees')).toBe(-200);
    const credit = (amount: number, userId = seller.userId) => entitlements(ctx()).creditSeller({ userId, kind: 'listing', id: o.orderId, amount, currency: 'USD' });
    await expect(credit(1800)).rejects.toThrow('more than the seller');
    await expect(credit(1799, u.userId)).rejects.toThrow('did not sell');
    expect(await credit(1799)).toEqual({ credited: true });
    expect(await credit(1799)).toEqual({ credited: false });
    expect(await account(`user:${seller.userId}:held`)).toBe(0);
    expect(await account(`user:${seller.userId}:ready`)).toBe(-1799);
    expect(Number(await balance())).toBe(0);
    // Bought once: the listing is theirs.
    expect((await order(u, 'listing', id, 1999)).statusCode).toBe(409);
  });

  it('nobody buys from themselves, and what is no longer for sale says so', async () => {
    const seller = await member('s@example.com');
    expect((await price(seller, 'listing', `lst|${seller.userId}`)).message).toContain('This is yours');
    expect((await price(seller, 'listing', 'gone')).message).toContain('isn’t for sale');
  });

  it('when giving it fails, the payment isn’t half kept: it is tried again', async () => {
    const seller = await member('s@example.com');
    const u = await member('a@example.com');
    const o = (await order(u, 'listing', `lst|${seller.userId}`)).json();
    pay.succeed(await refOf(o.orderId));
    breaks = true;
    expect(await look(u, o.orderId)).toMatchObject({ status: 'waiting', asked: false });
    expect(await db.query('SELECT 1 FROM pay_ledger')).toHaveLength(0);
    breaks = false;
    expect(await sweepOrders(ctx())).toEqual({ checked: 1, problems: 0 });
    expect((await look(u, o.orderId)).status).toBe('paid');
    expect(delivered).toHaveLength(1);
  });
});

describe('the Plans screen and YuhPass Fam', () => {
  const plans = async (u: Who) => (await app.inject({ url: '/v1/pay/plans', headers: u.h })).json();
  const invite = (u: Who, to: Who) => app.inject({ method: 'POST', url: '/v1/me/family/invite', headers: u.h, payload: { userId: to.userId } });
  const answer = (u: Who, from: Who, yes: boolean) => app.inject({ method: 'POST', url: '/v1/me/family/answer', headers: u.h, payload: { ownerId: from.userId, yes } });
  const mutual = async (a: Who, b: Who) => {
    for (const [x, y] of [[a, b], [b, a]] as const) await db.query('INSERT INTO keep_up (user_id, creator_id, at) VALUES ($1, $2, $3)', [x.userId, y.userId, clock.toISOString()]);
  };

  it('says every plan’s price for this person, and until when theirs runs', async () => {
    const u = await member('a@example.com', 'RW');
    const free = await plans(u);
    expect(free).toMatchObject({ plan: 'free', endsAt: null, family: null, familyOf: null, invites: [], open: true });
    expect(free.items.map((i: { id: string }) => i.id)).toEqual(['plus:monthly', 'plus:yearly', 'pro:monthly', 'pro:yearly', 'max:monthly', 'max:yearly', 'fam:monthly', 'fam:yearly', 'life']);
    expect(free.pubHours).toEqual({ plus: 1.5, pro: 4.5, max: 6, fam: 6, life: 1.5 });
    await bought(u, 'plan', 'pro:monthly');
    const pro = await plans(u);
    expect(pro).toMatchObject({ plan: 'pro', endsAt: '2027-01-01T10:00:00.000Z' });
    expect(pro.items[0].note).toContain('already includes');
    expect(pro.items[2]).toMatchObject({ extend: true });
  });

  it('a family is asked first, holds five, shares one bonus, and each goes back to their own plan', async () => {
    const [payer, kofi, ana, b, c, d] = [await member('p@example.com'), await member('k@example.com'), await member('an@example.com'), await member('b@example.com'), await member('c@example.com'), await member('d@example.com')];
    for (const x of [kofi!, ana!, b!, c!]) await mutual(payer!, x);
    expect((await invite(payer!, kofi!)).statusCode).toBe(403);
    await bought(payer!, 'plan', 'fam:monthly');
    await bought(kofi!, 'plan', 'plus:yearly');
    expect((await invite(payer!, d!)).statusCode).toBe(403);
    expect((await invite(payer!, kofi!)).statusCode).toBe(200);
    expect(await plan(kofi!)).toBe('plus');
    expect((await plans(kofi!)).invites).toHaveLength(1);
    expect((await db.query<{ kind: string }>('SELECT kind FROM notifications WHERE user_id = $1', [kofi!.userId])).map((n) => n.kind)).toEqual(['family-invite']);
    expect((await answer(kofi!, payer!, true)).json().joined).toBe(true);
    expect(await plan(kofi!)).toBe('fam');
    const seen = await plans(kofi!);
    expect(seen).toMatchObject({ plan: 'fam', endsAt: null, family: null });
    expect(seen.familyOf.userId).toBe(payer!.userId);
    // One monthly bonus for the family: the payer's.
    const points = async (u: Who) => Number((await db.query<{ n: string }>("SELECT coalesce(sum(amount), 0) AS n FROM points_ledger WHERE user_id = $1 AND rule = 'plan-bonus-fam'", [u.userId]))[0]!.n);
    await app.jobs.sweepPlanPoints();
    expect(await points(payer!)).toBe(5000);
    expect(await points(kofi!)).toBe(0);
    for (const x of [ana!, b!, c!]) expect((await invite(payer!, x)).statusCode).toBe(200);
    await mutual(payer!, d!);
    expect((await invite(payer!, d!)).json().message).toContain('5 people');
    expect((await answer(ana!, payer!, false)).json().joined).toBe(false);
    await answer(b!, payer!, true);
    await answer(c!, payer!, true);
    // Someone in a family can't ask others into it.
    await mutual(kofi!, d!);
    expect((await invite(kofi!, d!)).statusCode).toBe(403);
    // Leaving, being taken out, and the end of the plan.
    await app.inject({ method: 'DELETE', url: '/v1/me/family/me', headers: b!.h });
    expect(await plan(b!)).toBe('free');
    expect((await price(payer!, 'plan', 'life')).message).toContain('Take them out first');
    await app.inject({ method: 'DELETE', url: `/v1/me/family/${c!.userId}`, headers: payer!.h });
    expect(await plan(c!)).toBe('free');
    clock = new Date('2027-01-02T10:00:00.000Z');
    await sweepPlans(ctx());
    expect(await plan(payer!)).toBe('free');
    expect(await plan(kofi!)).toBe('plus');
    expect(await db.query('SELECT 1 FROM pay_family')).toHaveLength(0);
  });

  it('an own plan that ends inside a family changes nothing until they leave', async () => {
    const [payer, kofi] = [await member('p@example.com'), await member('k@example.com')];
    await mutual(payer!, kofi!);
    await bought(payer!, 'plan', 'fam:yearly');
    await bought(kofi!, 'plan', 'plus:monthly');
    await invite(payer!, kofi!);
    await answer(kofi!, payer!, true);
    await later('2027-02-01T10:00:00.000Z');
    await sweepPlans(ctx());
    expect(await plan(kofi!)).toBe('fam');
    await app.inject({ method: 'DELETE', url: '/v1/me/family/me', headers: kofi!.h });
    expect(await plan(kofi!)).toBe('free');
  });
});
