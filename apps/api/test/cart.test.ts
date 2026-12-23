/** YuhCart and one payment for several things (owner, 2026-12-23; registers/billing.v1.json cart). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { CantGive, onPaid, onPrice } from '../src/entitlements';
import { sweepOrders } from '../src/modules/billing';
import { sweepCarts } from '../src/modules/cart';
import { buildServer, type AppContext } from '../src/server';

let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let pay: TestPaymentsProvider;
let clock: Date;
const ctx = () => ({ db, now: () => clock, providers: { payments: pay }, environment: 'test' }) as unknown as AppContext;

// YuhMarket's own prices stay out of this file, so the stand-ins below can take their place.
vi.mock('../src/market/money', () => ({ marketMoneyModule: () => async () => undefined }));
// Stand-ins for M3's listings, M4's courses and paid tickets.
let cents = 1000;
let forSale = true;
let soldOut = false;
let breaks = false;
const given: string[] = [];
onPrice('listing', async (_c, id) => (!forSale ? { refuse: 'This isn’t for sale any more.', code: 'notFound' } : { title: `Pattern ${id.split('|')[0]}`, option: 'Personal licence', picture: `/v1/p/${id}`, amountMinor: cents, sellerId: id.split('|')[1]!, sellerShare: 0.9, renews: id.startsWith('pack') }));
onPrice('course', async (_c, id) => ({ title: 'Kinyarwanda, step 1', amountMinor: 2500, sellerId: id.split('|')[1]!, sellerShare: 0.8 }));
onPrice('ticket', async (_c, id) => ({ title: 'Drum night', amountMinor: 500, sellerId: id.split('|')[1]!, sellerShare: 0.9, maxQty: 4 }));
for (const kind of ['listing', 'course', 'ticket'] as const)
  onPaid(kind, async ({ order }) => {
    if (kind === 'ticket' && soldOut) throw new CantGive('The last ticket has just been sold.');
    if (kind === 'course' && breaks) throw new Error('the library is down');
    given.push(`${kind} ${order.qty} ${order.sellerMinor}`);
  });

beforeEach(async () => {
  clock = new Date('2026-12-01T10:00:00.000Z');
  given.length = 0;
  [cents, forSale, soldOut, breaks] = [1000, true, false, false];
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  pay = new TestPaymentsProvider();
  app = await buildServer({ db, providers: { email: mail, ageCheck: new TestAgeCheckProvider(), payments: pay, textMessages: new TestTextMessageProvider(), imageScan: new TestImageScanner() }, siteOrigin: 'https://yuhshi.com', now: () => clock, environment: 'test' });
});
afterEach(async () => {
  await app.close();
  await db.close();
});

type Who = { userId: string; h: { authorization: string } };
async function member(email: string, aged = true): Promise<Who> {
  await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email } });
  const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
  const r = (await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } })).json() as { userId: string; sessionToken: string };
  const at = clock.toISOString();
  await db.query("UPDATE users SET country = 'US', email_confirmed_at = $2, phone_confirmed_at = $2, age_checked_at = $3 WHERE id = $1", [r.userId, at, aged ? at : null]);
  return { userId: r.userId, h: { authorization: `Bearer ${r.sessionToken}` } };
}
type Item = { kind: string; id: string; qty?: number };
let tick = 0;
const change = async (u: Who, items: Array<Item & { state?: string; at?: string }>) =>
  (await app.inject({ method: 'POST', url: '/v1/me/cart/changes', headers: u.h, payload: { changes: items.map((i) => ({ state: 'in', at: new Date(clock.getTime() - 60_000 + tick++).toISOString(), ...i })) } })).json();
const cart = async (u: Who) => (await app.inject({ url: '/v1/me/cart', headers: u.h })).json();
let n = 0;
const start = (u: Who, items: Item[], seenMinor: number, key = `cart-key-${++n}`) => app.inject({ method: 'POST', url: '/v1/pay/orders', headers: u.h, payload: { items, key, seenMinor } });
const look = async (u: Who, id: string) => (await app.inject({ url: `/v1/pay/orders/${id}`, headers: u.h })).json();
const refOf = async (id: string) => (await db.query<{ partner_ref: string }>('SELECT partner_ref FROM pay_bundles WHERE id = $1', [id]))[0]!.partner_ref;
const account = async (name: string) => Number((await db.query<{ n: string }>('SELECT coalesce(sum(amount_minor), 0) AS n FROM pay_ledger WHERE account = $1', [name]))[0]!.n);

describe('YuhCart', () => {
  it('shows each thing with the server’s price, its seller and kind, and one total', async () => {
    const [u, s] = [await member('a@example.com'), await member('s@example.com')];
    const r = await change(u, [{ kind: 'listing', id: `1|${s.userId}` }, { kind: 'ticket', id: `t|${s.userId}`, qty: 3 }]);
    expect(r).toMatchObject({ totalMinor: 2500, currency: 'USD', open: true, missing: [], refused: [] });
    expect(r.items[0]).toMatchObject({ title: 'Pattern 1', option: 'Personal licence', unitMinor: 1000, amountMinor: 1000, maxQty: 1, state: 'in', seller: { displayName: null } });
    expect(r.items[1]).toMatchObject({ qty: 3, amountMinor: 1500, maxQty: 4 });
    // Saved for later stays, outside the total.
    expect(await change(u, [{ kind: 'ticket', id: `t|${s.userId}`, qty: 3, state: 'later' }])).toMatchObject({ totalMinor: 1000 });
    expect((await cart(u)).items).toHaveLength(2);
    // Nobody else sees it.
    expect((await cart(s)).items).toEqual([]);
  });

  it('flags what can’t be bought, with the reason and its name, and leaves it out of the total', async () => {
    const [u, s, blocked] = [await member('a@example.com'), await member('s@example.com'), await member('b@example.com')];
    await change(u, [{ kind: 'course', id: `c|${s.userId}` }, { kind: 'listing', id: `1|${s.userId}` }, { kind: 'listing', id: `2|${blocked.userId}` }, { kind: 'listing', id: `pack|${s.userId}` }, { kind: 'ticket', id: `t|${s.userId}`, qty: 9 }, { kind: 'course', id: `mine|${u.userId}` }, { kind: 'app', id: 'x' }]);
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [blocked.userId, u.userId, clock.toISOString()]);
    const why = async () => Object.fromEntries((await cart(u)).items.map((i: { kind: string; id: string; problem?: { why: string } }) => [`${i.kind} ${i.id.split('|')[0]}`, i.problem?.why ?? 'fine']));
    expect(await why()).toEqual({ 'course c': 'fine', 'listing 1': 'fine', 'listing 2': 'blocked', 'listing pack': 'renews', 'ticket t': 'tooMany', 'course mine': 'yours', 'app x': 'notYet' });
    expect((await cart(u)).totalMinor).toBe(3500);
    forSale = false;
    expect((await cart(u)).items[1]).toMatchObject({ title: 'Pattern 1', problem: { why: 'refused', message: 'This isn’t for sale any more.' } });
  });

  it('takes only what the register allows, up to 20, and the newest change wins', async () => {
    const [u, s] = [await member('a@example.com'), await member('s@example.com')];
    for (const kind of ['plan', 'gift', 'hours', 'horse']) expect(await change(u, [{ kind, id: '1' }])).toMatchObject({ ok: false });
    const many = await change(u, Array.from({ length: 21 }, (_, i) => ({ kind: 'listing', id: `${i}|${s.userId}` })));
    expect(many.items).toHaveLength(20);
    expect(many.refused).toEqual([{ kind: 'listing', id: `20|${s.userId}` }]);
    // An old change from a phone that was offline doesn't bring back what was taken out since.
    const id = `0|${s.userId}`;
    await change(u, [{ kind: 'listing', id, state: 'gone', at: '2026-12-01T09:59:59.000Z' }]);
    expect((await change(u, [{ kind: 'listing', id, at: '2026-12-01T09:30:00.000Z' }])).items).toHaveLength(19);
    // Nor can a phone whose clock is ahead win for ever.
    await change(u, [{ kind: 'listing', id, at: '2027-05-01T00:00:00.000Z' }]);
    clock = new Date('2026-12-01T10:05:00.000Z');
    expect((await change(u, [{ kind: 'listing', id, state: 'gone', at: clock.toISOString() }])).items).toHaveLength(19);
  });

  it('is cleared 90 days after the last change', async () => {
    const [u, s] = [await member('a@example.com'), await member('s@example.com')];
    await change(u, [{ kind: 'listing', id: `1|${s.userId}` }]);
    clock = new Date(clock.getTime() + 89 * 86_400_000);
    expect(await sweepCarts(ctx())).toEqual({ cleared: 0 });
    clock = new Date(clock.getTime() + 2 * 86_400_000);
    expect(await sweepCarts(ctx())).toEqual({ cleared: 1 });
    expect(await db.query('SELECT 1 FROM pay_cart_items')).toEqual([]);
  });
});

describe('one payment for several things', () => {
  const three = (s: Who) => [{ kind: 'listing', id: `1|${s.userId}` }, { kind: 'course', id: `c|${s.userId}` }, { kind: 'ticket', id: `t|${s.userId}`, qty: 2 }];

  it('makes one order each, to its own seller and share, and empties the cart', async () => {
    const [u, s] = [await member('a@example.com'), await member('s@example.com')];
    await change(u, [...three(s), { kind: 'listing', id: `later|${s.userId}`, state: 'later' }]);
    const r = await start(u, three(s), 4500, 'the-same-key');
    expect(r.json()).toMatchObject({ status: 'waiting', amountMinor: 4500, next: 'https://pay.test/1', items: [{ kind: 'listing', status: 'waiting' }, { kind: 'course' }, { kind: 'ticket', qty: 2, amountMinor: 1000 }] });
    const id = r.json().orderId as string;
    // A second tap finds the same payment; the same key for other things is refused; nobody else sees it.
    expect((await start(u, three(s), 4500, 'the-same-key')).json().orderId).toBe(id);
    expect((await start(u, three(s).slice(1), 3500, 'the-same-key')).statusCode).toBe(409);
    expect((await app.inject({ url: `/v1/pay/orders/${id}`, headers: s.h })).statusCode).toBe(404);
    expect((await look(u, id)).status).toBe('waiting');
    expect(given).toEqual([]);
    pay.succeed(await refOf(id));
    // Paid with the app closed: the clock finds it, once.
    await sweepOrders(ctx());
    await sweepOrders(ctx());
    expect(given.sort()).toEqual(['course 1 2000', 'listing 1 900', 'ticket 2 900']);
    expect(await look(u, id)).toMatchObject({ status: 'paid', items: [{ status: 'paid' }, { status: 'paid' }, { status: 'paid' }] });
    expect((await cart(u)).items.map((i: Item) => i.id.split('|')[0])).toEqual(['later']);
    expect(await account(`user:${s.userId}:held`)).toBe(-3800);
    expect(await account('yuhshi:fees')).toBe(-700);
    expect((await app.inject({ url: '/v1/me/orders', headers: u.h })).json().items).toHaveLength(3);
  });

  it('starts nothing when the total changed or something can’t be bought any more', async () => {
    const [u, s] = [await member('a@example.com'), await member('s@example.com')];
    cents = 1200;
    expect((await start(u, three(s), 4500)).json()).toMatchObject({ ok: false, field: 'price' });
    forSale = false;
    expect((await start(u, three(s), 4500)).json()).toMatchObject({ ok: false, field: 'items' });
    for (const bad of [[], [{ kind: 'plan', id: 'plus:monthly' }], [three(s)[0]!, three(s)[0]!], [{ ...three(s)[2]!, qty: 0 }]]) expect((await start(u, bad, 0)).statusCode).toBe(422);
    expect(await db.query('SELECT 1 FROM pay_orders')).toEqual([]);
  });

  it('asks for the age check once, before anything is paid', async () => {
    const [u, s] = [await member('a@example.com', false), await member('s@example.com')];
    await change(u, three(s));
    expect((await cart(u)).missing).toEqual(['age']);
    expect((await start(u, three(s), 4500)).statusCode).toBe(403);
    expect((await app.inject({ url: `/v1/pay/price?kind=listing&id=${encodeURIComponent(three(s)[0]!.id)}`, headers: u.h })).json().missing).toEqual(['age']);
    expect((await app.inject({ url: '/v1/pay/price?kind=plan&id=plus:monthly', headers: u.h })).json().missing).toEqual([]);
  });

  it('gives back only what sold out in the last second, says why, and gives the rest', async () => {
    const [u, s] = [await member('a@example.com'), await member('s@example.com')];
    await change(u, three(s));
    const id = (await start(u, three(s), 4500)).json().orderId as string;
    soldOut = true;
    pay.succeed(await refOf(id));
    const r = await look(u, id);
    expect(r).toMatchObject({ status: 'paid', items: [{ status: 'paid' }, { status: 'paid' }, { status: 'refunded', note: 'The last ticket has just been sold.' }] });
    await sweepOrders(ctx());
    expect(pay.refunded(await refOf(id))).toBe(1000);
    expect(given).toHaveLength(2);
    expect(await account('provider:holding')).toBe(3500);
    expect(await account('yuhshi:to-give-back')).toBe(0);
    // It stays in YuhCart, so the person sees what happened to it.
    expect((await cart(u)).items).toHaveLength(1);
  });

  it('a fault in one thing never holds up the others, and it is tried again', async () => {
    const [u, s] = [await member('a@example.com'), await member('s@example.com')];
    const id = (await start(u, three(s), 4500)).json().orderId as string;
    breaks = true;
    pay.succeed(await refOf(id));
    expect(await look(u, id)).toMatchObject({ status: 'waiting', asked: false, items: [{ status: 'paid' }, { status: 'waiting' }, { status: 'paid' }] });
    breaks = false;
    expect(await sweepOrders(ctx())).toEqual({ checked: 1, problems: 0 });
    expect((await look(u, id)).status).toBe('paid');
    expect(given).toHaveLength(3);
  });

  it('gives a second payment for the same thing back', async () => {
    const [u, s] = [await member('a@example.com'), await member('s@example.com')];
    const one = [three(s)[0]!];
    const [a, b] = [(await start(u, one, 1000)).json().orderId, (await start(u, one, 1000)).json().orderId];
    for (const id of [a, b]) pay.succeed(await refOf(id));
    await sweepOrders(ctx());
    expect(given).toHaveLength(1);
    expect(pay.refunded(await refOf(a)) + pay.refunded(await refOf(b))).toBe(1000);
  });

  it('runs out after a day, and still counts if it was paid after all', async () => {
    const [u, s] = [await member('a@example.com'), await member('s@example.com')];
    const id = (await start(u, three(s), 4500)).json().orderId as string;
    clock = new Date(clock.getTime() + 25 * 3_600_000);
    await sweepOrders(ctx());
    expect(await look(u, id)).toMatchObject({ status: 'expired', items: [{ status: 'expired' }, { status: 'expired' }, { status: 'expired' }] });
    pay.succeed(await refOf(id));
    expect((await look(u, id)).status).toBe('paid');
  });
});
