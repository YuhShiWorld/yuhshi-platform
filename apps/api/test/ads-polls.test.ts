/** YuhAds: a poll, question or countdown, and a creator's video as an ad (registers/ads.v1.json extra, creators; owner, 2026-12-26). */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { encodePng } from '@yuhshi/scan';
import { countAnswer, pickAd, settleAd, adById, sweepAds, type Asked } from '../src/ads';
import { answersOf, readExtra } from '@yuhshi/registers/ads';
import type { PageResponse } from '../src/safe-fetch';
import { buildServer, type AppContext } from '../src/server';

let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let pay: TestPaymentsProvider;
let clock: Date;
let pages: Record<string, string>;
const ctx = () => ({ db, now: () => clock, providers: { payments: pay, email: mail }, environment: 'test', siteOrigin: 'https://yuhshi.com', pageFetch: fetchPage, files: { remove: async () => undefined }, vault: { get: async () => null } }) as unknown as AppContext;
const fetchPage = async (url: string): Promise<PageResponse> => {
  const html = pages[url];
  if (html === undefined) throw new Error('no page');
  return { status: 200, type: 'text/html', bytes: Buffer.from(html), location: null };
};
beforeEach(async () => {
  clock = new Date('2026-12-01T10:00:00.000Z');
  pages = { 'https://okafor.example/shop': '<title>Okafor</title><p>Cloth</p>' };
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  pay = new TestPaymentsProvider();
  app = await buildServer({ ownerUserIds: [], db, providers: { email: mail, ageCheck: new TestAgeCheckProvider(), payments: pay, textMessages: new TestTextMessageProvider(), imageScan: new TestImageScanner() }, siteOrigin: 'https://yuhshi.com', now: () => clock, environment: 'test', pageFetch: fetchPage });
});
afterEach(async () => {
  await app.close();
  await db.close();
});

type Who = { userId: string; h: { authorization: string } };
async function member(email: string, country = 'US', plan = 'free'): Promise<Who> {
  await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email } });
  const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
  const r = (await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } })).json() as { userId: string; sessionToken: string };
  await db.query("UPDATE users SET country = $2, email_confirmed_at = $3, phone_confirmed_at = $3, age_checked_at = $3, pass_plan = $4, created_at = '2026-10-01' WHERE id = $1", [r.userId, country, clock.toISOString(), plan]);
  return { userId: r.userId, h: { authorization: `Bearer ${r.sessionToken}` } };
}
const call = (w: Who, method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: object) => app.inject({ method, url, headers: w.h, ...(payload ? { payload } : {}) });
let n = 0;
async function addMoney(w: Who, org: string, cents: number) {
  const id = `${org}|money|${cents}`;
  const p = (await call(w, 'GET', `/v1/pay/price?kind=ads&id=${encodeURIComponent(id)}`)).json();
  const o = (await call(w, 'POST', '/v1/pay/orders', { kind: 'ads', id, key: `ads-key-${++n}`, seenMinor: p.amountMinor })).json();
  pay.succeed((await db.query<{ r: string }>('SELECT partner_ref AS r FROM pay_orders WHERE id = $1', [o.orderId]))[0]!.r);
  expect((await call(w, 'GET', `/v1/pay/orders/${o.orderId}`)).json()).toMatchObject({ status: 'paid', amountMinor: cents });
  return o.orderId as string;
}
const png = async (width: number, height: number) => Buffer.from(await encodePng({ width, height, data: new Uint8Array(width * height * 4).fill(180) })).toString('base64');
const make = async (w: Who, org: string, format = 'break', more: object = {}) => {
  const { ad } = (await call(w, 'POST', '/v1/ads', { org, format, name: 'Cloth', lang: 'en' })).json();
  const r = await call(w, 'PUT', `/v1/ads/${ad.id}`, { headline: 'Cloth made by hand', words: 'Handwoven in Lagos, sent as patterns.', subject: 'clothes', link: 'https://okafor.example/shop', ...more });
  expect(r.statusCode, r.body).toBe(200);
  const [x, y] = ['window', 'letter', 'vista'].includes(format) ? [1280, 720] : [720, 720];
  const p = await call(w, 'POST', `/v1/ads/${ad.id}/picture`, { data: await png(x!, y!) });
  expect(p.statusCode, p.body).toBe(201);
  return ad.id as string;
};
const org = async (w: Who, name = 'Okafor Textiles') => (await call(w, 'POST', '/v1/orgs', { name, kind: 'company', country: 'NG' })).json().id as string;

/** A running ad put straight in the database, for many at once. */
async function runs(o: string, maker: string, more: Record<string, unknown> = {}): Promise<string> {
  const id = newId('ad', clock.getTime());
  const all: Record<string, unknown> = { id, org_id: o, maker_id: maker, name: 'x', format: 'photo', thing_kind: 'link', link: 'https://okafor.example/shop', link_host: 'okafor.example', headline: 'Cloth', words: 'Handwoven', lang: 'en', subject: 'clothes', pay_by: 'views', bid_cents: 600, daily_cents: 500, starts_on: '2026-12-01', state: 'running', key: 'k'.repeat(48), created_at: clock.toISOString(), updated_at: clock.toISOString(), ...more };
  const k = Object.keys(all);
  await db.query(`INSERT INTO ads (${k.join(', ')}) VALUES (${k.map((_, i) => `$${i + 1}`).join(', ')})`, Object.values(all));
  return id;
}
const ask = (more: Partial<Asked> = {}): Asked => ({ place: 'home', country: null, topic: null, query: null, lang: 'en', hour: 12, weekday: 2, device: 'phone', near: null, ...more });

const view = async (w: Who, id: string) => (await call(w, 'GET', `/v1/ads/${id}`)).json().ad;
const one = async (w: Who, more: object = {}) => (await call(w, 'POST', '/v1/ads/one', { place: 'home', lang: 'en', hour: 12, weekday: 2, device: 'phone', ...more })).json().ad;
const video = async (w: Who, seconds: number) => {
  const id = newId('video', clock.getTime());
  await db.query("INSERT INTO video_posts (id, owner_id, format, status, visibility, comments, title, seconds, width, height, copies, created_at, posted_at) VALUES ($1, $2, 'glints', 'posted', 'everyone', 'everyone', 'Weaving in Lagos', $3, 1280, 720, $4, $5, $5)", [id, w.userId, seconds, JSON.stringify({ main: { bytes: 100, height: 720 }, small: null }), clock.toISOString()]);
  return id;
};

const O = { event: false, today: '2026-12-01' };
const POLL = { kind: 'poll', question: 'Which cloth next?', options: ['Adire', 'Kente', 'Bogolan'] };
const change = (w: Who, id: string, extra: unknown) => call(w, 'PUT', `/v1/ads/${id}`, { extra });

describe('what may be asked, by hand', () => {
  it('reads a poll, a question and a countdown, and says which part is wrong', () => {
    expect(readExtra({ ...POLL, question: '  Which   cloth next? ', more: 1 }, O)).toEqual({ extra: POLL });
    expect(readExtra({ kind: 'question', question: 'Ever tried adire?', options: ['x'] }, O)).toEqual({ extra: { kind: 'question', question: 'Ever tried adire?' } });
    expect([answersOf(POLL as never), answersOf({ kind: 'question', question: 'x' }), answersOf({ kind: 'countdown', label: 'opens', day: '2026-12-05' })]).toEqual([3, 3, 0]);
    for (const bad of [{ ...POLL, options: ['One'] }, { ...POLL, options: ['a', 'A'] }, { ...POLL, options: ['a', 'b', 'c', 'd', 'e'] }, { ...POLL, options: ['a', 'x'.repeat(31)] }]) expect(readExtra(bad, O)).toEqual({ wrong: 'options' });
    expect(readExtra({ ...POLL, question: 'x'.repeat(81) }, O)).toEqual({ wrong: 'question' });
    expect(readExtra({ kind: 'countdown', label: 'opens', day: '2026-12-01' }, O)).toEqual({ extra: { kind: 'countdown', label: 'opens', day: '2026-12-01' } });
    for (const day of ['2026-11-30', '2026-02-30', 'soon', null]) expect(readExtra({ kind: 'countdown', label: 'opens', day }, O)).toEqual({ wrong: 'day' });
    // With an event, its start is the event's own.
    expect(readExtra({ kind: 'countdown', label: 'starts', day: '2030-01-01' }, { ...O, event: true })).toEqual({ extra: { kind: 'countdown', label: 'starts', day: null } });
    expect(readExtra({ kind: 'quiz' }, O)).toEqual({ wrong: 'kind' });
  });
});

describe('a poll in an ad', () => {
  it('each person answers once, for free; only totals are kept, seen by the business from 5', async () => {
    const boss = await member('boss@example.com');
    const o = await org(boss);
    await addMoney(boss, o, 50_000);
    const id = await runs(o, boss.userId, { extra: JSON.stringify(POLL) });
    const said = async (i: number, answer: unknown) => {
      const p = await member(`p${i}@example.com`);
      const a = await one(p);
      expect(a.extra).toEqual({ ...POLL, done: false });
      return { p, a, r: await call(p, 'POST', `/v1/ads/shows/${a.show}/answer`, { answer }) };
    };
    const first = await said(0, 1);
    expect(first.r.statusCode).toBe(200);
    // Again, or the same answer twice at once: still one.
    await Promise.all([0, 1, 2].map((x) => call(first.p, 'POST', `/v1/ads/shows/${first.a.show}/answer`, { answer: x })));
    expect((await one(first.p)).extra).toEqual({ ...POLL, done: true });
    for (const bad of [3, -1, 1.5, '1', null]) expect((await said(100 + Number(String(bad).length) + Math.random(), bad)).r.statusCode).toBe(404);
    // Someone else's showing isn't theirs to answer.
    expect(await countAnswer(ctx(), (await member('other@example.com')).userId, first.a.show, 0)).toBe(false);
    for (let i = 1; i < 4; i += 1) await said(i, 0);
    expect((await view(boss, id)).answers).toBeNull();
    await said(4, 2);
    expect((await view(boss, id)).answers).toEqual([3, 1, 1]);
    // An answer is never a tap, and costs nothing more.
    expect((await db.query<{ c: string }>('SELECT coalesce(sum(clicks), 0) AS c FROM ad_days WHERE ad_id = $1', [id]))[0]!.c).toEqual(0);
    // What someone chose is nowhere beside who they are, even as a code.
    const columns = (await db.query<{ t: string; c: string }>("SELECT table_name AS t, column_name AS c FROM information_schema.columns WHERE table_name IN ('ad_answered', 'ad_answers') ORDER BY 1, 2")).map((x) => `${x.t}.${x.c}`);
    expect(columns).toEqual(['ad_answered.ad_id', 'ad_answered.who', 'ad_answers.ad_id', 'ad_answers.answer', 'ad_answers.n']);
    expect(JSON.stringify(await db.query('SELECT * FROM ad_answered'))).not.toContain(first.p.userId);
  });
  it('saving the same again changes nothing; another question starts from nothing and is checked', async () => {
    const boss = await member('boss@example.com');
    const o = await org(boss);
    await addMoney(boss, o, 50_000);
    const id = await runs(o, boss.userId, { extra: JSON.stringify(POLL) });
    await db.query('INSERT INTO ad_answers (ad_id, answer, n) VALUES ($1, 0, 9)', [id]);
    expect((await change(boss, id, POLL)).json().ad).toMatchObject({ state: 'running', answers: [9, 0, 0] });
    const ad = (await change(boss, id, { ...POLL, question: 'Which cloth would you wear?' })).json().ad;
    expect(ad.answers).toBeNull();
    expect(ad.state).not.toBe('fix');
  });
  it('never asks about anything private, and its words are checked like the ad’s', async () => {
    const boss = await member('boss@example.com');
    const o = await org(boss);
    const why = async (extra: object) => {
      const id = await runs(o, boss.userId, { extra: JSON.stringify(extra), state: 'checking' });
      await settleAd(ctx(), (await adById(db, id))!);
      return (await view(boss, id)).checks.find((c: { id: string }) => c.id === 'claims');
    };
    expect(await why({ kind: 'question', question: 'Do you have diabetes?' })).toMatchObject({ state: 'fix', why: 'askPrivate' });
    expect(await why({ ...POLL, options: ['Weight loss', 'Shoes'] })).toMatchObject({ state: 'fix' });
    expect(await why(POLL)).toMatchObject({ state: 'ok' });
  });
  it('kinds of ad that have no room for one don’t take one', async () => {
    const boss = await member('boss@example.com');
    const id = await make(boss, await org(boss), 'break');
    expect((await change(boss, id, POLL)).json().ad.extra).toBeNull();
    expect((await change(boss, await make(boss, await org(boss, 'Second'), 'photo'), { ...POLL, options: [] })).statusCode).toBe(422);
  });
});

describe('a countdown', () => {
  it('is gone when its day is over, and an ad that says Ends stops with it', async () => {
    const boss = await member('boss@example.com');
    const o = await org(boss);
    await addMoney(boss, o, 50_000);
    const id = await make(boss, o, 'photo');
    expect((await change(boss, id, { kind: 'countdown', label: 'ends', day: '2026-12-05' })).json().ad).toMatchObject({ endsOn: '2026-12-05', extra: { kind: 'countdown', label: 'ends', day: '2026-12-05' } });
    // The ad's own last day can be earlier, never later.
    expect((await call(boss, 'PUT', `/v1/ads/${id}`, { endsOn: '2026-12-20' })).json().ad.endsOn).toBe('2026-12-05');
    expect((await call(boss, 'PUT', `/v1/ads/${id}`, { endsOn: '2026-12-03' })).json().ad.endsOn).toBe('2026-12-03');
    // Before it ever ran, the day can still be corrected; after that it is never moved to a later one.
    expect((await change(boss, id, { kind: 'countdown', label: 'ends', day: '2026-12-09' })).statusCode).toBe(200);
    await db.query("UPDATE ads SET decided_at = $2 WHERE id = $1", [id, clock.toISOString()]);
    expect((await change(boss, id, { kind: 'countdown', label: 'ends', day: '2026-12-10' })).statusCode).toBe(422);
    expect((await change(boss, id, { kind: 'countdown', label: 'ends', day: '2026-12-08' })).statusCode).toBe(200);
    const open = await runs(o, boss.userId, { extra: JSON.stringify({ kind: 'countdown', label: 'opens', day: '2026-12-01' }) });
    await db.query("UPDATE ads SET state = 'draft' WHERE id <> $1", [open]);
    expect((await one(await member('p@example.com'))).extra).toEqual({ kind: 'countdown', label: 'opens', day: '2026-12-01', at: null });
    clock = new Date('2026-12-02T12:00:00.000Z');
    expect((await one(await member('q@example.com'))).extra).toBeUndefined();
  });
  it('follows its event when the event moves', async () => {
    const boss = await member('boss@example.com');
    const o = await org(boss);
    await addMoney(boss, o, 50_000);
    const ev = newId('event', clock.getTime());
    await db.query("INSERT INTO yuh_events (id, host_id, title, topic, starts_at, minutes, audience, created_at, updated_at) VALUES ($1, $2, 'Jollof night', 'food', '2026-12-20T18:00:00Z', 60, 'public', $3, $3)", [ev, boss.userId, clock.toISOString()]);
    await runs(o, boss.userId, { thing_kind: 'event', thing_id: ev, link: null, link_host: null, extra: JSON.stringify({ kind: 'countdown', label: 'starts', day: null }) });
    expect((await one(await member('p@example.com'))).extra.at).toBe('2026-12-20T18:00:00.000Z');
    await db.query("UPDATE yuh_events SET starts_at = '2026-12-22T18:00:00Z' WHERE id = $1", [ev]);
    expect((await one(await member('q@example.com'))).extra.at).toBe('2026-12-22T18:00:00.000Z');
  });
});

/** A business and a creator whose campaign video is posted for everyone. */
async function lentWorld(seconds = 20) {
  const boss = await member('boss@example.com');
  const o = await org(boss);
  await addMoney(boss, o, 50_000);
  const ama = await member('ama@example.com');
  await db.query("INSERT INTO usernames (name, owner_id, status, claimed_at) VALUES ('ama', $1, 'current', $2)", [ama.userId, clock.toISOString()]);
  const v = await video(ama, seconds);
  const [c, p] = [newId('campaign', clock.getTime()), newId('campaignPlace', clock.getTime())];
  const at = clock.toISOString();
  await db.query("INSERT INTO campaigns (id, org_id, maker_id, brand, title, brief, lang, category, post_kind, post_count, post_days, changes, pay_cents, places, apply_by, state, opened_at, created_at, updated_at) VALUES ($1, $2, $3, 'Okafor Textiles', 'Weaving', 'x', 'en', 'culture', 'glints', 1, 7, 1, 5000, 1, '2026-12-01', 'closed', $4, $4, $4)", [c, o, boss.userId, at]);
  await db.query("INSERT INTO campaign_places (id, campaign_id, user_id, words, state, moved_at, created_at) VALUES ($1, $2, $3, 'x', 'done', $4, $4)", [p, c, ama.userId, at]);
  await db.query("INSERT INTO campaign_videos (video_id, place_id, brand, at) VALUES ($1, $2, 'Okafor Textiles', $3)", [v, p, at]);
  await db.query("UPDATE video_posts SET paid_by = 'Okafor Textiles' WHERE id = $1", [v]);
  const at_ = `/v1/campaigns/places/${p}/videos/${v}`;
  const ask = (until = '2026-12-31') => call(boss, 'POST', `${at_}/ad`, { until });
  const answer = (body: object) => call(ama, 'POST', `${at_}/ad-answer`, body);
  const stop = (w: Who) => call(w, 'POST', `${at_}/ad-stop`, {});
  const state = async (w: Who) => (await call(w, 'GET', `/v1/campaigns/places/${p}`)).json().place.videos[0];
  return { boss, o, ama, v, p, ask, answer, stop, state };
}

describe('a creator’s video as an ad', () => {
  it('never without the creator’s yes; with it, labelled with who paid and whose it is', async () => {
    const x = await lentWorld();
    const { ad } = (await call(x.boss, 'POST', '/v1/ads', { org: x.o, format: 'video', name: 'Loom', lang: 'en' })).json();
    const use = () => call(x.boss, 'PUT', `/v1/ads/${ad.id}`, { video: x.v });
    const offered = async () => (await call(x.boss, 'GET', `/v1/ads/videos?org=${x.o}&format=video`)).json().videos;
    expect([(await use()).statusCode, await offered()]).toEqual([422, []]);
    expect(await x.state(x.boss)).toMatchObject({ mayAd: true });
    // The creator can't be asked for more than a year, and only the business asks.
    expect((await x.ask('2028-01-01')).statusCode).toBe(422);
    expect((await call(x.ama, 'POST', `/v1/campaigns/places/${x.p}/videos/${x.v}/ad`, { until: '2026-12-31' })).statusCode).toBe(403);
    expect((await x.ask()).json().place.videos[0].ad).toEqual({ state: 'asked', until: '2026-12-31' });
    expect((await use()).statusCode).toBe(422);
    // A later day than asked isn't theirs to give by mistake; an earlier one is.
    expect((await x.answer({ yes: true, until: '2027-01-31' })).statusCode).toBe(422);
    expect((await x.answer({ yes: true, until: '2026-12-20' })).json().place.videos[0].ad).toEqual({ state: 'yes', until: '2026-12-20' });
    expect(await offered()).toEqual([{ id: x.v, title: 'Weaving in Lagos', seconds: 20, by: 'ama' }]);
    expect((await use()).json().ad.video).toMatchObject({ id: x.v, live: true, by: 'ama' });
    await db.query("UPDATE ads SET state = 'running', headline = 'Loom', words = 'See it', link = 'https://okafor.example/shop', thing_kind = 'link' WHERE id = $1", [ad.id]);
    const p = await member('p@example.com');
    expect(await one(p)).toMatchObject({ paidLabel: 'Okafor Textiles', creator: 'ama', video: { id: x.v } });
    // Never across a block with the creator, either way.
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [x.ama.userId, p.userId, clock.toISOString()]);
    expect(await one(p)).toBeNull();
    // Another business of the same person has no yes.
    const other = await org(x.boss, 'Second');
    expect((await call(x.boss, 'GET', `/v1/ads/videos?org=${other}&format=video`)).json().videos).toEqual([]);
  });
  it('a no is a no: not explained, not asked again; a question can be taken back', async () => {
    const x = await lentWorld();
    await x.ask();
    expect((await x.stop(x.ama)).statusCode).toBe(409);
    expect((await x.stop(x.boss)).json().place.videos[0].ad.state).toBe('ended');
    expect((await x.ask()).statusCode).toBe(200);
    expect((await x.answer({ yes: false })).json().place.videos[0].ad.state).toBe('no');
    expect((await x.ask()).statusCode).toBe(409);
    expect((await x.answer({ yes: true })).statusCode).toBe(409);
    expect(JSON.stringify(await x.state(x.boss))).not.toMatch(/why|reason/);
  });
  it('a creator takes the yes back and 100 rights end the same night: nothing runs a minute after (YAD-T11)', async () => {
    const x = await lentWorld();
    await x.ask();
    await x.answer({ yes: true });
    for (let i = 0; i < 20; i += 1) await runs(x.o, x.boss.userId, { format: 'video', video_id: x.v });
    for (let i = 0; i < 100; i += 1) await runs(x.o, x.boss.userId, { rights_until: '2026-12-15', rights: JSON.stringify([{ what: 'photo', who: 'Kofi', until: '2026-12-15' }]) });
    const p = await member('p@example.com');
    clock = new Date('2026-12-15T09:59:00.000Z');
    expect(await pickAd(ctx(), p.userId, ask())).not.toBeNull();
    // 09:59:30: taken back. 10:00: the rights' last day is over in the first place on Earth. No clock job has run.
    clock = new Date('2026-12-15T09:59:30.000Z');
    expect((await x.stop(x.ama)).statusCode).toBe(200);
    expect((await db.query<{ n: string }>("SELECT count(*) AS n FROM ads WHERE video_id IS NOT NULL AND (state <> 'ended' OR reason <> 'yes')"))[0]!.n).toEqual(0);
    clock = new Date('2026-12-15T10:00:00.000Z');
    for (let i = 0; i < 20; i += 1) expect(await pickAd(ctx(), p.userId, ask())).toBeNull();
    await sweepAds(ctx());
    expect((await db.query<{ n: string }>("SELECT count(*) AS n FROM ads WHERE state = 'running'"))[0]!.n).toEqual(0);
  });
  it('a last day ends it by itself, even before the clock’s own job', async () => {
    const x = await lentWorld();
    await x.ask('2026-12-10');
    await x.answer({ yes: true });
    const id = await runs(x.o, x.boss.userId, { format: 'video', video_id: x.v });
    const p = await member('p@example.com');
    clock = new Date('2026-12-10T10:00:00.000Z');
    expect(await pickAd(ctx(), p.userId, ask())).toBeNull();
    expect(await view(x.boss, id)).toMatchObject({ state: 'ended', reason: 'yes' });
    await sweepAds(ctx());
    expect((await x.state(x.boss)).ad.state).toBe('ended');
    // Asked again, a new yes is needed.
    expect((await x.ask('2027-02-01')).json().place.videos[0].ad.state).toBe('asked');
  });
  it('only a video everyone can watch, short enough for an ad', async () => {
    const x = await lentWorld(200);
    expect(await x.state(x.boss)).toMatchObject({ mayAd: false });
    expect((await x.ask()).statusCode).toBe(409);
  });
});
