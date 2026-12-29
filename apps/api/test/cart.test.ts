/** YuhCart and one payment for several things (owner, 2026-12-23; registers/billing.v1.json cart). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { CantGive, onPaid, onPrice } from '../src/entitlements';
import { sweepOrders } from '../src/modules/billing';
import { cartData, clearCart, sweepCarts } from '../src/modules/cart';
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
let startsAt = '2026-12-24T18:00:00.000Z';
let forSale = true;
let soldOut = false;
let breaks = false;
const given: string[] = [];
onPrice('listing', async (_c, id) => (!forSale ? { refuse: 'This isn’t for sale any more.', code: 'notFound', why: 'gone' } : { title: `Pattern ${id.split('|')[0]}`, option: 'Personal licence', picture: `/v1/p/${id}`, amountMinor: cents, sellerId: id.split('|')[1]!, sellerShare: 0.9, renews: id.startsWith('pack') }));
onPrice('course', async (_c, id) => ({ title: 'Kinyarwanda, step 1', amountMinor: 2500, sellerId: id.split('|')[1]!, sellerShare: 0.8 }));
onPrice('ticket', async (_c, id) => ({ title: 'Drum night', amountMinor: 500, sellerId: id.split('|')[1]!, sellerShare: 0.9, maxQty: 4, when: new Date(startsAt) }));
for (const kind of ['listing', 'course', 'ticket'] as const)
  onPaid(kind, async ({ order }) => {
    if (kind === 'ticket' && soldOut) throw new CantGive('The last ticket has just been sold.', 'soldOut');
    if (kind === 'course' && breaks) throw new Error('the library is down');
    given.push(`${kind} ${order.qty} ${order.sellerMinor}`);
  });

beforeEach(async () => {
  clock = new Date('2026-12-01T10:00:00.000Z');
  given.length = 0;
  startsAt = '2026-12-24T18:00:00.000Z';
  [cents, forSale, soldOut, breaks] = [1000, true, false, false];
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  pay = new TestPaymentsProvider();
  await serve('test');
});
async function serve(environment: 'test' | 'live') {
  app = await buildServer({ ownerUserIds: [], db, providers: { email: mail, ageCheck: new TestAgeCheckProvider(), payments: pay, textMessages: new TestTextMessageProvider(), imageScan: new TestImageScanner() }, siteOrigin: 'https://yuhshi.com', now: () => clock, environment });
}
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
    expect((await cart(u)).items[1]).toMatchObject({ title: 'Pattern 1', problem: { why: 'gone', message: 'This isn’t for sale any more.' } });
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

  it('shows a changed price and time once, old beside new', async () => {
    const [u, s] = [await member('a@example.com'), await member('s@example.com')];
    await change(u, [{ kind: 'listing', id: `1|${s.userId}` }, { kind: 'ticket', id: `t|${s.userId}` }]);
    cents = 1200;
    startsAt = '2026-12-25T18:00:00.000Z';
    const opened = async () => (await app.inject({ url: '/v1/me/cart?opened=1', headers: u.h })).json().items;
    // A look in the background doesn't use it up.
    await cart(u);
    expect((await opened())[0]).toMatchObject({ unitMinor: 1200, wasMinor: 1000 });
    const again = await opened();
    expect(again[0].wasMinor).toBeUndefined();
    expect(again[1].wasWhen).toBeUndefined();
  });

  it('a seller YuhShi stopped shows only No longer available', async () => {
    const [u, s] = [await member('a@example.com'), await member('s@example.com')];
    await change(u, [{ kind: 'listing', id: `1|${s.userId}` }]);
    // Only the decision matters here, not the report behind it.
    await db.query('ALTER TABLE decisions DROP CONSTRAINT decisions_report_id_fkey');
    await db.query("INSERT INTO decisions (id, report_id, reviewer_id, target_id, outcome, rule, decided_at) VALUES ('dec_1', 'rpt_1', $1, $1, 'removal', 'no-scams', $2)", [s.userId, clock.toISOString()]);
    expect((await cart(u)).items[0].problem).toEqual({ why: 'gone', message: 'No longer available.' });
  });

  it('is ready for Download your data and Delete account', async () => {
    const [u, s] = [await member('a@example.com'), await member('s@example.com')];
    await change(u, [{ kind: 'ticket', id: `t|${s.userId}`, qty: 2, state: 'later' }, { kind: 'listing', id: `x|${s.userId}` }, { kind: 'listing', id: `x|${s.userId}`, state: 'gone' }]);
    expect(await cartData(db, u.userId)).toMatchObject([{ kind: 'ticket', title: 'Drum night', howMany: 2, savedForLater: true }]);
    await clearCart(db, u.userId);
    expect((await cart(u)).items).toEqual([]);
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

  it('takes only what was given: what sold out in the last second is never charged', async () => {
    const [u, s] = [await member('a@example.com'), await member('s@example.com')];
    await change(u, three(s));
    const id = (await start(u, three(s), 4500)).json().orderId as string;
    soldOut = true;
    pay.succeed(await refOf(id));
    expect(await look(u, id)).toMatchObject({ status: 'paid', amountMinor: 3500, items: [{ status: 'paid' }, { status: 'paid' }, { status: 'released', note: 'The last ticket has just been sold.', why: 'soldOut' }] });
    await sweepOrders(ctx());
    expect(pay.took(await refOf(id))).toBe(3500);
    expect(pay.refunded(await refOf(id))).toBe(0);
    expect(given).toHaveLength(2);
    expect(await account('provider:holding')).toBe(3500);
    // It stays in YuhCart, so the person sees what happened to it.
    expect((await cart(u)).items).toHaveLength(1);
    const [r] = (await app.inject({ url: '/v1/me/receipts', headers: u.h })).json().receipts;
    expect(r).toMatchObject({ id, amountMinor: 3500, backMinor: 0 });
    expect(r.items).toHaveLength(3);
    expect(r.items.find((i: Item) => i.kind === 'listing')).toMatchObject({ option: 'Personal licence', taxMinor: 0, amountMinor: 1000, orderId: expect.stringMatching(/^ord_/) });
    // Shown to someone else: a secret address without the buyer's name, that ends when they stop it or by itself.
    const other = { headers: (await member('other@example.com')).h };
    expect((await app.inject({ method: 'POST', url: `/v1/me/receipts/${r.id}/link`, ...other })).statusCode).toBe(404);
    const make = () => app.inject({ method: 'POST', url: `/v1/me/receipts/${r.id}/link`, headers: u.h }).then((x) => x.json().shared as { link: string; until: string });
    const first = await make();
    expect((await make()).link).toBe(first.link);
    const code = /^https:\/\/pay\.yuhshi\.com\/r\/([a-z0-9]{16})$/.exec(first.link)![1]!;
    const page = await app.inject({ url: `/v1/public/receipts/${code.toUpperCase()}` });
    expect(page.json().receipt).toMatchObject({ amountMinor: r.amountMinor, currency: r.currency, until: first.until });
    expect(page.json().receipt.items.length).toBeGreaterThan(0);
    const mine = (await db.query<{ display_name: string | null; id: string }>('SELECT id, display_name FROM users WHERE id = $1', [u.userId]))[0]!;
    for (const secret of [mine.id, mine.display_name, r.id].filter(Boolean)) expect(page.body).not.toContain(secret);
    expect((await app.inject({ url: '/v1/me/receipts', headers: u.h })).json().receipts[0].shared).toEqual(first);
    await app.inject({ method: 'DELETE', url: `/v1/me/receipts/${r.id}/link`, headers: u.h });
    expect((await app.inject({ url: `/v1/public/receipts/${code}` })).statusCode).toBe(404);
    const second = await make();
    expect(second.link).not.toBe(first.link);
    clock = new Date(clock.getTime() + 31 * 86_400_000);
    expect((await app.inject({ url: `/v1/public/receipts/${second.link.split('/').pop()}` })).statusCode).toBe(404);
  });

  it('charges nothing when nothing could be given', async () => {
    const [u, s] = [await member('a@example.com'), await member('s@example.com')];
    soldOut = true;
    const id = (await start(u, [three(s)[2]!], 1000)).json().orderId as string;
    pay.succeed(await refOf(id));
    expect(await look(u, id)).toMatchObject({ status: 'released', amountMinor: 0 });
    expect(pay.took(await refOf(id))).toBe(0);
    expect((await app.inject({ url: '/v1/me/receipts', headers: u.h })).json().receipts).toEqual([]);
  });

  it('gives the money back instead where a way of paying can’t hold it', async () => {
    const [u, s] = [await member('a@example.com'), await member('s@example.com')];
    pay.canHold = false;
    const id = (await start(u, three(s), 4500)).json().orderId as string;
    soldOut = true;
    pay.succeed(await refOf(id));
    expect(await look(u, id)).toMatchObject({ status: 'paid', items: [{ status: 'paid' }, { status: 'paid' }, { status: 'refunded' }] });
    await sweepOrders(ctx());
    expect(pay.refunded(await refOf(id))).toBe(1000);
    expect(await account('provider:holding')).toBe(3500);
    expect(await account('yuhshi:to-give-back')).toBe(0);
  });

  it('waits for the partner to take the money, and a refusal goes to a person', async () => {
    const [u, s] = [await member('a@example.com'), await member('s@example.com')];
    const id = (await start(u, three(s), 4500)).json().orderId as string;
    pay.takes = 'pending';
    pay.succeed(await refOf(id));
    expect(await look(u, id)).toMatchObject({ status: 'waiting', asked: false });
    pay.takes = 'succeeded';
    await sweepOrders(ctx());
    expect((await look(u, id)).status).toBe('paid');
    expect(given).toHaveLength(3);
    const two = (await start(u, [{ kind: 'ticket', id: `t2|${s.userId}` }], 500)).json().orderId as string;
    pay.takes = 'failed';
    pay.succeed(await refOf(two));
    expect((await look(u, two)).status).toBe('needs-attention');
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

  it('a thing that keeps failing is let go after a day, so the others are never held up for long', async () => {
    const [u, s] = [await member('a@example.com'), await member('s@example.com')];
    const id = (await start(u, three(s), 4500)).json().orderId as string;
    breaks = true;
    pay.succeed(await refOf(id));
    await sweepOrders(ctx());
    expect(pay.took(await refOf(id))).toBeNull();
    clock = new Date(clock.getTime() + 25 * 3_600_000);
    await sweepOrders(ctx());
    expect(pay.took(await refOf(id))).toBe(2000);
    expect(await look(u, id)).toMatchObject({ status: 'paid', amountMinor: 2000 });
  });

  it('a second device paying for the same things finds the first payment', async () => {
    const [u, s] = [await member('a@example.com'), await member('s@example.com')];
    const a = (await start(u, three(s), 4500)).json().orderId;
    expect((await start(u, [...three(s)].reverse(), 4500)).json().orderId).toBe(a);
    // Other things are another payment.
    expect((await start(u, three(s).slice(1), 3500)).json().orderId).not.toBe(a);
    expect(await db.query('SELECT 1 FROM pay_bundles')).toHaveLength(2);
  });

  it('pauses paying after many failed payments, and says so', async () => {
    const [u, s] = [await member('a@example.com'), await member('s@example.com')];
    for (let i = 0; i < 5; i++) await start(u, [{ kind: 'ticket', id: `f${i}|${s.userId}` }], 500);
    await db.query("UPDATE pay_bundles SET status = 'failed'");
    expect((await start(u, three(s), 4500)).json()).toMatchObject({ ok: false, code: 'rateLimited', field: 'paused' });
    const one = await app.inject({ method: 'POST', url: '/v1/pay/orders', headers: u.h, payload: { kind: 'course', id: `c|${s.userId}`, key: 'single-key', seenMinor: 2500 } });
    expect(one.json()).toMatchObject({ field: 'paused' });
    clock = new Date(clock.getTime() + 61 * 60_000);
    expect((await start(u, three(s), 4500)).statusCode).toBe(200);
  });

  it('a very small price is paid together with something else, never on its own', async () => {
    const [u, s] = [await member('a@example.com'), await member('s@example.com')];
    cents = 20;
    const id = `1|${s.userId}`;
    expect((await app.inject({ url: `/v1/pay/price?kind=listing&id=${encodeURIComponent(id)}`, headers: u.h })).json()).toMatchObject({ amountMinor: 20, small: true });
    const one = await app.inject({ method: 'POST', url: '/v1/pay/orders', headers: u.h, payload: { kind: 'listing', id, key: 'small-key', seenMinor: 20 } });
    expect(one.json()).toMatchObject({ field: 'small' });
    expect(await change(u, [{ kind: 'listing', id }])).toMatchObject({ small: true });
    expect((await start(u, [{ kind: 'listing', id }], 20)).json()).toMatchObject({ field: 'small' });
    expect((await start(u, three(s), 3520)).statusCode).toBe(200);
  });

  it('gives a second payment for the same thing back', async () => {
    const [u, s] = [await member('a@example.com'), await member('s@example.com')];
    const one = three(s)[0]!;
    const id = (await start(u, [one], 1000)).json().orderId as string;
    const single = (await app.inject({ method: 'POST', url: '/v1/pay/orders', headers: u.h, payload: { ...one, key: 'single-key', seenMinor: 1000 } })).json().orderId as string;
    const ref = (await db.query<{ partner_ref: string }>('SELECT partner_ref FROM pay_orders WHERE id = $1', [single]))[0]!.partner_ref;
    pay.succeed(ref);
    pay.succeed(await refOf(id));
    await sweepOrders(ctx());
    expect(given).toHaveLength(1);
    expect(pay.took(await refOf(id))! + 1000 - pay.refunded(ref)).toBe(1000);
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

describe('YuhCart’s switches', () => {
  async function staff(email: string): Promise<Who> {
    const w = await member(email);
    await db.query('INSERT INTO staff (user_id, roles, added_at) VALUES ($1, $2, $3)', [w.userId, ['connections'], clock.toISOString()]);
    await db.query("UPDATE sessions SET method = 'passkey' WHERE user_id = $1", [w.userId]);
    return w;
  }
  const flip = async (w: Who, on: boolean, place = '*', note?: string) => app.inject({ method: 'POST', url: '/internal/v1/switches', headers: w.h, payload: { feature: 'yuhcart', place, on, note } });

  const yuhcart = (r: { json: () => { features: { id: string; steps: { step: string }[] }[] } }) => r.json().features.find((f) => f.id === 'yuhcart')!;

  it('stop paying together, everywhere or in one place, and leave the cart and single buying as they are', async () => {
    const [u, s, a] = [await member('a@example.com'), await member('s@example.com'), await staff('staff@example.com')];
    const items = [{ kind: 'ticket', id: `t|${s.userId}` }];
    await change(u, items);
    expect((await flip(u, false, '*', 'x')).statusCode).toBe(404);
    expect((await flip(a, false)).json()).toMatchObject({ ok: false, field: 'note' });
    expect((await flip(a, false, 'US', 'The partner has a fault.')).statusCode).toBe(200);
    expect(await cart(u)).toMatchObject({ together: false, totalMinor: 500 });
    expect((await start(u, items, 500)).json()).toMatchObject({ field: 'together' });
    expect((await app.inject({ method: 'POST', url: '/v1/pay/orders', headers: u.h, payload: { ...items[0], key: 'single-key', seenMinor: 500 } })).statusCode).toBe(200);
    await flip(a, true, 'US');
    await flip(a, false, '*', 'Everywhere for now.');
    expect((await cart(u)).together).toBe(false);
  });

  it('switching on in the live system needs a second staff member, and everything is logged', async () => {
    const [a, b] = [await staff('one@example.com'), await staff('two@example.com')];
    await app.close();
    await serve('live');
    await flip(a, false, 'NG', 'Not yet.');
    expect(yuhcart(await flip(a, true, 'NG'))).toMatchObject({ set: [{ place: 'NG', on: false }], asks: [{ place: 'NG', mine: true }] });
    expect((await flip(a, true, 'NG')).statusCode).toBe(409);
    const done = yuhcart(await flip(b, true, 'NG'));
    expect(done).toMatchObject({ set: [{ place: 'NG', on: true }], asks: [] });
    expect(done.steps.map((x: { step: string }) => x.step)).toEqual(['on', 'asked', 'off']);
  });
});
