/** YuhWork on the server (registers/work.v1.json; Orders and Delivery Framework, L18). */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { MemoryFileStore, TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { work as W } from '@yuhshi/registers/work';
import { encodePng } from '@yuhshi/scan';
import { billing } from '@yuhshi/registers/billing';
import { onOrderMoney, orderMoneyNow, sweepOrders, type OrderMoney } from '../src/market/orders';
import { sweepOrders as sweepPayments } from '../src/modules/billing';
import { fulfilStage, stagePrice, sweepWork } from '../src/modules/work';
import { buildServer, type AppContext } from '../src/server';

let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let images: TestImageScanner;
let files: MemoryFileStore;
let clock: Date;
let partner: TestPaymentsProvider;
/** What the server itself connected when it started. */
let connected: OrderMoney | null;
const later = (days: number) => void (clock = new Date(clock.getTime() + days * 86_400_000));

beforeEach(async () => {
  clock = new Date('2026-12-01T10:00:00.000Z');
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  images = new TestImageScanner();
  files = new MemoryFileStore();
  partner = new TestPaymentsProvider();
  app = await buildServer({ db, providers: { email: mail, ageCheck: new TestAgeCheckProvider(), payments: partner, textMessages: new TestTextMessageProvider(), imageScan: images }, siteOrigin: 'https://yuhshi.com', now: () => clock, files });
  connected = orderMoneyNow();
  onOrderMoney(null);
});
afterEach(async () => {
  onOrderMoney(null);
  await app.close();
  await db.close();
});

type T = { userId: string; sessionToken: string };
const auth = (w: T) => ({ authorization: `Bearer ${w.sessionToken}` });
const get = (w: T, url: string) => app.inject({ method: 'GET', url, headers: auth(w) });
const send = (w: T, url: string, payload: Record<string, unknown> = {}, method: 'POST' | 'PUT' | 'DELETE' = 'POST') => app.inject({ method, url, headers: auth(w), payload });
const ctx = () => ({ db, now: () => clock, files, providers: { imageScan: images } }) as unknown as AppContext;
async function member(name: string, aged = true): Promise<T> {
  await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email: `${name}@example.com` } });
  const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
  const who = (await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } })).json() as T;
  await send(who, '/v1/me/names', { realName: `${name} Real`, displayName: name });
  await send(who, '/v1/usernames', { username: name });
  if (aged) await db.query('UPDATE users SET age_checked_at = $2 WHERE id = $1', [who.userId, clock.toISOString()]);
  return who;
}
async function staffer(name: string): Promise<T> {
  const s = await member(name);
  await db.query("INSERT INTO staff (user_id, roles, added_at) VALUES ($1, '{content,safety}', now())", [s.userId]);
  await db.query("UPDATE sessions SET method = 'passkey' WHERE user_id = $1", [s.userId]);
  return s;
}
/** A seller whose identity, payout and staff checks are done. */
async function seller(name: string): Promise<T> {
  const s = await member(name);
  await send(s, '/v1/work/offers/rules');
  await db.query('INSERT INTO market_sellers (user_id, identity_at, payout_at, approved_at) VALUES ($1, $2, $2, $2)', [s.userId, clock.toISOString()]);
  return s;
}
const OFFER = { category: 'design', title: 'Logos with a story', about: 'I draw a logo from the meaning of your name, with three first ideas to choose from.', languages: ['en', 'fr'], from: 4000, days: 7 };
async function offered(s: T, staff: T, over: Record<string, unknown> = {}): Promise<string> {
  const id = (await send(s, '/v1/work/offers', { ...OFFER, ...over })).json().service.id as string;
  expect((await send(s, `/v1/work/offers/${id}/send`)).statusCode).toBe(200);
  expect((await send(staff, `/internal/v1/work/services/${id}`, { approve: true })).statusCode).toBe(200);
  return id;
}
const BRIEF = 'A logo for my bakery in Kigali, warm colours, for a sign and paper bags.';
const STAGES = [{ title: 'First ideas', what: 'Three sketches', amount: 5000, days: 4, revisions: 1 }, { title: 'Final files', what: 'All sizes', amount: 7000, days: 3, revisions: 0 }];
async function quoted(stages = STAGES) {
  const [ama, kofi, staff] = [await seller('ama.designs'), await member('kofi.bakes'), await staffer('staff.one')];
  const service = await offered(ama, staff);
  const job = (await send(kofi, `/v1/work/services/${service}/ask`, { brief: BRIEF, wantedDays: 14, budget: 15000 })).json().jobId as string;
  const r = await send(ama, `/v1/work/jobs/${job}/quote`, { stages, note: 'I can start on Monday.' });
  expect(r.statusCode).toBe(200);
  return { ama, kofi, staff, service, job, stages: r.json().job.stages as { id: string }[] };
}
let pays = 0;
const pay = (who: T, stageId: string, amount: number, ref = `pay-${++pays}`) => fulfilStage(ctx(), { userId: who.userId, stageId, amount, currency: 'USD', paymentRef: ref });
const jobOf = async (who: T, id: string) => (await get(who, `/v1/work/jobs/${id}`)).json().job;
const PDF = Buffer.from('%PDF-1.7\n1 0 obj <<>> endobj\n%%EOF');
let sets = 0;
async function addFile(who: T, job: string, bytes: Buffer, name: string) {
  const set = `set-work-${++sets}`;
  await app.inject({ method: 'POST', url: `/v1/work/jobs/${job}/pieces?set=${set}&n=0`, headers: { ...auth(who), 'content-type': 'application/x-yuhshi-piece' }, payload: bytes });
  return send(who, `/v1/work/jobs/${job}/files`, { set, count: 1, name });
}
async function png(): Promise<Buffer> {
  const data = new Uint8Array(900 * 700 * 4);
  for (let i = 0; i < data.length; i += 4) data.set([30, 140, 126, 255], i);
  return Buffer.from(await encodePng({ data, width: 900, height: 700 }));
}

describe('YuhWork: offering a service', () => {
  it('needs the age check, the rules, complete words, the seller checks and a person’s approval before anyone sees it', async () => {
    const young = await member('young.one', false);
    expect((await send(young, '/v1/work/offers/rules')).statusCode).toBe(403);
    const ama = await member('ama.designs');
    const staff = await staffer('staff.one');
    expect((await send(ama, '/v1/work/offers', OFFER)).json().field).toBe('rules');
    await send(ama, '/v1/work/offers/rules');
    expect((await send(ama, '/v1/work/offers', { ...OFFER, category: 'plumbing' })).json().field).toBe('category');
    expect((await send(ama, '/v1/work/offers', { ...OFFER, about: 'Write to me on WhatsApp +250 788 123 456 for a price.' })).json().field).toBe('about');
    const id = (await send(ama, '/v1/work/offers', { category: 'design', title: 'Logos' })).json().service.id;
    expect((await send(ama, `/v1/work/offers/${id}/send`)).json().field).toBe('about');
    await send(ama, `/v1/work/offers/${id}`, OFFER, 'PUT');
    expect((await send(ama, `/v1/work/offers/${id}/send`)).json().field).toBe('checks');
    await db.query('INSERT INTO market_sellers (user_id, identity_at, payout_at, approved_at) VALUES ($1, $2, $2, $2)', [ama.userId, clock.toISOString()]);
    expect((await send(ama, `/v1/work/offers/${id}/send`)).json().service.state).toBe('waiting');
    const kofi = await member('kofi.bakes');
    expect((await get(kofi, '/v1/work')).json().items).toEqual([]);
    expect((await get(kofi, `/v1/work/services/${id}`)).statusCode).toBe(404);
    expect((await get(kofi, '/internal/v1/work/services')).statusCode).toBe(404);
    expect((await send(staff, `/internal/v1/work/services/${id}`, { approve: false })).json().field).toBe('reason');
    await send(staff, `/internal/v1/work/services/${id}`, { approve: true });
    const [card] = (await get(kofi, '/v1/work?category=design')).json().items;
    expect(card).toMatchObject({ title: 'Logos with a story', from: 4000, verified: true, person: { username: 'ama.designs' } });
    expect(JSON.stringify(card)).not.toMatch(/"(count|rating|stars|orders)"/i);
    // A change waits for approval again; people keep seeing the approved words.
    await send(ama, `/v1/work/offers/${id}`, { title: 'Logos for less' }, 'PUT');
    expect((await get(kofi, `/v1/work/services/${id}`)).json().service.title).toBe('Logos with a story');
  });

  it('is found by the start of words, and never across a block, while paused or taken down', async () => {
    const [ama, staff, kofi] = [await seller('ama.designs'), await staffer('staff.one'), await member('kofi.bakes')];
    const id = await offered(ama, staff);
    const found = async (q: string) => (await get(kofi, `/v1/work?q=${encodeURIComponent(q)}`)).json().items.length;
    expect([await found('logo'), await found('sto'), await found('branding'), await found('ogos')]).toEqual([1, 1, 1, 0]);
    await send(ama, `/v1/work/offers/${id}/pause`, { on: true });
    expect(await found('logo')).toBe(0);
    await send(ama, `/v1/work/offers/${id}/pause`, { on: false });
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [ama.userId, kofi.userId, clock.toISOString()]);
    expect(await found('logo')).toBe(0);
    await db.query('DELETE FROM blocks');
    await send(kofi, `/v1/work/services/${id}/report`, { reason: 'scam' });
    expect((await get(staff, '/internal/v1/work/find')).json().items).toHaveLength(1);
    await send(staff, `/internal/v1/work/services/${id}/take-down`, { reason: 'These are another person’s drawings.' });
    expect(await found('logo')).toBe(0);
    await send(ama, `/v1/work/offers/${id}/pause`, { on: false });
    expect(await found('logo')).toBe(0);
  });

  it('nobody approves their own service, and pictures are checked before they show', async () => {
    const staff = await staffer('staff.one');
    await send(staff, '/v1/work/offers/rules');
    await db.query('INSERT INTO market_sellers (user_id, identity_at, payout_at, approved_at) VALUES ($1, $2, $2, $2)', [staff.userId, clock.toISOString()]);
    const id = (await send(staff, '/v1/work/offers', OFFER)).json().service.id;
    images.set('down');
    const p = (await send(staff, `/v1/work/offers/${id}/pictures`, { data: (await png()).toString('base64') })).json().service.pictures[0];
    expect(p.status).toBe('checking');
    expect((await sweepWork(ctx())).scanned).toBe(1);
    await send(staff, `/v1/work/offers/${id}/send`);
    expect((await send(staff, `/internal/v1/work/services/${id}`, { approve: true })).statusCode).toBe(403);
    const two = await staffer('staff.two');
    await send(two, `/internal/v1/work/services/${id}`, { approve: true });
    const kofi = await member('kofi.bakes');
    expect((await get(kofi, `/v1/work/services/${id}/pictures/${p.id}?w=320`)).headers['content-type']).toBe('image/webp');
  });
});

describe('YuhWork: asking and quoting', () => {
  it('asks once with a brief, keeps contact details out, and only its two people can open it', async () => {
    const [ama, staff, kofi, zuri] = [await seller('ama.designs'), await staffer('staff.one'), await member('kofi.bakes'), await member('zuri.k')];
    const s = await offered(ama, staff);
    const ask = (body: Record<string, unknown>) => send(kofi, `/v1/work/services/${s}/ask`, body);
    expect((await ask({ brief: 'A logo' })).json().field).toBe('brief');
    expect((await ask({ brief: `${BRIEF} Call me on +250 788 123 456.` })).json().field).toBe('brief');
    expect((await ask({ brief: BRIEF, wantedDays: 5 })).json().field).toBe('wantedDays');
    const { jobId } = (await ask({ brief: BRIEF, wantedDays: 7 })).json();
    expect((await get(kofi, `/v1/work/services/${s}`)).json().service.openJob).toBe(jobId);
    expect((await send(ama, `/v1/work/services/${s}/ask`, { brief: BRIEF })).statusCode).toBe(422);
    expect((await get(zuri, `/v1/work/jobs/${jobId}`)).statusCode).toBe(404);
    expect((await get(staff, `/internal/v1/work/jobs/${jobId}`)).statusCode).toBe(404);
    const mine = (await get(ama, '/v1/work/jobs?as=seller')).json().jobs;
    expect(mine).toMatchObject([{ state: 'asked', isNew: true, other: { username: 'kofi.bakes' } }]);
    await get(ama, `/v1/work/jobs/${jobId}`);
    expect((await get(ama, '/v1/work/jobs?as=seller')).json().jobs[0].isNew).toBe(false);
    // Words: refused with contact details or links; the other person is told once until they look.
    expect((await send(kofi, `/v1/work/jobs/${jobId}/words`, { words: 'See https://my-bakery.example' })).json().field).toBe('words');
    for (const words of ['Hello!', 'Warm colours please.', 'And a loaf in it.']) await send(kofi, `/v1/work/jobs/${jobId}/words`, { words });
    const rings = await db.query("SELECT 1 FROM notifications WHERE user_id = $1 AND kind = 'work-moved'", [ama.userId]);
    expect(rings).toHaveLength(2);
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [ama.userId, kofi.userId, clock.toISOString()]);
    expect((await send(kofi, `/v1/work/jobs/${jobId}/words`, { words: 'Hello?' })).statusCode).toBe(409);
  });

  it('a quote shows the seller what they keep, can be replaced until it is paid, and ends after 7 days', async () => {
    const { ama, kofi, job, stages } = await quoted();
    expect((await jobOf(ama, job)).stages.map((s: { youGet: number }) => s.youGet)).toEqual([4350, 6090]);
    const seen = await jobOf(kofi, job);
    expect(seen).toMatchObject({ state: 'quoted', quoteNote: 'I can start on Monday.', stages: [{ amount: 5000, payable: true }, { amount: 7000, payable: false }] });
    expect(JSON.stringify(seen)).not.toContain('youGet');
    expect(await stagePrice(db, stages[0]!.id, kofi.userId, clock)).toMatchObject({ amount: 5000, sellerGets: 4350, sellerId: ama.userId });
    expect(await stagePrice(db, stages[1]!.id, kofi.userId, clock)).toBeNull();
    expect(await stagePrice(db, stages[0]!.id, ama.userId, clock)).toBeNull();
    expect((await send(kofi, `/v1/work/jobs/${job}/quote`, { stages: STAGES })).statusCode).toBe(403);
    expect((await send(ama, `/v1/work/jobs/${job}/quote`, { stages: [{ ...STAGES[0], amount: 100 }] })).json().field).toBe('stages.0.amount');
    const again = (await send(ama, `/v1/work/jobs/${job}/quote`, { stages: [{ ...STAGES[0], title: '', amount: 9000 }] })).json().job;
    expect(again.stages).toMatchObject([{ amount: 9000, title: 'Logos with a story' }]);
    later(W.quote.validDays);
    expect((await sweepWork(ctx())).closed).toBe(1);
    expect(await jobOf(kofi, job)).toMatchObject({ state: 'closed', closedWhy: 'quote-ended' });
    await expect(pay(kofi, again.stages[0].id, 9000)).rejects.toThrow();
  });

  it('either side can stop before anything is paid, and a question nobody answers closes by itself', async () => {
    const { ama, kofi, service, job } = await quoted();
    expect((await send(ama, `/v1/work/jobs/${job}/stop`)).json().job).toMatchObject({ state: 'closed', closedWhy: 'by-seller' });
    const second = (await send(kofi, `/v1/work/services/${service}/ask`, { brief: BRIEF })).json().jobId;
    later(8);
    await sweepWork(ctx());
    expect(await jobOf(kofi, second)).toMatchObject({ state: 'closed', closedWhy: 'no-answer' });
  });
});

describe('YuhWork: the work itself', () => {
  it('goes stage by stage: paid, started, delivered, changed once, received, paid out; then the next stage', async () => {
    const { ama, kofi, job, stages } = await quoted();
    const [one, two] = stages as [{ id: string }, { id: string }];
    const order = await pay(kofi, one.id, 5000, 'pay-first');
    expect((await pay(kofi, one.id, 5000, 'pay-first')).id).toBe(order.id);
    expect(await jobOf(kofi, job)).toMatchObject({ state: 'agreed', stages: [{ step: 'accepted', money: 'held', number: expect.stringMatching(/^YS-/) }, { payable: false }] });
    expect((await send(kofi, `/v1/work/stages/${one.id}/start`)).statusCode).toBe(403);
    await send(ama, `/v1/work/stages/${one.id}/start`);
    expect((await send(ama, `/v1/work/stages/${one.id}/deliver`, { words: 'Done' })).json().field).toBe('files');
    expect((await addFile(ama, job, PDF, 'Three ideas.pdf')).statusCode).toBe(200);
    expect((await addFile(ama, job, Buffer.from('MZ\x90\x00program'), 'logo.pdf')).statusCode).toBe(422);
    const draft = (await jobOf(ama, job)).drafts[0].id;
    // The buyer sees nothing before it is handed over.
    expect((await jobOf(kofi, job)).drafts).toEqual([]);
    expect((await get(kofi, `/v1/work/jobs/${job}/files/${draft}`)).statusCode).toBe(404);
    await send(ama, `/v1/work/stages/${one.id}/deliver`, { words: 'Three ideas, each on its own page.' });
    const got = await get(kofi, `/v1/work/jobs/${job}/files/${draft}`);
    expect(got.rawPayload.equals(PDF)).toBe(true);
    expect(got.headers['content-disposition']).toContain('attachment');
    // One round of changes is in the quote; a second is not.
    expect((await send(kofi, `/v1/work/stages/${one.id}/changes`, { words: 'Idea two, with a rounder loaf.' })).json().job.stages[0]).toMatchObject({ step: 'in-progress', revisionsLeft: 0, reviewUntil: null });
    later(1);
    await send(ama, `/v1/work/stages/${one.id}/deliver`, { words: 'Idea two with a rounder loaf, as you asked.' });
    expect((await send(kofi, `/v1/work/stages/${one.id}/changes`, { words: 'One more time please.' })).statusCode).toBe(409);
    expect((await jobOf(kofi, job)).stages[0]).toMatchObject({ step: 'delivered', deliveries: [{ n: 1, changes: 'Idea two, with a rounder loaf.' }, { n: 2, changes: null }] });
    // Seven whole days from the last delivery, not the first.
    later(6.9);
    expect((await sweepOrders(ctx())).received).toBe(0);
    await send(kofi, `/v1/work/stages/${one.id}/received`);
    expect((await jobOf(kofi, job)).stages).toMatchObject([{ step: 'received' }, { payable: true }]);
    await pay(kofi, two.id, 7000);
    await send(ama, `/v1/work/stages/${two.id}/deliver`, { words: 'All sizes are described here for the sign maker.' });
    later(7.1);
    expect((await sweepOrders(ctx())).received).toBe(1);
    await sweepWork(ctx());
    expect(await jobOf(ama, job)).toMatchObject({ state: 'done' });
    expect((await db.query<{ type: string }>('SELECT type FROM events WHERE stream = $1 ORDER BY seq', [`order:${order.id}`])).map((e) => e.type)).toEqual(['order.placed', 'order.accepted', 'order.delivered', 'order.received']);
  }, 60_000);

  it('says when it is late; the buyer agrees a new date or takes the whole payment back', async () => {
    const { ama, kofi, job, stages } = await quoted();
    const one = stages[0]!.id;
    await pay(kofi, one, 5000);
    await send(ama, `/v1/work/stages/${one}/start`);
    // Started and on time: the buyer asks, and the seller decides.
    expect((await send(kofi, `/v1/work/stages/${one}/cancel`, { words: 'The bakery opens later than planned.' })).json().job.stages[0]).toMatchObject({ step: 'in-progress', cancelAsked: 'The bakery opens later than planned.' });
    expect((await send(ama, `/v1/work/stages/${one}/cancel`, { agree: false })).json().job.stages[0]).toMatchObject({ step: 'in-progress', cancelAsked: null });
    later(4.1);
    expect((await sweepWork(ctx())).late).toBe(1);
    expect((await sweepWork(ctx())).late).toBe(0);
    expect((await jobOf(kofi, job)).stages[0]).toMatchObject({ late: true, step: 'in-progress' });
    await send(ama, `/v1/work/stages/${one}/date`, { days: 3 });
    expect((await send(kofi, `/v1/work/stages/${one}/date`, { agree: true })).json().job.stages[0]).toMatchObject({ late: false, newDueAt: null });
    later(3.1);
    await sweepWork(ctx());
    expect((await send(kofi, `/v1/work/stages/${one}/cancel`)).json().job).toMatchObject({ state: 'closed', stages: [{ step: 'cancelled', money: 'refund' }, {}] });
    const back: string[] = [];
    onOrderMoney({ release: async () => true, refund: async (_c, o) => back.push(`${o.amount}`) > 0 });
    await sweepOrders(ctx());
    expect(back).toEqual(['5000']);
    expect((await jobOf(kofi, job)).stages[0].step).toBe('refunded');
    await expect(pay(kofi, stages[1]!.id, 7000)).rejects.toThrow();
  });

  it('either side stops before the start with everything back; nothing can be cancelled after delivery', async () => {
    const first = await quoted([STAGES[0]!]);
    await pay(first.kofi, first.stages[0]!.id, 5000);
    expect((await send(first.kofi, `/v1/work/jobs/${first.job}/stop`)).statusCode).toBe(409);
    expect((await send(first.kofi, `/v1/work/stages/${first.stages[0]!.id}/cancel`)).json().job.stages[0]).toMatchObject({ step: 'cancelled', money: 'refund' });
    const again = (await send(first.kofi, `/v1/work/services/${first.service}/ask`, { brief: BRIEF })).json().jobId;
    const s = (await send(first.ama, `/v1/work/jobs/${again}/quote`, { stages: [STAGES[0]!] })).json().job.stages[0].id;
    await pay(first.kofi, s, 5000);
    await send(first.ama, `/v1/work/stages/${s}/deliver`, { words: 'Three ideas, described in words for now.' });
    expect((await send(first.ama, `/v1/work/stages/${s}/cancel`)).statusCode).toBe(409);
    expect((await send(first.kofi, `/v1/work/stages/${s}/cancel`)).statusCode).toBe(409);
  });

  it('a problem holds the money; a reviewer sees the work only while it is open, and each look is written down', async () => {
    const { ama, kofi, staff, job, stages } = await quoted([STAGES[0]!]);
    const s = stages[0]!.id;
    const order = await pay(kofi, s, 5000);
    await addFile(ama, job, PDF, 'Three ideas.pdf');
    await send(ama, `/v1/work/stages/${s}/deliver`, { words: 'Here are the ideas.' });
    expect((await get(staff, `/internal/v1/work/jobs/${job}`)).statusCode).toBe(404);
    expect((await send(kofi, `/v1/market/orders/${order.id}/problem`, { kind: 'not-as-described', note: 'There is one idea, not three.' })).statusCode).toBe(200);
    expect((await get(staff, '/internal/v1/work/find')).json().jobs).toMatchObject([{ id: job, problem: true }]);
    const seen = (await get(staff, `/internal/v1/work/jobs/${job}`)).json().job;
    expect(seen).toMatchObject({ brief: BRIEF, stages: [{ deliveries: [{ files: [{ name: 'Three ideas.pdf' }] }] }] });
    expect(JSON.stringify(seen)).not.toContain('kofi');
    expect((await get(staff, `/internal/v1/work/jobs/${job}/files/${seen.stages[0].deliveries[0].files[0].id}`)).statusCode).toBe(200);
    expect(await db.query('SELECT 1 FROM work_looks')).toHaveLength(2);
    // The seller puts it right inside the order, which also answers the problem.
    expect((await send(ama, `/v1/work/stages/${s}/deliver`, { words: 'Sorry! All three ideas are in this one.' })).statusCode).toBe(200);
    expect((await jobOf(kofi, job)).stages[0].deliveries).toHaveLength(2);
    later(13);
    expect((await sweepOrders(ctx())).received).toBe(0);
    await send(kofi, `/v1/market/orders/${order.id}/received`);
    expect((await jobOf(kofi, job)).stages[0].step).toBe('received');
    expect((await get(staff, `/internal/v1/work/jobs/${job}`)).statusCode).toBe(404);
  });

  it('refuses pictures that aren’t allowed, and removing a service leaves agreed work standing', async () => {
    const { ama, kofi, job, service, stages } = await quoted([STAGES[0]!]);
    images.set(['nudity']);
    const r = await addFile(kofi, job, await png(), 'idea.png');
    images.set([]);
    expect(r.statusCode).toBe(422);
    await pay(kofi, stages[0]!.id, 5000);
    await send(ama, `/v1/work/offers/${service}`, {}, 'DELETE');
    expect((await jobOf(kofi, job)).state).toBe('agreed');
    expect((await get(kofi, `/v1/work/services/${service}`)).statusCode).toBe(404);
  });
});

describe('YuhWork: paying in the one checkout', () => {
  // Session M5 adds the kind to the register; the way through the checkout is tested as if it is there.
  const kinds = billing.kinds as string[];
  const had = kinds.includes('work');
  beforeEach(() => void (had || kinds.push('work')));
  afterEach(() => void (had || kinds.pop()));

  it('accepts and pays a stage, gives the seller their part once received, and gives all of it back when the work stops', async () => {
    const { ama, kofi, job, stages } = await quoted();
    await db.query("UPDATE users SET country = 'US', email_confirmed_at = $2, phone_confirmed_at = $2 WHERE id = $1", [kofi.userId, clock.toISOString()]);
    const full = { ...ctx(), environment: 'test', providers: { imageScan: images, payments: partner } } as unknown as AppContext;
    const buy = async (stageId: string, minor: number) => {
      const o = (await send(kofi, '/v1/pay/orders', { kind: 'work', id: stageId, key: `key-${stageId}`, seenMinor: minor })).json();
      const ref = (await db.query<{ partner_ref: string }>('SELECT partner_ref FROM pay_orders WHERE id = $1', [o.orderId]))[0]!.partner_ref;
      partner.succeed(ref);
      await sweepPayments(full);
      return { id: o.orderId as string, ref };
    };
    expect((await get(kofi, `/v1/pay/price?kind=work&id=${stages[0]!.id}`)).json()).toMatchObject({ amountMinor: 5000, open: true });
    expect((await get(kofi, `/v1/pay/price?kind=work&id=${stages[1]!.id}`)).statusCode).toBe(403);
    expect((await get(ama, `/v1/pay/price?kind=work&id=${stages[0]!.id}`)).statusCode).toBe(403);
    await buy(stages[0]!.id, 5000);
    expect(await jobOf(kofi, job)).toMatchObject({ state: 'agreed', stages: [{ step: 'accepted' }, { step: null }] });
    // Received: the seller's part is ready, 87% on YuhPass Free.
    await db.query("UPDATE market_orders SET step = 'received', money = 'release'");
    onOrderMoney(connected);
    await sweepOrders(full);
    expect(await db.query('SELECT user_id, amount_minor FROM pay_seller_credits')).toEqual([{ user_id: ama.userId, amount_minor: 4350 }]);
    // The next stage is paid, and stops before the seller began: everything goes back through the partner.
    const second = await buy(stages[1]!.id, 7000);
    expect((await send(kofi, `/v1/work/stages/${stages[1]!.id}/cancel`)).statusCode).toBe(200);
    await sweepOrders(full);
    expect((await db.query<{ status: string }>('SELECT status FROM pay_orders WHERE id = $1', [second.id]))[0]!.status).toBe('refunded');
    expect(partner.refunded(second.ref)).toBe(7000);
    expect((await jobOf(kofi, job)).stages[1].step).toBe('refunded');
  });

  it('gives the money back by itself when the quote ran out while someone was paying', async () => {
    const { kofi, job, stages } = await quoted();
    await db.query("UPDATE users SET country = 'US', email_confirmed_at = $2, phone_confirmed_at = $2 WHERE id = $1", [kofi.userId, clock.toISOString()]);
    const o = (await send(kofi, '/v1/pay/orders', { kind: 'work', id: stages[0]!.id, key: 'key-late', seenMinor: 5000 })).json();
    await db.query('UPDATE work_jobs SET quote_until = $2 WHERE id = $1', [job, new Date(clock.getTime() - 1000).toISOString()]);
    partner.succeed((await db.query<{ partner_ref: string }>('SELECT partner_ref FROM pay_orders WHERE id = $1', [o.orderId]))[0]!.partner_ref);
    await sweepPayments({ ...ctx(), environment: 'test', providers: { imageScan: images, payments: partner } } as unknown as AppContext);
    expect((await get(kofi, `/v1/pay/orders/${o.orderId}`)).json()).toMatchObject({ status: 'refunded', why: 'gone' });
    expect(await db.query('SELECT 1 FROM market_orders')).toEqual([]);
  });
});

describe('YuhWork on yuhshi.com', () => {
  it('shows an approved service without its price or its work, and stops with its seller', async () => {
    const [ama, staff] = [await seller('ama.designs'), await staffer('staff.one')];
    const id = await offered(ama, staff);
    const code = (await db.query<{ code: string }>('SELECT code FROM work_services WHERE id = $1', [id]))[0]!.code;
    const open = async (url: string) => (await app.inject({ url: `/v1/public/${url}` })).json();
    const page = await open(`items/work/${code}`);
    expect(page).toMatchObject({ index: false, canonical: `/work/logos-with-a-story-${code}`, thing: { title: 'Logos with a story', free: null, days: 7, languages: ['en', 'fr'], by: { username: 'ama.designs' } } });
    expect(JSON.stringify(page)).not.toMatch(/\b4000\b|from_price|openJob|userId/);
    expect((await send(ama, `/v1/shop/work/${id}/on-site`, { on: true }, 'PUT')).json().on).toBe(true);
    expect((await open('shop/work?category=design')).items).toMatchObject([{ code }]);
    await db.query("UPDATE market_sellers SET paused_at = now(), paused_reason = 'leaving' WHERE user_id = $1", [ama.userId]);
    expect((await open('shop/work')).items).toEqual([]);
    expect((await open(`items/work/${code}`)).private).toBe(true);
  });
});
