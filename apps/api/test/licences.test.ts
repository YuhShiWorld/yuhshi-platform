/** Licences and licences of their own (registers/market.v1.json licensing; owner, 2026-12-29). */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { buildServer, type AppContext } from '../src/server';
import { places } from '@yuhshi/registers';
import { market as M, priceIn } from '@yuhshi/registers/market';
import { decode, encodePng } from '@yuhshi/scan';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { periodEnd } from '@yuhshi/registers/billing';
import { onOrderMoney, orderMoneyNow, sweepOrders } from '../src/market/orders';
import { sweepOrders as sweepPayments } from '../src/modules/billing';
import { fulfilSale, salePrice, sellerCheckPassed, sweepMarket } from '../src/modules/market';
import { MemoryFileStore } from '@yuhshi/providers';
import { blocking } from '@yuhshi/registers/rights';
import { sweepLicences } from '../src/market/licences';
import { checkSound, registryChanged } from '../src/modules/rights';
import { audioFileType, takeAudioFile } from '../src/video';
import type { WebAuthn } from '../src/webauthn';

const fakeWebAuthn: WebAuthn = {
  async registrationOptions() {
    const challenge = `reg-${Math.random().toString(36).slice(2)}`;
    return { challenge, options: { challenge } };
  },
  async verifyRegistration({ response, expectedChallenge }) {
    const r = response as { id?: string; challenge?: string };
    return r?.challenge === expectedChallenge && r.id ? { id: r.id, publicKey: 'pk', counter: 0, transports: ['internal'] } : null;
  },
  async authenticationOptions() {
    const challenge = `auth-${Math.random().toString(36).slice(2)}`;
    return { challenge, options: { challenge } };
  },
  async verifyAuthentication({ response, expectedChallenge, passkey }) {
    const r = response as { id?: string; challenge?: string; counter?: number };
    return r?.challenge === expectedChallenge && r.id === passkey.id ? { newCounter: r.counter ?? passkey.counter + 1 } : null;
  },
};

let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let age: TestAgeCheckProvider;
let images: TestImageScanner;
let pay: TestPaymentsProvider;
let files: MemoryFileStore;
let clock = new Date('2026-12-01T10:00:00.000Z');

beforeEach(async () => {
  clock = new Date('2026-12-01T10:00:00.000Z');
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  age = new TestAgeCheckProvider();
  images = new TestImageScanner();
  pay = new TestPaymentsProvider();
  files = new MemoryFileStore();
  app = await buildServer({
    db,
    providers: { email: mail, ageCheck: age, payments: pay, textMessages: new TestTextMessageProvider(), imageScan: images },
    siteOrigin: 'https://yuhshi.com',
    now: () => clock,
    webauthn: fakeWebAuthn,
    files,
    environment: 'test',
  });
});
afterEach(async () => {
  await app.close();
  await db.close();
});

const auth = (t: string) => ({ authorization: `Bearer ${t}` });
async function signIn(email: string) {
  await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email } });
  const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
  return (await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } })).json() as { userId: string; sessionToken: string };
}
async function member(email: string, username: string) {
  const who = await signIn(email);
  await app.inject({ method: 'POST', url: '/v1/me/names', headers: auth(who.sessionToken), payload: { realName: `${username} Real`, displayName: username } });
  await app.inject({ method: 'POST', url: '/v1/usernames', headers: auth(who.sessionToken), payload: { username } });
  const { checkId } = (await app.inject({ method: 'POST', url: '/v1/age-check', headers: auth(who.sessionToken), payload: { method: 'mobile-network' } })).json();
  age.set(age.lastRef(), 'adult');
  await app.inject({ method: 'POST', url: `/v1/age-check/${checkId}/finish`, headers: auth(who.sessionToken) });
  return who;
}
/** A staff member with the content role, signed in with a passkey (L21). */
async function staffer(email: string, roles = '{content,safety}') {
  const first = await signIn(email);
  const id = `cred-${email}`;
  const reg = (await app.inject({ method: 'POST', url: '/v1/passkeys/register/options', headers: auth(first.sessionToken) })).json();
  await app.inject({ method: 'POST', url: '/v1/passkeys/register/verify', headers: auth(first.sessionToken), payload: { challengeId: reg.challengeId, response: { id, challenge: reg.options.challenge }, name: 'Laptop' } });
  const opts = (await app.inject({ method: 'POST', url: '/v1/auth/passkey/options' })).json();
  const done = (await app.inject({ method: 'POST', url: '/v1/auth/passkey/finish', payload: { challengeId: opts.challengeId, response: { id, challenge: opts.options.challenge }, deviceName: 'Laptop' } })).json();
  await db.query("INSERT INTO staff (user_id, roles, added_at) VALUES ($1, $2, now())", [first.userId, roles]);
  return { userId: first.userId, sessionToken: done.sessionToken as string };
}
const get = (t: string, url: string) => app.inject({ method: 'GET', url, headers: auth(t) });
const post = (t: string, url: string, payload: Record<string, unknown> = {}) => app.inject({ method: 'POST', url, headers: auth(t), payload });


const ctx = () => ({ db, now: () => clock, files, providers: { imageScan: images } }) as unknown as AppContext;
type T = { userId: string; sessionToken: string };
const bin = (t: string, url: string, payload: Buffer) => app.inject({ method: 'POST', url, headers: { ...auth(t), 'content-type': 'application/x-yuhshi-piece' }, payload });
const del = (t: string, url: string) => app.inject({ method: 'DELETE', url, headers: auth(t) });
const put = (t: string, url: string, payload: Record<string, unknown>) => app.inject({ method: 'PUT', url, headers: auth(t), payload });
async function png(w = 900, h = 700): Promise<string> {
  const data = new Uint8Array(w * h * 4);
  for (let i = 0; i < data.length; i += 4) data.set([30, 140, 126, 255], i);
  return Buffer.from(await encodePng({ data, width: w, height: h })).toString('base64');
}
const PDF = Buffer.from('%PDF-1.7\n1 0 obj <<>> endobj\n%%EOF');
let sets = 0;
async function addFile(who: T, id: string, bytes: Buffer, name: string, more: Record<string, unknown> = {}) {
  const set = `set-test-${++sets}`;
  await bin(who.sessionToken, `/v1/market/listings/${id}/pieces?set=${set}&n=0`, bytes);
  return post(who.sessionToken, `/v1/market/listings/${id}/files`, { set, count: 1, name, ...more });
}
async function seller(name: string): Promise<T> {
  const s = await member(`${name}@example.com`, name);
  await post(s.sessionToken, '/v1/market/selling/rules');
  return s;
}
/** An ebook ready to send: words, a price or free, its file and a first page. */
async function ebook(who: T, over: Record<string, unknown> = {}): Promise<string> {
  const made = await post(who.sessionToken, '/v1/market/listings', { category: 'ebooks', title: 'Lagos nights', about: 'A novella about one night market and three friends.', languages: ['en'], prices: { free: true }, ...over });
  const id = made.json().listing.id as string;
  expect((await addFile(who, id, PDF, 'Lagos nights.pdf')).json()).toMatchObject({ ok: true });
  expect((await post(who.sessionToken, `/v1/market/listings/${id}/pictures`, { data: await png() })).json()).toMatchObject({ ok: true });
  return id;
}
async function listed(who: T, staff: T, over: Record<string, unknown> = {}): Promise<string> {
  const id = await ebook(who, over);
  const sent = await post(who.sessionToken, `/v1/market/listings/${id}/send`);
  expect(sent.json().listing.state).toBe('waiting');
  expect((await post(staff.sessionToken, `/internal/v1/market/listings/${id}`, { approve: true })).statusCode).toBe(200);
  return id;
}
async function checked(who: T, one: T, two: T) {
  await post(who.sessionToken, '/v1/market/selling/checks');
  await sellerCheckPassed(db, who.userId, 'identity', clock);
  await sellerCheckPassed(db, who.userId, 'payout', clock);
  await post(one.sessionToken, `/internal/v1/market/sellers/${who.userId}/approve`);
  await post(two.sessionToken, `/internal/v1/market/sellers/${who.userId}/approve`);
}
const kinds = async (who: T) => (await db.query<{ kind: string }>('SELECT kind FROM notifications WHERE user_id = $1 ORDER BY at, id', [who.userId])).map((n) => n.kind);

/** A made-up song: notes with overtones from a seeded walk, as 16-bit WAV at 44.1 kHz. */
function song(seed: number, seconds: number): Uint8Array {
  const rate = 44100;
  let s = seed;
  const rand = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
  const n = Math.round(seconds * rate);
  const pcm = new Int16Array(n);
  const noteLen = Math.round(0.3 * rate);
  for (let start = 0; start < n; start += noteLen) {
    const f = 220 * 2 ** (Math.floor(rand() * 24) / 12);
    const g = 220 * 2 ** (Math.floor(rand() * 24) / 12);
    for (let i = 0; i < noteLen && start + i < n; i++) {
      const t = i / rate;
      const v = 0.3 * Math.min(1, i / 200) * Math.exp(-t * 3) * (Math.sin(2 * Math.PI * f * t) + 0.5 * Math.sin(4 * Math.PI * f * t) + 0.4 * Math.sin(2 * Math.PI * g * t));
      pcm[start + i] = Math.round(Math.max(-1, Math.min(1, v)) * 32767);
    }
  }
  const out = new Uint8Array(44 + pcm.byteLength);
  const dv = new DataView(out.buffer);
  const tag = (at: number, t: string) => [...t].forEach((c, i) => (out[at + i] = c.charCodeAt(0)));
  tag(0, 'RIFF'); dv.setUint32(4, 36 + pcm.byteLength, true); tag(8, 'WAVE'); tag(12, 'fmt ');
  dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true); dv.setUint32(24, rate, true); dv.setUint32(28, rate * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
  tag(36, 'data'); dv.setUint32(40, pcm.byteLength, true);
  out.set(new Uint8Array(pcm.buffer), 44);
  return out;
}

const send = (t: string, url: string, body: Uint8Array) => app.inject({ method: 'POST', url, headers: { ...auth(t), 'content-type': 'application/octet-stream' }, payload: Buffer.from(body) });
const printOf = async (wav: Uint8Array) => ((r) => (r.ok ? r.print : null))(await takeAudioFile(wav, audioFileType(wav)!));
const FOR = { what: 'Curtains and cushions for a small hotel group.', place: 'one', length: '3y' };
const last = async (who: T) => (await db.query<{ kind: string }>('SELECT kind FROM notifications WHERE user_id = $1 ORDER BY at DESC, id DESC', [who.userId]))[0]?.kind;
/** Pays for something in the one checkout, at the price it says. */
let keys = 0;
async function buy(who: T, id: string) {
  await db.query('UPDATE users SET phone_confirmed_at = $2 WHERE id = $1', [who.userId, clock.toISOString()]);
  const p = (await get(who.sessionToken, `/v1/pay/price?kind=listing&id=${encodeURIComponent(id)}`)).json();
  if (!p.ok) return { price: p, paid: null };
  const o = (await post(who.sessionToken, '/v1/pay/orders', { kind: 'listing', id, key: `licence-key-${++keys}-0000`, seenMinor: p.amountMinor })).json();
  if (!o.ok) throw new Error(JSON.stringify(o));
  pay.succeed((await db.query<{ partner_ref: string }>('SELECT partner_ref FROM pay_orders WHERE id = $1', [o.orderId]))[0]!.partner_ref);
  await sweepPayments(ctxPay());
  return { price: p, paid: o, order: (await db.query<{ status: string }>('SELECT status FROM pay_orders WHERE id = $1', [o.orderId]))[0] };
}
async function people() {
  const [one, two] = [await staffer('one@example.com', '{content,safety,legal}'), await staffer('two@example.com')];
  const ama = await seller('ama.mensah');
  await checked(ama, one, two);
  const kofi = await member('kofi@example.com', 'kofi.boateng');
  return { ama, kofi, one, two };
}
const ctxPay = () => ({ ...ctx(), providers: { imageScan: images, payments: pay }, environment: 'test' }) as unknown as AppContext;
const PATTERN = { category: 'patterns-textures', title: 'Riverside weave', about: 'Twenty-four seamless patterns.', prices: { commercial: 2900, extended: 9000 } };
async function pattern(ama: T, staff: T, takes = true, over: Record<string, unknown> = {}) {
  const id = (await post(ama.sessionToken, '/v1/market/listings', { ...PATTERN, ...over })).json().listing.id as string;
  await addFile(ama, id, Buffer.from(await png(), 'base64'), 'Weave.png');
  await post(ama.sessionToken, `/v1/market/listings/${id}/pictures`, { data: await png() });
  await post(ama.sessionToken, `/v1/market/listings/${id}/send`);
  expect((await post(staff.sessionToken, `/internal/v1/market/listings/${id}`, { approve: true })).statusCode).toBe(200);
  if (takes) await post(ama.sessionToken, `/v1/market/listings/${id}/licensing`, { takes: true });
  return id;
}
const proof = (number: string) => app.inject({ url: `/v1/public/licences/${number}` });

describe('a licence', () => {
  it('has a number, and its proof shows only once its holder says so', async () => {
    const { ama, kofi, one } = await people();
    const id = await pattern(ama, one);
    const found = (await get(kofi.sessionToken, '/v1/market/licensing?kind=commercial')).json();
    expect(found.items).toMatchObject([{ id, price: 2900 }]);
    expect((await get(kofi.sessionToken, '/v1/market/licensing?kind=personal')).json().items).toEqual([]);
    const order = await fulfilSale(ctx(), { userId: kofi.userId, listingId: id, way: 'commercial', amount: 2900, currency: 'USD', paymentRef: 'pay-1' });
    await fulfilSale(ctx(), { userId: kofi.userId, listingId: id, way: 'commercial', amount: 2900, currency: 'USD', paymentRef: 'pay-1' });
    const mine = (await get(kofi.sessionToken, '/v1/market/licences')).json().licences;
    expect(mine).toMatchObject([{ kind: 'commercial', runs: true, shown: false, named: false, orderId: order.id }]);
    const number = mine[0].number as string;
    expect(number).toMatch(/^YL-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    const never = (await proof('YL-0000-0000')).body;
    expect((await proof(number)).body).toBe(never);
    expect((await post(ama.sessionToken, `/v1/market/licences/${mine[0].id}`, { shown: true })).statusCode).toBe(404);
    await post(kofi.sessionToken, `/v1/market/licences/${mine[0].id}`, { shown: true });
    const shown = (await proof(number.toLowerCase().replaceAll('-', ''))).json().licence;
    expect(shown).toMatchObject({ number, kind: 'commercial', title: 'Riverside weave', maker: 'ama.mensah', name: null });
    expect(Object.keys(shown)).not.toEqual(expect.arrayContaining(['amount']));
    await post(kofi.sessionToken, `/v1/market/licences/${mine[0].id}`, { named: true });
    expect((await proof(number)).json().licence.name).toBe('kofi.boateng');
    // Turned off, the name goes with it; and what was paid back is no licence any more.
    await post(kofi.sessionToken, `/v1/market/licences/${mine[0].id}`, { shown: false });
    expect((await proof(number)).body).toBe(never);
    await post(kofi.sessionToken, `/v1/market/licences/${mine[0].id}`, { shown: true });
    expect((await proof(number)).json().licence.name).toBeNull();
    await db.query('UPDATE market_owned SET ended_at = $1 WHERE user_id = $2', [clock.toISOString(), kofi.userId]);
    expect((await proof(number)).body).toBe(never);
    expect((await get(kofi.sessionToken, '/v1/market/licences')).json().licences).toMatchObject([{ runs: false }]);
  });
  it('shows no proof for an item YuhShi took down', async () => {
    const { ama, kofi, one } = await people();
    const id = await pattern(ama, one);
    await fulfilSale(ctx(), { userId: kofi.userId, listingId: id, way: 'extended', amount: 9000, currency: 'USD', paymentRef: 'pay-1' });
    const c = (await get(kofi.sessionToken, '/v1/market/licences')).json().licences[0];
    await post(kofi.sessionToken, `/v1/market/licences/${c.id}`, { shown: true });
    expect((await proof(c.number)).statusCode).toBe(200);
    await post(one.sessionToken, `/internal/v1/market/listings/${id}/take-down`, { reason: 'Copied from another maker.' });
    expect((await proof(c.number)).statusCode).toBe(404);
  });
});

describe('a licence of its own', () => {
  it('is asked for, priced, and becomes theirs only when it is paid', async () => {
    const { ama, kofi, one } = await people();
    const id = await pattern(ama, one, false);
    const ask = (body: object = {}) => post(kofi.sessionToken, `/v1/market/items/${id}/licence-asks`, { ...FOR, ...body });
    expect((await ask()).statusCode).toBe(403);
    await post(ama.sessionToken, `/v1/market/listings/${id}/licensing`, { takes: true });
    expect((await get(kofi.sessionToken, '/v1/market/licensing?kind=own')).json().items).toMatchObject([{ id, price: null }]);
    expect((await ask({ what: 'Curtains' })).json().field).toBe('what');
    expect((await ask({ what: 'Curtains for a hotel, write to me at kofi@example.com' })).json().field).toBe('what');
    expect((await ask({ place: 'moon' })).json().field).toBe('place');
    expect((await ask({ length: 'constructor' })).json().field).toBe('length');
    expect((await post(ama.sessionToken, `/v1/market/items/${id}/licence-asks`, FOR)).statusCode).toBe(422);
    const askId = (await ask()).json().id as string;
    expect((await ask()).statusCode).toBe(409);
    expect(await last(ama)).toBe('licence-moved');
    expect((await get(one.sessionToken, `/v1/market/licence-asks/${askId}`)).statusCode).toBe(404);
    expect((await buy(kofi, askId)).price.ok).toBe(false);
    expect((await post(kofi.sessionToken, `/v1/market/licence-asks/${askId}/price`, { price: 500 })).statusCode).toBe(403);
    expect((await post(ama.sessionToken, `/v1/market/licence-asks/${askId}/price`, { price: 499 })).json().field).toBe('price');
    expect((await post(ama.sessionToken, `/v1/market/licence-asks/${askId}/price`, { price: 200001 })).json().field).toBe('price');
    expect((await post(ama.sessionToken, `/v1/market/licence-asks/${askId}/price`, { price: 45000 })).json().ask).toMatchObject({ state: 'priced', price: 45000, gets: 40500 });
    expect(await last(kofi)).toBe('licence-moved');
    expect((await buy(ama, askId)).price.ok).toBe(false);
    const b = await buy(kofi, askId);
    expect(b.order).toMatchObject({ status: 'paid' });
    const c = (await get(kofi.sessionToken, '/v1/market/licences')).json().licences[0];
    expect(c).toMatchObject({ kind: 'own', what: FOR.what, place: 'one', length: '3y', only: false, runs: true, until: '2029-12-01T10:00:00.000Z' });
    expect((await get(kofi.sessionToken, '/v1/market/library')).json().items).toMatchObject([{ id, way: 'own' }]);
    expect((await get(ama.sessionToken, '/v1/market/orders?as=seller')).json().orders).toMatchObject([{ way: 'own', amount: 45000, sellerGets: 40500 }]);
    expect((await get(kofi.sessionToken, `/v1/market/licence-asks/${askId}`)).json().ask).toMatchObject({ state: 'paid', licenceId: c.id });
    // Paid once: a second payment for it can't be started.
    await expect(buy(kofi, askId)).rejects.toThrow(/already have/);
    clock = new Date('2029-12-01T10:00:01.000Z');
    expect((await db.query("SELECT 1 FROM market_licences c WHERE EXISTS (SELECT 1 FROM market_owned o WHERE o.way = c.way AND o.until > $1)", [clock.toISOString()])).length).toBe(0);
  });
  it('makes someone the only one: the item leaves the sale, other requests close, and it can come back after', async () => {
    const { ama, kofi, one, two } = await people();
    const id = await pattern(ama, one);
    await fulfilSale(ctx(), { userId: two.userId, listingId: id, way: 'commercial', amount: 2900, currency: 'USD', paymentRef: 'pay-1' });
    const mina = await member('mina@example.com', 'mina.park');
    const other = (await post(mina.sessionToken, `/v1/market/items/${id}/licence-asks`, FOR)).json().id;
    await post(ama.sessionToken, `/v1/market/licence-asks/${other}/price`, { price: 5000 });
    const askId = (await post(kofi.sessionToken, `/v1/market/items/${id}/licence-asks`, { ...FOR, length: '1y', only: true })).json().id;
    await post(ama.sessionToken, `/v1/market/licence-asks/${askId}/price`, { price: 200000 });
    await buy(kofi, askId);
    expect((await get(mina.sessionToken, '/v1/market')).json().items).toEqual([]);
    expect((await buy(mina, `${id}:commercial`)).price.ok).toBe(false);
    expect((await buy(mina, other)).price.ok).toBe(false);
    expect((await get(mina.sessionToken, `/v1/market/licence-asks/${other}`)).json().ask).toMatchObject({ state: 'closed', why: 'gone' });
    // Who had it keeps it.
    expect((await get(two.sessionToken, '/v1/market/library')).json().items).toMatchObject([{ id }]);
    expect((await post(ama.sessionToken, `/v1/market/listings/${id}/pause`, { on: false })).json().field).toBe('only');
    expect((await get(ama.sessionToken, `/v1/market/listings/${id}/licensing`)).json().only.until).toBe('2027-12-01T10:00:00.000Z');
    clock = new Date('2027-12-01T10:00:01.000Z');
    expect(await sweepLicences(ctx())).toMatchObject({ free: 1 });
    expect((await db.query<{ p: unknown }>('SELECT paused_at AS p FROM market_listings WHERE id = $1', [id]))[0]!.p).not.toBeNull();
    await db.query('UPDATE market_listings SET paused_at = NULL WHERE id = $1', [id]);
    expect(await salePrice(db, id, 'commercial', mina.userId)).toMatchObject({ amount: 2900 });
  });
  it('closes by itself after 7 days, at a no, and never across a block', async () => {
    const { ama, kofi, one } = await people();
    const id = await pattern(ama, one);
    const ask = async () => (await post(kofi.sessionToken, `/v1/market/items/${id}/licence-asks`, FOR)).json().id as string;
    const state = async (x: string) => (await get(kofi.sessionToken, `/v1/market/licence-asks/${x}`)).json().ask;
    const a = await ask();
    clock = new Date(clock.getTime() + 7 * 86_400_000);
    await sweepLicences(ctx());
    expect((await db.query<{ closed_why: string }>('SELECT closed_why FROM market_licence_asks WHERE id = $1', [a]))[0]!.closed_why).toBe('no-answer');
    const b = await ask();
    await post(ama.sessionToken, `/v1/market/licence-asks/${b}/no`);
    expect(await state(b)).toMatchObject({ state: 'closed', why: 'maker-no' });
    const c = await ask();
    await post(ama.sessionToken, `/v1/market/licence-asks/${c}/price`, { price: 5000 });
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [ama.userId, kofi.userId, clock.toISOString()]);
    expect((await buy(kofi, c)).price.ok).toBe(false);
    expect((await get(kofi.sessionToken, `/v1/market/licence-asks/${c}`)).statusCode).toBe(404);
    expect((await get(ama.sessionToken, '/v1/market/licence-asks?as=maker')).json().asks).toEqual([]);
  });
});

describe('a song', () => {
  it('can be sold by who registered it, and a commercial licence clears it for its buyer alone', async () => {
    const { ama, kofi, one } = await people();
    const mina = await member('mina@example.com', 'mina.park');
    const wav = song(7, 40);
    const beat = async (who: T) => (await post(who.sessionToken, '/v1/market/listings', { category: 'beats', title: 'Lights on the lagoon', about: 'A song for the evening.', prices: { personal: 500, commercial: 2500 } })).json().listing.id as string;
    // On sale before it is registered: heard again once a reviewer approves the song.
    const id = await beat(ama);
    expect((await addFile(ama, id, Buffer.from(wav), 'Lights.wav')).json().ok).toBe(true);
    await post(ama.sessionToken, `/v1/market/listings/${id}/send`);
    await post(one.sessionToken, `/internal/v1/market/listings/${id}`, { approve: true });
    await send(ama.sessionToken, '/v1/rights/songs?title=Lights&artist=Ama&holder=Ama&contact=ama%40example.com&confirm=1', wav);
    const reg = (await get(one.sessionToken, '/internal/v1/rights/waiting')).json().songs[0].id;
    expect((await post(one.sessionToken, `/internal/v1/rights/songs/${reg}/decide`, { approve: true })).statusCode).toBe(200);
    // Her own song in another item of hers; nobody else can sell it.
    expect((await addFile(ama, await beat(ama), Buffer.from(wav), 'Again.wav')).json().ok).toBe(true);
    await post(mina.sessionToken, '/v1/market/selling/rules');
    expect((await addFile(mina, await beat(mina), Buffer.from(wav), 'Mine.wav')).json().message).toMatch(/a registered song/);
    const heard = async (who: T) => blocking(await checkSound(db, clock, `test:${who.userId}`, who.userId, (await printOf(wav))!)).length;
    expect(await heard(ama)).toBe(0);
    expect(await heard(kofi)).toBe(1);
    await fulfilSale(ctx(), { userId: kofi.userId, listingId: id, way: 'personal', amount: 500, currency: 'USD', paymentRef: 'pay-1' });
    expect(await heard(kofi)).toBe(1);
    await fulfilSale(ctx(), { userId: kofi.userId, listingId: id, way: 'commercial', amount: 2500, currency: 'USD', paymentRef: 'pay-2' });
    expect(await heard(kofi)).toBe(0);
    expect(await heard(mina)).toBe(1);
    await db.query("UPDATE rights_songs SET kind = 'reported'");
    registryChanged();
    expect(await heard(kofi)).toBe(1);
  }, 120_000);
});
