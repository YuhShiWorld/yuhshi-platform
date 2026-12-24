/** YuhCampaign (registers/campaign.v1.json): briefs and their check, applying, choosing and paying, the label, going public, ending. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { MemoryFileStore, TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { leaveCampaigns, sweepCampaigns } from '../src/campaigns';
import { sweepOrders } from '../src/market/orders';
import { buildServer, type AppContext } from '../src/server';

let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let pay: TestPaymentsProvider;
let files: MemoryFileStore;
let clock: Date;
const ctx = () => ({ db, now: () => clock, files, providers: { payments: pay, email: mail }, environment: 'test' }) as unknown as AppContext;
const later = (days: number) => void (clock = new Date(clock.getTime() + days * 86_400_000));
beforeEach(async () => {
  clock = new Date('2026-12-01T10:00:00.000Z');
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  pay = new TestPaymentsProvider();
  files = new MemoryFileStore();
  app = await buildServer({ ownerUserIds: [], db, providers: { email: mail, ageCheck: new TestAgeCheckProvider(), payments: pay, textMessages: new TestTextMessageProvider(), imageScan: new TestImageScanner() }, siteOrigin: 'https://yuhshi.com', now: () => clock, environment: 'test', files });
});
afterEach(async () => {
  await app.close();
  await db.close();
});

type Who = { userId: string; h: { authorization: string } };
async function member(name: string, o: { country?: string; plan?: string; seller?: boolean } = {}): Promise<Who> {
  await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email: `${name}@example.com` } });
  const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
  const r = (await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } })).json() as { userId: string; sessionToken: string };
  const at = clock.toISOString();
  await db.query("UPDATE users SET display_name = $2, country = $3, languages = '{en}', email_confirmed_at = $4, phone_confirmed_at = $4, age_checked_at = $4, pass_plan = $5, created_at = '2026-10-01' WHERE id = $1", [r.userId, name, o.country ?? 'US', at, o.plan ?? 'free']);
  if (o.seller) await db.query('INSERT INTO market_sellers (user_id, identity_at, payout_at, approved_at) VALUES ($1, $2, $2, $2)', [r.userId, at]);
  return { userId: r.userId, h: { authorization: `Bearer ${r.sessionToken}` } };
}
const call = (w: Who, method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: object) => app.inject({ method, url, headers: w.h, ...(payload ? { payload } : method === 'POST' ? { payload: {} } : {}) });
const BRIEF = { title: 'Jollof at home', brief: 'Cook our tomato mix the way your family does, and tell us in your own words who taught you. Show the pot, the steam and the first plate.', lang: 'en', category: 'food', postKind: 'glints', postCount: 1, postDays: 14, changes: 1, countries: ['GH', 'NG'], languages: ['en'], payCents: 12000, places: 2, applyBy: '2026-12-12' };
async function world() {
  const brand = await member('brand');
  const org = (await call(brand, 'POST', '/v1/orgs', { name: 'Adom Foods', kind: 'company', country: 'GH' })).json().id as string;
  const staff = await member('staff');
  await db.query("INSERT INTO staff (user_id, roles, added_at) VALUES ($1, '{content}', $2)", [staff.userId, clock.toISOString()]);
  await db.query("UPDATE sessions SET method = 'passkey' WHERE user_id = $1", [staff.userId]);
  return { brand, org, staff };
}
async function opened(w: Awaited<ReturnType<typeof world>>, over: object = {}): Promise<string> {
  const r = await call(w.brand, 'POST', '/v1/campaigns', { org: w.org, ...BRIEF, ...over });
  expect(r.statusCode, r.body).toBe(201);
  const id = r.json().brief.id as string;
  expect((await call(w.brand, 'POST', `/v1/campaigns/${id}/send`)).json().brief.state).toBe('team');
  expect((await call(w.staff, 'POST', `/internal/v1/campaigns/${id}`, { did: 'approve' })).statusCode).toBe(200);
  return id;
}
const WORDS = 'My grandmother’s pot, my sister’s jokes, and your mix. One minute, filmed at lunch.';
const apply = async (c: Who, id: string) => {
  const r = await call(c, 'POST', `/v1/campaigns/${id}/apply`, { words: WORDS });
  expect(r.statusCode, r.body).toBe(201);
  return r.json().placeId as string;
};
let keys = 0;
async function choose(w: Who, place: string, cents = 12960) {
  const p = (await call(w, 'GET', `/v1/pay/price?kind=campaign&id=${place}`)).json();
  expect(p.amountMinor).toBe(cents);
  const o = (await call(w, 'POST', '/v1/pay/orders', { kind: 'campaign', id: place, key: `campaign-key-${++keys}`, seenMinor: p.amountMinor })).json();
  pay.succeed((await db.query<{ r: string }>('SELECT partner_ref AS r FROM pay_orders WHERE id = $1', [o.orderId]))[0]!.r);
  return (await call(w, 'GET', `/v1/pay/orders/${o.orderId}`)).json();
}
async function video(w: Who, over: { visibility?: string; status?: string; format?: string } = {}): Promise<string> {
  const id = newId('video', clock.getTime());
  const key = `videos/${id}`;
  await files.put(key, new Uint8Array([1, 2, 3]), 'video/mp4');
  await db.query("INSERT INTO video_posts (id, owner_id, format, status, visibility, comments, seconds, width, height, copies, created_at, posted_at, title) VALUES ($1, $2, $3, $4, $5, 'everyone', 30, 720, 1280, $6, $7, $7, 'My pot')", [id, w.userId, over.format ?? 'glints', over.status ?? 'posted', over.visibility ?? 'only-me', JSON.stringify({ main: { key, type: 'video/mp4', bytes: 3, width: 720, height: 1280 } }), clock.toISOString()]);
  // Their first public videos were already looked at.
  await db.query("UPDATE video_posts SET reviewed_by = 'staff' WHERE id = $1 AND visibility = 'everyone'", [id]);
  return id;
}
const seen = async (w: Who) => {
  for (let i = 0; i < 3; i++) await video(w, { visibility: 'everyone' });
  await db.query("UPDATE video_posts SET created_at = created_at - interval '9 days' WHERE owner_id = $1", [w.userId]);
};
const label = async (id: string) => (await db.query<{ b: string | null }>('SELECT paid_by AS b FROM video_posts WHERE id = $1', [id]))[0]!.b;
const place = async (w: Who, id: string) => (await call(w, 'GET', `/v1/campaigns/places/${id}`)).json().place;
const told = async (w: Who, kind = 'campaign-moved') => Number((await db.query<{ n: string }>('SELECT count(*) AS n FROM notifications WHERE user_id = $1 AND kind = $2', [w.userId, kind]))[0]!.n);

describe('a brief', () => {
  it('is made by the people who look after a business, checked by a person, and only then seen', async () => {
    const w = await world();
    const ama = await member('ama', { country: 'GH', seller: true });
    expect((await call(ama, 'POST', '/v1/campaigns', { org: w.org, ...BRIEF })).statusCode).toBe(404);
    for (const [field, value] of [['brief', 'Write to me on WhatsApp +233 24 123 4567 and we talk about it, thank you all very much.'], ['payCents', 100], ['postDays', 5], ['applyBy', '2026-11-30'], ['applyBy', '2026-02-31'], ['countries', ['XX']], ['category', 'cars'], ['postKind', 'lessons'], ['places', 500]] as const)
      expect((await call(w.brand, 'POST', '/v1/campaigns', { org: w.org, ...BRIEF, [field]: value })).json().field, field).toBe(field);
    const id = (await call(w.brand, 'POST', '/v1/campaigns', { org: w.org, title: 'Jollof at home' })).json().brief.id;
    expect((await call(w.brand, 'POST', `/v1/campaigns/${id}/send`)).json().field).toBe('brief');
    const b = (await call(w.brand, 'PUT', `/v1/campaigns/${id}`, BRIEF)).json().brief;
    expect(b).toMatchObject({ payCents: 12000, feeCents: 960, costCents: 12960, placesLeft: 2, missing: [] });
    await call(w.brand, 'POST', `/v1/campaigns/${id}/send`);
    expect((await call(ama, 'GET', '/v1/campaigns')).json().items).toEqual([]);
    expect((await call(ama, 'GET', `/v1/campaigns/${id}`)).statusCode).toBe(404);
    // Staff decline with a reason the business reads; nobody decides on their own business.
    expect((await call(w.staff, 'POST', `/internal/v1/campaigns/${id}`, { did: 'decline' })).json().field).toBe('reason');
    await call(w.staff, 'POST', `/internal/v1/campaigns/${id}`, { did: 'decline', reason: 'unclear', note: 'Say what the video should show.' });
    expect((await call(w.brand, 'GET', `/v1/campaigns/brand?org=${w.org}`)).json().briefs[0]).toMatchObject({ state: 'declined', reason: 'unclear' });
    expect(await told(w.brand, 'campaign-answered')).toBe(1);
    await call(w.brand, 'POST', `/v1/campaigns/${id}/send`);
    await db.query("INSERT INTO org_people (org_id, user_id, role, state, at) VALUES ($1, $2, 'member', 'in', $3)", [w.org, w.staff.userId, clock.toISOString()]);
    expect((await call(w.staff, 'POST', `/internal/v1/campaigns/${id}`, { did: 'approve' })).statusCode).toBe(403);
    await db.query('DELETE FROM org_people WHERE user_id = $1', [w.staff.userId]);
    await call(w.staff, 'POST', `/internal/v1/campaigns/${id}`, { did: 'approve' });
    const [card] = (await call(ama, 'GET', '/v1/campaigns?category=food')).json().items;
    expect(card).toMatchObject({ brand: 'Adom Foods', title: 'Jollof at home', payCents: 12000, youGetCents: 10440, applyBy: '2026-12-12', place: null });
    expect(JSON.stringify(card)).not.toMatch(/"(applied|count|views|likes|taken)":\s*\d+[^}]*"places/);
    expect((await call(ama, 'GET', '/v1/campaigns?category=music')).json().items).toEqual([]);
    // Only for the countries it asks for, and never across a block.
    const lea = await member('lea', { country: 'FR', seller: true });
    expect((await call(lea, 'GET', '/v1/campaigns')).json().items).toEqual([]);
    expect((await call(lea, 'GET', `/v1/campaigns/${id}`)).json().brief.cannot).toBe('country');
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [w.brand.userId, ama.userId, clock.toISOString()]);
    expect((await call(ama, 'GET', '/v1/campaigns')).json().items).toEqual([]);
    expect((await call(ama, 'GET', `/v1/campaigns/${id}`)).statusCode).toBe(404);
  });

  it('can’t change once someone has applied, and a closed business leaves nothing open', async () => {
    const w = await world();
    const ama = await member('ama', { country: 'GH', seller: true });
    const id = await opened(w);
    expect((await call(w.brand, 'PUT', `/v1/campaigns/${id}`, { payCents: 13000 })).json().brief.state).toBe('draft');
    await call(w.brand, 'POST', `/v1/campaigns/${id}/send`);
    await call(w.staff, 'POST', `/internal/v1/campaigns/${id}`, { did: 'approve' });
    const p = await apply(ama, id);
    expect((await call(w.brand, 'PUT', `/v1/campaigns/${id}`, { payCents: 5000 })).statusCode).toBe(409);
    await db.transaction(async (tx) => (await import('../src/orgs')).closeOrg(tx, w.org, clock));
    expect((await place(ama, p)).state).toBe('no');
    expect((await call(ama, 'GET', '/v1/campaigns')).json().items).toEqual([]);
  });
});

describe('a creator in a campaign', () => {
  it('applies after the seller checks, once, and can take it back', async () => {
    const w = await world();
    const id = await opened(w);
    const kojo = await member('kojo', { country: 'GH' });
    expect((await call(kojo, 'POST', `/v1/campaigns/${id}/apply`, { words: WORDS })).json().field).toBe('checks');
    expect((await call(w.brand, 'POST', `/v1/campaigns/${id}/apply`, { words: WORDS })).statusCode).toBe(422);
    const ama = await member('ama', { country: 'GH', seller: true });
    expect((await call(ama, 'POST', `/v1/campaigns/${id}/apply`, { words: 'Call me on +233 24 123 4567 please, thank you' })).json().field).toBe('words');
    const sample = await video(ama, { visibility: 'everyone' });
    expect((await call(ama, 'POST', `/v1/campaigns/${id}/apply`, { words: WORDS, samples: [await video(ama)] })).json().field).toBe('samples');
    const p = (await call(ama, 'POST', `/v1/campaigns/${id}/apply`, { words: WORDS, samples: [sample] })).json().placeId;
    expect((await call(ama, 'POST', `/v1/campaigns/${id}/apply`, { words: WORDS })).statusCode).toBe(409);
    expect(await told(w.brand)).toBe(1);
    expect((await call(kojo, 'GET', `/v1/campaigns/places/${p}`)).statusCode).toBe(404);
    expect((await place(w.brand, p)).samples).toHaveLength(1);
    await call(ama, 'POST', `/v1/campaigns/places/${p}/withdraw`);
    expect((await call(w.brand, 'GET', `/v1/campaigns/places/${p}`)).statusCode).toBe(404);
    expect((await call(w.brand, 'GET', `/v1/campaigns/${id}/creators`)).json().creators).toEqual([]);
    expect((await call(ama, 'POST', `/v1/campaigns/${id}/apply`, { words: WORDS })).json().placeId).toBe(p);
  });

  it('is chosen by paying, shows the business first, goes public with the label, and is paid after the business accepts', async () => {
    const w = await world();
    const ama = await member('ama', { country: 'GH', seller: true, plan: 'pro' });
    await seen(ama);
    const id = await opened(w);
    const p = await apply(ama, id);
    // Only the people who look after the business can choose.
    expect((await call(ama, 'GET', `/v1/pay/price?kind=campaign&id=${p}`)).statusCode).toBeGreaterThanOrEqual(400);
    expect(await choose(w.brand, p)).toMatchObject({ status: 'paid', amountMinor: 12960 });
    expect(await place(ama, p)).toMatchObject({ state: 'chosen', step: 'accepted', youGetCents: 10680, dueAt: '2026-12-15T10:00:00.000Z' });
    expect((await call(ama, 'GET', '/v1/campaigns/mine')).json().items[0]).toMatchObject({ state: 'chosen', post: { kind: 'glints', count: 1 } });
    expect((await place(w.brand, p)).orderId).not.toBeNull();

    later(1);
    const v = await video(ama);
    expect((await call(ama, 'GET', `/v1/campaigns/videos?place=${p}`)).json().videos.map((x: { id: string }) => x.id)).toEqual([v]);
    expect((await call(ama, 'POST', `/v1/campaigns/places/${p}/show`)).statusCode).toBe(409);
    await call(ama, 'POST', `/v1/campaigns/places/${p}/videos`, { video: v });
    expect(await label(v)).toBe('Adom Foods');
    // The business can't watch until it is shown, and can't stop at once any more.
    expect((await call(w.brand, 'GET', `/v1/campaigns/places/${p}/videos/${v}/file`)).statusCode).toBe(404);
    expect((await call(w.brand, 'POST', `/v1/campaigns/places/${p}/stop`)).statusCode).toBe(409);
    expect((await call(ama, 'POST', `/v1/campaigns/places/${p}/post`)).statusCode).toBe(409);
    expect((await call(ama, 'POST', `/v1/campaigns/places/${p}/show`)).json().place.state).toBe('shown');
    expect((await call(w.brand, 'GET', `/v1/campaigns/places/${p}/videos/${v}/file`)).statusCode).toBe(200);
    // One round of changes, as the brief says.
    expect((await call(w.brand, 'POST', `/v1/campaigns/places/${p}/changes`, { words: 'Show the packet once, please.' })).json().place).toMatchObject({ state: 'chosen', changesLeft: 0 });
    await call(ama, 'DELETE', `/v1/campaigns/places/${p}/videos/${v}`);
    expect(await label(v)).toBeNull();
    const v2 = await video(ama);
    await call(ama, 'POST', `/v1/campaigns/places/${p}/videos`, { video: v2 });
    await call(ama, 'POST', `/v1/campaigns/places/${p}/show`);
    expect((await call(w.brand, 'POST', `/v1/campaigns/places/${p}/changes`, { words: 'And once more, please.' })).statusCode).toBe(409);
    await call(w.brand, 'POST', `/v1/campaigns/places/${p}/ok`);
    const posted = await call(ama, 'POST', `/v1/campaigns/places/${p}/post`);
    expect(posted.json().place, posted.body).toMatchObject({ state: 'posted', step: 'delivered', reviewUntil: '2026-12-09T10:00:00.000Z' });
    expect((await db.query<{ v: string }>('SELECT visibility AS v FROM video_posts WHERE id = $1', [v2]))[0]!.v).toBe('everyone');

    // Taken down while the business is still looking: not posted, and the money stays held.
    await db.query("UPDATE video_posts SET visibility = 'only-me' WHERE id = $1", [v2]);
    expect(await sweepCampaigns(ctx())).toMatchObject({ down: 1 });
    later(8);
    await sweepOrders(ctx());
    expect(await place(ama, p)).toMatchObject({ state: 'ok', step: 'in-progress', money: 'held' });
    await call(ama, 'POST', `/v1/campaigns/places/${p}/post`);
    expect((await call(w.brand, 'POST', `/v1/campaigns/places/${p}/accept`)).json().place).toMatchObject({ state: 'done', step: 'received' });
    await sweepOrders(ctx());
    expect((await db.query<{ a: number; u: string }>('SELECT amount_minor AS a, user_id AS u FROM pay_seller_credits'))[0]).toEqual({ a: 10680, u: ama.userId });
    expect(await label(v2)).toBe('Adom Foods');
    const sums = await db.query<{ s: string }>('SELECT posting, sum(amount_minor)::text AS s FROM pay_ledger GROUP BY posting');
    expect(sums.every((x) => x.s === '0')).toBe(true);
  });

  it('waits for YuhShi’s person when the creator’s first public videos are looked at, and may post after 3 days without an answer', async () => {
    const w = await world();
    const ama = await member('ama', { country: 'GH', seller: true });
    const p = await apply(ama, await opened(w));
    await choose(w.brand, p);
    const v = await video(ama);
    await call(ama, 'POST', `/v1/campaigns/places/${p}/videos`, { video: v });
    await call(ama, 'POST', `/v1/campaigns/places/${p}/show`);
    expect((await place(ama, p)).mayPost).toBe(false);
    later(3);
    expect((await place(ama, p)).mayPost).toBe(true);
    expect((await call(ama, 'POST', `/v1/campaigns/places/${p}/post`)).json().place.state).toBe('posting');
    expect(await sweepCampaigns(ctx())).toMatchObject({ posted: 0 });
    await db.query("UPDATE video_posts SET status = 'posted', reviewed_by = 'staff' WHERE id = $1", [v]);
    expect(await sweepCampaigns(ctx())).toMatchObject({ posted: 1 });
    expect((await place(w.brand, p)).state).toBe('posted');
    // Nobody says anything: after the review days it counts as accepted.
    later(8);
    await sweepOrders(ctx());
    expect(await sweepCampaigns(ctx())).toMatchObject({ done: 1 });
    expect((await place(ama, p)).state).toBe('done');
  });

  it('stops with all of the money back, and the last place is sold once', async () => {
    const w = await world();
    const [ama, efe, ngozi] = [await member('ama', { country: 'GH', seller: true }), await member('efe', { country: 'NG', seller: true }), await member('ngozi', { country: 'NG', seller: true })];
    const id = await opened(w, { places: 1 });
    const [a, b] = [await apply(ama, id), await apply(efe, id)];
    const keep = (await call(w.brand, 'GET', `/v1/pay/price?kind=campaign&id=${b}`)).json();
    const second = (await call(w.brand, 'POST', '/v1/pay/orders', { kind: 'campaign', id: b, key: 'campaign-second', seenMinor: keep.amountMinor })).json();
    await choose(w.brand, a);
    pay.succeed((await db.query<{ r: string }>('SELECT partner_ref AS r FROM pay_orders WHERE id = $1', [second.orderId]))[0]!.r);
    expect((await call(w.brand, 'GET', `/v1/pay/orders/${second.orderId}`)).json().status).toMatch(/refund/);
    expect((await place(efe, b)).state).toBe('applied');
    // Full: nobody else is asked to apply.
    expect((await call(ngozi, 'GET', '/v1/campaigns')).json().items).toEqual([]);
    expect((await call(ngozi, 'GET', `/v1/campaigns/${id}`)).json().brief.cannot).toBe('full');
    expect((await call(ama, 'POST', `/v1/campaigns/places/${a}/stop`)).json().place).toMatchObject({ state: 'stopped', step: 'cancelled' });
    await sweepOrders(ctx());
    expect((await db.query<{ s: string }>("SELECT status AS s FROM pay_orders WHERE item_id = $1", [a]))[0]!.s).toMatch(/refund/);
    // Its place is free again.
    await choose(w.brand, b);
    later(15);
    expect(await sweepCampaigns(ctx())).toMatchObject({ late: 1 });
    expect((await place(w.brand, b)).maySelfStop).toBe(true);
    expect((await call(w.brand, 'POST', `/v1/campaigns/places/${b}/stop`)).statusCode).toBe(200);
  });

  it('talks inside, without contact details, and rings once until the other side has looked', async () => {
    const w = await world();
    const ama = await member('ama', { country: 'GH', seller: true });
    const p = await apply(ama, await opened(w));
    await place(w.brand, p);
    for (const words of ['Hello!', 'Is Saturday good?', 'I have two ideas.']) expect((await call(ama, 'POST', `/v1/campaigns/places/${p}/say`, { words })).statusCode).toBe(200);
    expect(await told(w.brand)).toBe(2);
    expect((await call(ama, 'POST', `/v1/campaigns/places/${p}/say`, { words: 'My WhatsApp is +233 24 123 4567' })).statusCode).toBe(422);
    expect((await place(w.brand, p)).notes.filter((n: { event: string | null }) => !n.event)).toHaveLength(3);
    expect((await call(w.brand, 'POST', `/v1/campaigns/${p}/report`, { reason: 'spam' })).statusCode).toBe(200);
  });

  it('answers everyone when the days to choose are over, and lets go of an account that leaves', async () => {
    const w = await world();
    const [ama, efe] = [await member('ama', { country: 'GH', seller: true }), await member('efe', { country: 'NG', seller: true })];
    const id = await opened(w);
    const [a, b] = [await apply(ama, id), await apply(efe, id)];
    await db.transaction((tx) => leaveCampaigns(tx, efe.userId, clock));
    expect((await db.query<{ state: string; words: string }>('SELECT state, words FROM campaign_places WHERE id = $1', [b]))[0]).toEqual({ state: 'withdrawn', words: '' });
    later(20);
    expect(await sweepCampaigns(ctx())).toMatchObject({ closed: 0 });
    later(7);
    expect(await sweepCampaigns(ctx())).toMatchObject({ closed: 1 });
    expect((await place(ama, a)).state).toBe('no');
    expect(await told(ama)).toBe(1);
  });
});
