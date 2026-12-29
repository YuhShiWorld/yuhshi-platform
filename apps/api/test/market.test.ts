/** YuhMarket on the server (Master Blueprint 24, L18; registers/market.v1.json and orders.v1.json). */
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
/** A zip holding empty files with these names, optionally marked as locked. */
function zip(names: string[], locked = false): Buffer {
  const parts: Buffer[] = [];
  const dir: Buffer[] = [];
  let at = 0;
  for (const n of names) {
    const name = Buffer.from(n);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(name.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE(locked ? 1 : 0, 8);
    c.writeUInt16LE(name.length, 28);
    c.writeUInt32LE(at, 42);
    parts.push(head, name);
    dir.push(c, name);
    at += 30 + name.length;
  }
  const list = Buffer.concat(dir);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(names.length, 8);
  end.writeUInt16LE(names.length, 10);
  end.writeUInt32LE(list.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, list, end]);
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

describe('YuhMarket: selling', () => {
  it('needs the age check and the seller rules, then a complete item, then a person’s approval, before anyone sees it', async () => {
    const young = await signIn('young@example.com');
    expect((await post(young.sessionToken, '/v1/market/selling/rules')).statusCode).toBe(403);
    const ama = await member('ama@example.com', 'ama.mensah');
    const kofi = await member('kofi@example.com', 'kofi.boateng');
    const staff = await staffer('staff@example.com');
    expect((await post(ama.sessionToken, '/v1/market/listings', { category: 'ebooks' })).json().field).toBe('rules');
    await post(ama.sessionToken, '/v1/market/selling/rules');
    const made = (await post(ama.sessionToken, '/v1/market/listings', { category: 'ebooks', title: 'Lagos nights' })).json().listing;
    expect(made.missing).toEqual(['about', 'price', 'files', 'preview']);
    expect((await post(ama.sessionToken, `/v1/market/listings/${made.id}/send`)).json().field).toBe('about');
    const id = await ebook(ama);
    expect((await get(kofi.sessionToken, '/v1/market')).json().items).toEqual([]);
    await post(ama.sessionToken, `/v1/market/listings/${id}/send`);
    expect((await get(kofi.sessionToken, `/v1/market/items/${id}`)).statusCode).toBe(404);
    expect((await get(ama.sessionToken, '/internal/v1/market/listings')).statusCode).toBe(404);
    expect((await post(staff.sessionToken, `/internal/v1/market/listings/${id}`, {})).json().field).toBe('reason');
    await post(staff.sessionToken, `/internal/v1/market/listings/${id}`, { reason: 'The first page is blank.' });
    expect((await get(ama.sessionToken, '/v1/market/selling')).json().listings.find((l: { id: string }) => l.id === id)).toMatchObject({ state: 'declined', reason: 'The first page is blank.' });
    await post(ama.sessionToken, `/v1/market/listings/${id}/send`);
    await post(staff.sessionToken, `/internal/v1/market/listings/${id}`, { approve: true });
    const [item] = (await get(kofi.sessionToken, '/v1/market')).json().items;
    expect(item).toMatchObject({ id, title: 'Lagos nights', from: null, seller: { username: 'ama.mensah' } });
    expect(await kinds(ama)).toEqual(['market-answered', 'market-answered']);
    expect(JSON.stringify(item)).not.toMatch(/"count"|sold|rating|views/);
  });

  it('refuses programs, locked zips, contact details, wrong ways to sell and prices outside the limits', async () => {
    const ama = await seller('ama.mensah');
    const t = ama.sessionToken;
    const id = await ebook(ama);
    expect((await addFile(ama, id, Buffer.concat([Buffer.from('MZ'), Buffer.alloc(80)]), 'book.pdf')).json().message).toMatch(/Programs/);
    expect((await addFile(ama, id, zip(['read me.txt', 'setup.exe']), 'book.zip')).json().message).toMatch(/Programs/);
    expect((await addFile(ama, id, zip(['word/document.xml', 'word/vbaProject.bin']), 'book.docx')).json().message).toMatch(/Programs/);
    expect((await addFile(ama, id, zip(['a.pdf'], true), 'book.zip')).json().message).toMatch(/locked/);
    expect((await addFile(ama, id, Buffer.from('fLaC and then some more'), 'song.flac')).json().message).toMatch(/can’t be sold here/);
    const epub = (await addFile(ama, id, zip(['mimetype', 'META-INF/container.xml']), '../../Lagos: nights?.zip')).json().listing.files.at(-1);
    expect(epub).toMatchObject({ ext: 'epub', name: 'Lagos nights.epub' });
    expect((await put(t, `/v1/market/listings/${id}`, { about: 'WhatsApp me on +234 803 123 4567 for more' })).json().field).toBe('about');
    expect((await put(t, `/v1/market/listings/${id}`, { prices: { once: 50 } })).json().message).toMatch(/lowest price is \$0\.99/);
    expect((await put(t, `/v1/market/listings/${id}`, { prices: { once: 60000 } })).json().field).toBe('prices');
    expect((await put(t, `/v1/market/listings/${id}`, { prices: { commercial: 900 } })).json().message).toMatch(/isn’t sold that way/);
    expect((await put(t, `/v1/market/listings/${id}`, { prices: { free: true, once: 900 } })).json().field).toBe('prices');
    expect((await post(t, '/v1/market/listings', { category: 'courses', title: 'x' })).json().message).toMatch(/YuhLearn/);
    images.set(['nudity']);
    expect((await post(t, `/v1/market/listings/${id}/pictures`, { data: await png() })).statusCode).toBe(422);
    expect(files.keys().filter((k) => k.startsWith('market-pieces/'))).toEqual([]);
  });

  it('keeps what is on sale while an edit waits, changes only a price at once, and gives new versions free with what changed', async () => {
    const ama = await seller('ama.mensah');
    const kofi = await member('kofi@example.com', 'kofi.boateng');
    const [one, two] = [await staffer('one@example.com'), await staffer('two@example.com')];
    await checked(ama, one, two);
    const id = await listed(ama, one, { prices: { once: 499 } });
    await fulfilSale(ctx(), { userId: kofi.userId, listingId: id, way: 'once', amount: 499, currency: 'USD', paymentRef: 'pay-1' });
    await put(ama.sessionToken, `/v1/market/listings/${id}`, { prices: { once: 699 } });
    expect((await post(ama.sessionToken, `/v1/market/listings/${id}/send`)).json().listing.state).toBe('listed');
    expect((await get(kofi.sessionToken, `/v1/market/items/${id}`)).json().item.from).toBe(699);
    await put(ama.sessionToken, `/v1/market/listings/${id}`, { title: 'Lagos nights, second edition', whatsNew: 'A new last chapter.' });
    await addFile(ama, id, PDF, 'Last chapter.pdf');
    await post(ama.sessionToken, `/v1/market/listings/${id}/send`);
    expect((await get(kofi.sessionToken, `/v1/market/items/${id}`)).json().item).toMatchObject({ title: 'Lagos nights', files: { count: 1 } });
    clock = new Date(clock.getTime() + 60_000);
    await post(one.sessionToken, `/internal/v1/market/listings/${id}`, { approve: true });
    const lib = (await get(kofi.sessionToken, '/v1/market/library')).json().items[0];
    expect(lib).toMatchObject({ title: 'Lagos nights, second edition', whatsNew: { note: 'A new last chapter.' } });
    expect(lib.files).toHaveLength(2);
    expect(await kinds(kofi)).toContain('market-update');
  });

  it('sells for money only after the partner’s checks and two different staff members', async () => {
    const ama = await seller('ama.mensah');
    const [one, two] = [await staffer('one@example.com'), await staffer('two@example.com')];
    const id = await ebook(ama, { prices: { once: 499 } });
    expect((await post(ama.sessionToken, `/v1/market/listings/${id}/send`)).json().field).toBe('checks');
    await post(ama.sessionToken, '/v1/market/selling/checks');
    const approve = (s: T) => post(s.sessionToken, `/internal/v1/market/sellers/${ama.userId}/approve`);
    expect((await approve(one)).statusCode).toBe(409);
    await sellerCheckPassed(db, ama.userId, 'identity', clock);
    await sellerCheckPassed(db, ama.userId, 'payout', clock);
    expect((await approve(one)).json().approved).toBe(false);
    expect((await approve(one)).statusCode).toBe(403);
    expect((await approve(two)).json().approved).toBe(true);
    expect((await post(ama.sessionToken, `/v1/market/listings/${id}/send`)).json().listing.state).toBe('waiting');
    await post(one.sessionToken, `/internal/v1/market/listings/${id}`, { approve: true });
    await post(one.sessionToken, `/internal/v1/market/sellers/${ama.userId}/pause`, { reason: 'Two serious reports.' });
    expect((await get(two.sessionToken, '/v1/market')).json().items).toEqual([]);
    expect((await get(ama.sessionToken, '/v1/market/selling')).json().seller.paused).toBe('Two serious reports.');
  });

  it('asks who a culture item comes from, and an advisor’s check when it isn’t the seller’s own', async () => {
    const ama = await seller('ama.mensah');
    const staff = await staffer('staff@example.com');
    const id = await ebook(ama, { category: 'festival-guides' });
    expect((await post(ama.sessionToken, `/v1/market/listings/${id}/send`)).json().field).toBe('culture');
    await put(ama.sessionToken, `/v1/market/listings/${id}`, { culture: 'advisor' });
    await post(ama.sessionToken, `/v1/market/listings/${id}/send`);
    expect((await post(staff.sessionToken, `/internal/v1/market/listings/${id}`, { approve: true })).json().field).toBe('cultureChecked');
    expect((await post(staff.sessionToken, `/internal/v1/market/listings/${id}`, { approve: true, cultureChecked: true })).statusCode).toBe(200);
  });
});

describe('YuhMarket: looking and getting', () => {
  it('shows previews clean at normal size and marked on zoom and download until the item is theirs', async () => {
    const ama = await seller('ama.mensah');
    const kofi = await member('kofi@example.com', 'kofi.boateng');
    const [one, two] = [await staffer('one@example.com'), await staffer('two@example.com')];
    await checked(ama, one, two);
    const id = await listed(ama, one, { prices: { once: 499 } });
    const item = (await get(kofi.sessionToken, `/v1/market/items/${id}`)).json().item;
    const url = `/v1/market/items/${id}/pictures/${item.pictures[0].id}`;
    const seen = async (who: T, q: string) => decode(new Uint8Array((await get(who.sessionToken, url + q)).rawPayload), 'image/webp');
    const spread = (p: { data: Uint8Array }) => {
      let [lo, hi] = [255, 0];
      for (let i = 1; i < p.data.length; i += 4) [lo, hi] = [Math.min(lo, p.data[i]!), Math.max(hi, p.data[i]!)];
      return hi - lo;
    };
    const normal = await seen(kofi, '');
    expect(normal.width).toBe(640);
    expect(spread(normal)).toBeLessThan(12);
    expect(spread(await seen(kofi, '?use=zoom'))).toBeGreaterThan(20);
    // Asking for a wider "normal" one never gets the larger clean copy.
    expect((await seen(kofi, '?w=1280')).width).toBe(640);
    const saved = await get(kofi.sessionToken, `${url}?use=download`);
    expect(saved.headers['content-disposition']).toMatch(/attachment/);
    await fulfilSale(ctx(), { userId: kofi.userId, listingId: id, way: 'once', amount: 499, currency: 'USD', paymentRef: 'pay-1' });
    const zoomed = await seen(kofi, '?use=zoom');
    expect(zoomed.width).toBe(900);
    expect(spread(zoomed)).toBeLessThan(12);
  });

  it('gives the original only to people who have it; free items go to the library in one tap', async () => {
    const ama = await seller('ama.mensah');
    const kofi = await member('kofi@example.com', 'kofi.boateng');
    const esi = await member('esi@example.com', 'esi.owusu');
    const [one, two] = [await staffer('one@example.com'), await staffer('two@example.com')];
    await checked(ama, one, two);
    const free = await listed(ama, one);
    const paid = await listed(ama, one, { prices: { once: 499 } });
    expect((await post(kofi.sessionToken, `/v1/market/items/${paid}/get`)).statusCode).toBe(403);
    expect((await post(kofi.sessionToken, `/v1/market/items/${free}/get`)).statusCode).toBe(200);
    const [mine] = (await get(kofi.sessionToken, '/v1/market/library')).json().items;
    const url = `/v1/market/library/${free}/files/${mine.files[0].id}`;
    const got = await get(kofi.sessionToken, url);
    expect(got.rawPayload.equals(PDF)).toBe(true);
    expect(got.headers['content-disposition']).toMatch(/attachment/);
    expect(got.headers['x-content-type-options']).toBe('nosniff');
    expect((await get(esi.sessionToken, url)).statusCode).toBe(404);
    // Taken off YuhMarket: nobody new sees it, and whoever has it keeps it.
    expect((await del(ama.sessionToken, `/v1/market/listings/${free}`)).json().kept).toBe(true);
    expect((await get(esi.sessionToken, `/v1/market/items/${free}`)).statusCode).toBe(404);
    expect((await get(kofi.sessionToken, url)).statusCode).toBe(200);
    // Nobody has the other one, so its files go too.
    await del(ama.sessionToken, `/v1/market/listings/${paid}`);
    expect(files.keys().filter((k) => k.startsWith(`market/${paid}/`))).toEqual([]);
  });

  it('finds by the start of words, sends services and tickets to where they live, saves to the same lists, and hides across a block', async () => {
    const ama = await seller('ama.mensah');
    const kofi = await member('kofi@example.com', 'kofi.boateng');
    const staff = await staffer('staff@example.com');
    const id = await listed(ama, staff);
    const find = async (q: string) => (await get(kofi.sessionToken, `/v1/market?q=${encodeURIComponent(q)}`)).json();
    expect((await find('nig')).items).toHaveLength(1);
    expect((await find('@ama')).items).toHaveLength(1);
    expect((await find('ights')).items).toHaveLength(0);
    expect((await find('Tickets')).elsewhere).toBe('YuhEvents');
    expect((await get(kofi.sessionToken, '/v1/market?group=software')).json().items).toEqual([]);
    await post(kofi.sessionToken, `/v1/market/items/${id}/save`, {});
    expect((await get(kofi.sessionToken, '/v1/market/saved?list=later')).json().items).toHaveLength(1);
    expect((await get(kofi.sessionToken, `/v1/market/items/${id}`)).json().item.saved).toEqual(['later']);
    expect((await get(kofi.sessionToken, '/v1/me/lists')).json().lists.map((l: { id: string }) => l.id)).toContain('later');
    expect((await post(kofi.sessionToken, `/v1/market/items/${id}/report`, { reason: 'spam' })).statusCode).toBe(200);
    await post(staff.sessionToken, `/internal/v1/market/listings/${id}/take-down`, { reason: 'Copied from another writer.' });
    await post(ama.sessionToken, `/v1/market/listings/${id}/pause`, { on: false });
    expect((await get(kofi.sessionToken, '/v1/market')).json().items).toEqual([]);
    const other = await listed(ama, staff);
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [ama.userId, kofi.userId, clock.toISOString()]);
    expect((await get(kofi.sessionToken, '/v1/market')).json().items).toEqual([]);
    expect((await get(kofi.sessionToken, `/v1/market/items/${other}`)).statusCode).toBe(404);
  });

  it('plays a sound’s 30-second clip with the spoken tag for people who don’t have it, and clean once they do', async () => {
    const ama = await seller('ama.mensah');
    const kofi = await member('kofi@example.com', 'kofi.boateng');
    const [one, two] = [await staffer('one@example.com'), await staffer('two@example.com')];
    await checked(ama, one, two);
    const made = (await post(ama.sessionToken, '/v1/market/listings', { category: 'beats', title: 'Amapiano beat pack', about: 'Six log-drum beats at 112.', prices: { personal: 299, commercial: 999 } })).json().listing;
    const song = execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=220:duration=40', '-ac', '1', '-ar', '22050', '-f', 'wav', 'pipe:1'], { maxBuffer: 64e6 });
    expect((await addFile(ama, made.id, song, 'Beat one.wav')).json().listing.missing).toEqual([]);
    await post(ama.sessionToken, `/v1/market/listings/${made.id}/send`);
    await post(one.sessionToken, `/internal/v1/market/listings/${made.id}`, { approve: true });
    const item = (await get(kofi.sessionToken, `/v1/market/items/${made.id}`)).json().item;
    expect(item.clip.kind).toBe('audio');
    expect(Math.round(item.clip.seconds)).toBe(M.previews.byKind.audio.maxSeconds);
    expect(item.ways.map((w: { way: string }) => w.way)).toEqual(['personal', 'commercial']);
    const clip = async () => (await get(kofi.sessionToken, `/v1/market/items/${made.id}/clip`)).rawPayload;
    const marked = await clip();
    await fulfilSale(ctx(), { userId: kofi.userId, listingId: made.id, way: 'commercial', amount: 999, currency: 'USD', paymentRef: 'pay-9' });
    const clean = await clip();
    expect(marked.length).toBeGreaterThan(1000);
    expect(clean.equals(marked)).toBe(false);
    expect((await get(kofi.sessionToken, '/v1/market/orders')).json().orders[0].terms).toMatch(/paid for or sell/);
  }, 60_000);

  it('scans again what the scan service missed, and never shows it before', async () => {
    const ama = await seller('ama.mensah');
    const id = await ebook(ama);
    images.set('down');
    const waiting = (await post(ama.sessionToken, `/v1/market/listings/${id}/pictures`, { data: await png() })).json().listing.pictures.at(-1);
    expect(waiting.status).toBe('checking');
    expect((await sweepMarket(ctx())).scanned).toBe(1);
    expect((await get(ama.sessionToken, '/v1/market/selling')).json().listings[0].pictures.at(-1).status).toBe('shown');
  });
});

describe('YuhMarket: orders', () => {
  async function sale() {
    const ama = await seller('ama.mensah');
    const kofi = await member('kofi@example.com', 'kofi.boateng');
    const [one, two] = [await staffer('one@example.com'), await staffer('two@example.com')];
    await checked(ama, one, two);
    const id = await listed(ama, one, { prices: { once: 1000 } });
    const buy = () => fulfilSale(ctx(), { userId: kofi.userId, listingId: id, way: 'once', amount: 1000, currency: 'USD', paymentRef: 'pay-1' });
    return { ama, kofi, one, two, id, order: await buy(), buy };
  }
  let connected: ReturnType<typeof orderMoneyNow> = null;
  beforeEach(() => void (connected = orderMoneyNow()));
  afterEach(() => onOrderMoney(null));
  const day = 86_400_000;

  it('one payment makes one order; the seller keeps 90%; it counts as received when the review window ends', async () => {
    const { ama, kofi, id, order, buy } = await sale();
    expect(await salePrice(db, id, 'once', kofi.userId)).toMatchObject({ amount: 1000, currency: 'USD', sellerId: ama.userId });
    expect(await salePrice(db, id, 'monthly', kofi.userId)).toBeNull();
    expect((await buy()).id).toBe(order.id);
    expect(order.number).toMatch(/^YS-[2-9A-HJ-NP-TV-Z]{8}$/);
    const [bought] = (await get(kofi.sessionToken, '/v1/market/orders')).json().orders;
    expect(bought).toMatchObject({ role: 'buyer', step: 'delivered', money: 'held' });
    expect(bought).not.toHaveProperty('sellerGets');
    expect((await get(ama.sessionToken, '/v1/market/orders?as=seller')).json().orders[0].sellerGets).toBe(900);
    const paid: string[] = [];
    onOrderMoney({ release: async (_c, o) => paid.push(`release ${o.seller_gets}`) > 0, refund: async () => true });
    clock = new Date(clock.getTime() + 3 * day - 1000);
    expect(await sweepOrders(ctx())).toEqual({ received: 0, moved: 0 });
    clock = new Date(clock.getTime() + 2000);
    expect(await sweepOrders(ctx())).toEqual({ received: 1, moved: 1 });
    expect(await sweepOrders(ctx())).toEqual({ received: 0, moved: 0 });
    expect(paid).toEqual(['release 900']);
    expect((await get(kofi.sessionToken, `/v1/market/orders/${order.id}`)).json().order.steps.map((s: { step: string }) => s.step)).toEqual(expect.arrayContaining(['placed', 'paid', 'delivered', 'received', 'paid-out']));
    expect((await db.query<{ type: string }>("SELECT type FROM events WHERE stream = $1 ORDER BY seq", [`order:${order.id}`])).map((e) => e.type)).toEqual(['order.placed', 'order.delivered', 'order.received']);
  });

  it('is bought in the one checkout: the server’s price, the item given with the payment, and the seller’s part ready once received', async () => {
    const { ama, one, id } = await sale();
    const zuri = await member('zuri@example.com', 'zuri.k');
    await db.query("UPDATE users SET country = 'US', email_confirmed_at = $2, phone_confirmed_at = $2 WHERE id = $1", [zuri.userId, clock.toISOString()]);
    const saleId = `${id}:once`;
    expect((await get(zuri.sessionToken, `/v1/pay/price?kind=listing&id=${saleId}`)).json()).toMatchObject({ owned: false, title: 'Lagos nights', amountMinor: 1000, open: true, missing: [] });
    expect((await get(ama.sessionToken, `/v1/pay/price?kind=listing&id=${saleId}`)).statusCode).toBe(403);
    expect((await get(zuri.sessionToken, `/v1/pay/price?kind=listing&id=${id}:monthly`)).statusCode).toBe(403);
    // In YuhCart first; paying takes it out by itself.
    const cart = (await post(zuri.sessionToken, '/v1/me/cart/changes', { changes: [{ kind: 'listing', id: saleId, qty: 1, state: 'in', at: clock.toISOString() }] })).json();
    expect(cart).toMatchObject({ totalMinor: 1000, items: [{ title: 'Lagos nights', option: 'Bought once', seller: { username: 'ama.mensah' } }] });
    expect((await get(zuri.sessionToken, cart.items[0].picture)).statusCode).toBe(200);
    const started = (await post(zuri.sessionToken, '/v1/pay/orders', { kind: 'listing', id: saleId, key: 'buy-key-1', seenMinor: 1000 })).json();
    expect((await get(zuri.sessionToken, '/v1/market/library')).json().items).toEqual([]);
    pay.succeed((await db.query<{ partner_ref: string }>('SELECT partner_ref FROM pay_orders WHERE id = $1', [started.orderId]))[0]!.partner_ref);
    const full = { ...ctx(), environment: 'test', providers: { imageScan: images, payments: pay } } as unknown as AppContext;
    await sweepPayments(full);
    await sweepPayments(full);
    expect((await get(zuri.sessionToken, '/v1/market/library')).json().items).toHaveLength(1);
    expect((await get(zuri.sessionToken, '/v1/me/cart')).json().items).toEqual([]);
    const orders = await db.query<{ id: string; seller_gets: number; step: string }>('SELECT * FROM market_orders WHERE buyer_id = $1', [zuri.userId]);
    expect(orders).toMatchObject([{ seller_gets: 900, step: 'delivered' }]);
    // The connection the server itself makes when it starts (modules/pay-desk.ts).
    onOrderMoney(connected);
    clock = new Date(clock.getTime() + 4 * day);
    // The first sale of this test was never paid at the partner, so its own release can only fail; nobody else waits for it.
    await expect(sweepOrders(full)).rejects.toThrow('no such order');
    expect(await db.query('SELECT user_id, amount_minor FROM pay_seller_credits')).toEqual([{ user_id: ama.userId, amount_minor: 900 }]);
    expect((await get(zuri.sessionToken, `/v1/market/orders/${orders[0]!.id}`)).json().order.step).toBe('paid-out');
    // "Paid to you" is said only once the partner has sent it.
    const sold = async () => (await get(ama.sessionToken, `/v1/market/orders/${orders[0]!.id}`)).json().order;
    expect(await sold()).toMatchObject({ step: 'paid-out', sent: false });
    await db.query("UPDATE pay_seller_credits SET status = 'paid'");
    expect((await sold()).sent).toBe(true);
    await db.query("UPDATE pay_seller_credits SET status = 'ready'");
    // A problem decided for the buyer: the partner gives all of it back.
    const abena = await member('abena@example.com', 'abena.o');
    await db.query("UPDATE users SET country = 'US', email_confirmed_at = $2, phone_confirmed_at = $2 WHERE id = $1", [abena.userId, clock.toISOString()]);
    const third = (await post(abena.sessionToken, '/v1/pay/orders', { kind: 'listing', id: saleId, key: 'buy-key-3', seenMinor: 1000 })).json();
    const thirdRef = (await db.query<{ partner_ref: string }>('SELECT partner_ref FROM pay_orders WHERE id = $1', [third.orderId]))[0]!.partner_ref;
    pay.succeed(thirdRef);
    await sweepPayments(full);
    await db.query("UPDATE pay_orders SET charge_minor = 1530000, charge_currency = 'NGN' WHERE id = $1", [third.orderId]);
    const [hers] = (await get(abena.sessionToken, '/v1/market/orders')).json().orders;
    expect(hers.charged).toEqual({ minor: 1530000, currency: 'NGN' });
    expect((await get(ama.sessionToken, '/v1/market/orders?as=seller')).json().orders[0]).not.toHaveProperty('charged');
    await db.query("UPDATE pay_orders SET charge_minor = NULL, charge_currency = NULL WHERE id = $1", [third.orderId]);
    await db.query("UPDATE market_orders SET money = 'refund' WHERE id = $1", [hers.id]);
    await expect(sweepOrders(full)).rejects.toThrow('no such order');
    expect(pay.refunded(thirdRef)).toBe(1000);
    expect((await get(abena.sessionToken, `/v1/market/orders/${hers.id}`)).json().order).toMatchObject({ step: 'refunded', money: 'refunded' });
    expect((await get(abena.sessionToken, '/v1/market/library')).json().items).toEqual([]);
    // Taken off sale while someone is paying: nothing is given and the money goes back by itself.
    const late = await member('late@example.com', 'late.buyer');
    await db.query("UPDATE users SET country = 'US', email_confirmed_at = $2, phone_confirmed_at = $2 WHERE id = $1", [late.userId, clock.toISOString()]);
    const second = (await post(late.sessionToken, '/v1/pay/orders', { kind: 'listing', id: saleId, key: 'buy-key-2', seenMinor: 1000 })).json();
    await post(one.sessionToken, `/internal/v1/market/listings/${id}/take-down`, { reason: 'Reported as someone else’s book.' });
    pay.succeed((await db.query<{ partner_ref: string }>('SELECT partner_ref FROM pay_orders WHERE id = $1', [second.orderId]))[0]!.partner_ref);
    await sweepPayments(full);
    expect((await get(late.sessionToken, `/v1/pay/orders/${second.orderId}`)).json()).toMatchObject({ status: 'refunded' });
    expect((await get(late.sessionToken, '/v1/market/library')).json().items).toEqual([]);
  });

  it('a monthly pack renews, so it is bought on its own and runs one month', async () => {
    const { id } = await sale();
    await db.query(`UPDATE market_listings SET live = jsonb_set(live, '{prices}', '{"monthly": 300}') WHERE id = $1`, [id]);
    const zuri = await member('zuri@example.com', 'zuri.k');
    const cart = (await post(zuri.sessionToken, '/v1/me/cart/changes', { changes: [{ kind: 'listing', id: `${id}:monthly`, qty: 1, state: 'in', at: clock.toISOString() }] })).json();
    expect(cart.items[0].problem.why).toBe('renews');
  });

  it('a renewed pack runs on from its paid day, renews even when its new seller is full, and giving one renewal back leaves the time before it', async () => {
    const { id } = await sale();
    await db.query(`UPDATE market_listings SET live = jsonb_set(live, '{prices}', '{"monthly": 300}') WHERE id = $1`, [id]);
    const zuri = await member('zuri@example.com', 'zuri.k');
    await db.query("UPDATE users SET country = 'US', email_confirmed_at = $2, phone_confirmed_at = $2 WHERE id = $1", [zuri.userId, clock.toISOString()]);
    const full = { ...ctx(), environment: 'test', providers: { imageScan: images, payments: pay } } as unknown as AppContext;
    const buy = async (key: string) => {
      const o = (await post(zuri.sessionToken, '/v1/pay/orders', { kind: 'listing', id: `${id}:monthly`, key, seenMinor: 300 })).json();
      const ref = (await db.query<{ partner_ref: string }>('SELECT partner_ref FROM pay_orders WHERE id = $1', [o.orderId]))[0]!.partner_ref;
      pay.succeed(ref);
      await sweepPayments(full);
      return ref;
    };
    const until = async () => (await get(zuri.sessionToken, '/v1/market/library')).json().items[0]?.until;
    const start = new Date(clock);
    const month = (n: number): string => periodEnd(n > 1 ? new Date(month(n - 1)) : start, 'monthly').toISOString();
    await buy('month-key-1');
    expect(await until()).toBe(month(1));
    // Ten open orders fill a new seller's hands for others, never for someone going on with their pack.
    for (let n = 0; n < 10; n++) await db.query("INSERT INTO market_orders (id, number, kind, subject_id, buyer_id, seller_id, title, way, amount, currency, seller_gets, payment_ref, step, money, created_at, updated_at) SELECT 'ord_x' || $1, 'YS-X' || $1, kind, subject_id, buyer_id, seller_id, title, way, amount, currency, seller_gets, 'x' || $1, step, money, created_at, updated_at FROM market_orders WHERE payment_ref = 'pay-1'", [String(n)]);
    const late = await member('late@example.com', 'late.buyer');
    expect(await salePrice(db, id, 'monthly', late.userId)).toBeNull();
    clock = new Date(clock.getTime() + 27 * day);
    const again = await buy('month-key-2');
    expect(await until()).toBe(month(2));
    onOrderMoney(connected);
    await db.query("UPDATE market_orders SET money = 'refund' WHERE buyer_id = $1 AND payment_ref = (SELECT id FROM pay_orders WHERE partner_ref = $2)", [zuri.userId, again]);
    await sweepOrders(full).catch(() => undefined);
    expect(pay.refunded(again)).toBe(300);
    expect(await until()).toBe(month(1));
    const renews = async () => (await db.query<{ ends_at: string | Date }>('SELECT ends_at FROM pay_renewals WHERE user_id = $1', [zuri.userId])).map((r) => new Date(r.ends_at).toISOString());
    expect(await renews()).toEqual([month(1)]);
    // Tickets never fill a seller's hands: one event sells many at once.
    await db.query("UPDATE market_orders SET kind = 'ticket' WHERE id LIKE 'ord_x%'");
    expect(await salePrice(db, id, 'monthly', late.userId)).not.toBeNull();
  });

  it('keeps saved items inside the person’s lists, and never shows them across a block', async () => {
    const { ama, kofi, id } = await sale();
    await post(kofi.sessionToken, `/v1/market/items/${id}/save`, { list: 'favourites' });
    const fav = () => get(kofi.sessionToken, `/v1/people/${kofi.userId}/lists/favourites`).then((r) => r.json().things);
    expect((await get(kofi.sessionToken, '/v1/me/lists')).json().lists.map((l: { id: string; things: number }) => [l.id, l.things])).toEqual([['later', 0], ['favourites', 1]]);
    expect(await fav()).toMatchObject([{ id, title: 'Lagos nights', seller: { username: 'ama.mensah' } }]);
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [ama.userId, kofi.userId, clock.toISOString()]);
    expect(await fav()).toEqual([]);
  });

  it('a problem holds the money; the seller answers, a reviewer decides, and an appeal goes to someone else', async () => {
    const { ama, kofi, one, two, order } = await sale();
    const url = `/v1/market/orders/${order.id}`;
    expect((await post(kofi.sessionToken, `${url}/problem`, { kind: 'not-as-described' })).json().field).toBe('note');
    await post(kofi.sessionToken, `${url}/problem`, { kind: 'not-as-described', note: 'Half the pages are missing.' });
    expect((await get(one.sessionToken, '/internal/v1/market/problems')).json().items).toEqual([]);
    clock = new Date(clock.getTime() + 4 * day);
    expect(await sweepOrders(ctx())).toEqual({ received: 0, moved: 0 });
    await post(ama.sessionToken, `${url}/answer`, { note: 'The file has all 80 pages.' });
    expect((await get(one.sessionToken, '/internal/v1/market/problems')).json().items).toHaveLength(1);
    await post(one.sessionToken, `/internal/v1/market/problems/${order.id}`, { side: 'seller', note: 'All 80 pages are in the file.' });
    expect((await get(kofi.sessionToken, url)).json().order).toMatchObject({ money: 'release', problem: { decision: 'seller', canAppeal: true } });
    await post(kofi.sessionToken, `${url}/appeal`, { note: 'Pages 40 to 80 are blank.' });
    expect((await post(one.sessionToken, `/internal/v1/market/problems/${order.id}`, { side: 'buyer', note: 'They are blank.' })).statusCode).toBe(409);
    await post(two.sessionToken, `/internal/v1/market/problems/${order.id}`, { side: 'buyer', note: 'They are blank, sorry.' });
    onOrderMoney({ release: async () => true, refund: async () => true });
    await sweepOrders(ctx());
    expect((await get(kofi.sessionToken, url)).json().order).toMatchObject({ step: 'refunded', money: 'refunded' });
    expect((await get(kofi.sessionToken, '/v1/market/library')).json().items).toEqual([]);
    expect((await get(one.sessionToken, url)).statusCode).toBe(404);
  });

  it('a new seller takes up to 10 open orders until 5 have been received', async () => {
    const { kofi, ama, id } = await sale();
    for (let n = 1; n < 10; n++) await fulfilSale(ctx(), { userId: kofi.userId, listingId: id, way: 'once', amount: 1000, currency: 'USD', paymentRef: `pay-more-${n}` });
    expect(await salePrice(db, id, 'once', kofi.userId)).toBeNull();
    expect((await get(kofi.sessionToken, `/v1/market/items/${id}`)).json().item.sellerFull).toBe(true);
    await db.query("UPDATE market_orders SET step = 'received' WHERE id IN (SELECT id FROM market_orders WHERE seller_id = $1 ORDER BY id LIMIT 5)", [ama.userId]);
    expect(await salePrice(db, id, 'once', kofi.userId)).not.toBeNull();
  });

  it('safety staff see reported items, find any by code or @username, take one down and pause its seller', async () => {
    const { ama, kofi, one, id } = await sale();
    expect((await get(one.sessionToken, '/internal/v1/market/items')).json().items).toEqual([]);
    await post(kofi.sessionToken, `/v1/market/items/${id}/report`, { reason: 'scam' });
    const [seen] = (await get(one.sessionToken, '/internal/v1/market/items')).json().items;
    expect(seen).toMatchObject({ id, sellerId: ama.userId, onSale: true, reasons: ['scam'] });
    for (const q of [seen.code, `@${seen.by.toUpperCase()}`]) expect((await get(one.sessionToken, `/internal/v1/market/items?q=${encodeURIComponent(q)}`)).json().items.map((x: { id: string }) => x.id), q).toContain(id);
    expect((await get(kofi.sessionToken, '/internal/v1/market/items')).statusCode).toBe(404);
    await post(one.sessionToken, `/internal/v1/market/listings/${id}/take-down`, { reason: 'It is a copy.' });
    await post(one.sessionToken, `/internal/v1/market/sellers/${ama.userId}/pause`, { reason: 'Copies.' });
    expect((await get(one.sessionToken, '/internal/v1/market/items')).json().items[0]).toMatchObject({ onSale: false, takenDown: true, sellerPaused: true });
    expect((await get(kofi.sessionToken, '/v1/market/library')).json().items).toHaveLength(1);
  });

  it('shows and charges the price where the buyer lives; the seller sees their own price and keeps 90% of what was paid', async () => {
    const { ama, kofi, one, two } = await sale();
    const low = places.find((p) => p.priceBand === 'D')!.code;
    const id = await listed(ama, one, { prices: { once: 1000 } });
    await db.query('UPDATE users SET country = $2 WHERE id = ANY($1)', [[kofi.userId, ama.userId], low]);
    const seen = (await get(two.sessionToken, `/v1/market/items/${id}`)).json().item;
    expect([seen.from, seen.ways[0].amount]).toEqual([1000, 1000]);
    const his = (await get(kofi.sessionToken, `/v1/market/items/${id}`)).json().item;
    const here = priceIn(1000, 'D');
    expect(here).toBeLessThan(300);
    expect(his).toMatchObject({ from: here, priceCountry: low, ways: [{ way: 'once', amount: here }] });
    expect((await get(kofi.sessionToken, '/v1/market')).json().items.find((x: { id: string }) => x.id === id).from).toBe(here);
    expect(await salePrice(db, id, 'once', kofi.userId)).toMatchObject({ amount: here });
    expect((await get(ama.sessionToken, `/v1/market/items/${id}`)).json().item).toMatchObject({ from: 1000, priceCountry: null });
    await fulfilSale(ctx(), { userId: kofi.userId, listingId: id, way: 'once', amount: here, currency: 'USD', paymentRef: 'pay-band' });
    expect((await get(ama.sessionToken, '/v1/market/orders?as=seller')).json().orders.find((o: { listingId: string }) => o.listingId === id).sellerGets).toBe(Math.floor(here * 0.9));
  });
});

describe('YuhMarket on yuhshi.com', () => {
  const open = async (url: string) => {
    const r = await app.inject({ url: `/v1/public/${url}` });
    return { status: r.statusCode, type: r.headers['content-type'], body: String(r.headers['content-type']).includes('json') ? r.json() : null };
  };
  const row = async (id: string) => (await db.query<{ code: string }>('SELECT code FROM market_listings WHERE id = $1', [id]))[0]!.code;

  it('an approved item has a page with no price, count or file; the list and search engines only when its seller says so', async () => {
    const ama = await seller('ama.mensah');
    const kofi = await member('kofi@example.com', 'kofi.boateng');
    const [one, two] = [await staffer('one@example.com'), await staffer('two@example.com')];
    await checked(ama, one, two);
    const id = await listed(ama, one, { prices: { once: 1000 } });
    const code = await row(id);
    const r = await open(`items/market/${code.toUpperCase()}`);
    expect(r.body).toMatchObject({ private: false, index: false, title: 'Lagos nights', canonical: `/market/lagos-nights-${code}`, thing: { id, free: false, by: { username: 'ama.mensah' }, files: { count: 1 } } });
    expect(JSON.stringify(r.body)).not.toMatch(/\b1000\b|amount|prices|userId|usr_|storage|"name"/);
    expect((await open('shop/market')).body.items).toEqual([]);
    // Only its seller chooses, and nothing goes back to be checked.
    expect((await put(kofi.sessionToken, `/v1/shop/market/${id}/on-site`, { on: true })).statusCode).toBe(404);
    expect((await app.inject({ method: 'PUT', url: `/v1/shop/market/${id}/on-site`, payload: { on: true } })).statusCode).toBe(401);
    expect((await put(ama.sessionToken, `/v1/shop/market/${id}/on-site`, { on: 'yes' })).statusCode).toBe(422);
    expect((await put(ama.sessionToken, `/v1/shop/market/${id}/on-site`, { on: true })).json()).toEqual({ ok: true, on: true, link: `https://yuhshi.com/market/lagos-nights-${code}` });
    expect((await db.query<{ state: string }>('SELECT state FROM market_listings WHERE id = $1', [id]))[0]!.state).toBe('listed');
    const [card] = (await open('shop/market')).body.items;
    expect(card).toMatchObject({ code, title: 'Lagos nights', path: `/market/lagos-nights-${code}` });
    expect((await open(`shop/market?group=${card.group}&category=${card.category}`)).body.items).toHaveLength(1);
    expect((await open(`shop/market?group=${card.group === 'video' ? 'design' : 'video'}`)).body.items).toEqual([]);
    expect((await open(`items/market/${code}`)).body.index).toBe(true);
    if (card.picture) {
      expect(await open(`shop/market/${code}/pictures/${card.picture}`)).toMatchObject({ status: 200, type: 'image/webp' });
      expect((await open(`shop/market/${code}/pictures/prv_other`)).status).toBe(404);
    }
    // Paused: nothing is said about it. Taken down: gone.
    await db.query('UPDATE market_listings SET paused_at = now() WHERE id = $1', [id]);
    expect((await open(`items/market/${code}`)).body).toEqual({ ok: true, kind: 'market', code, private: true, canonical: `/market/${code}` });
    expect((await open('shop/market')).body.items).toEqual([]);
    if (card.picture) expect((await open(`shop/market/${code}/pictures/${card.picture}`)).status).toBe(404);
    await db.query('UPDATE market_listings SET paused_at = NULL, taken_down_at = now() WHERE id = $1', [id]);
    expect((await open(`items/market/${code}`)).status).toBe(410);
    expect((await open('items/market/zzzz2222')).status).toBe(404);
    expect((await open('shop/wallet')).status).toBe(404);
  });

  it('a draft nobody has approved has no page, only its seller’s choice waiting', async () => {
    const ama = await seller('ama.mensah');
    const made = (await post(ama.sessionToken, '/v1/market/listings', { category: 'ebooks', title: 'Not ready' })).json().listing;
    expect((await open(`items/market/${made.code}`)).status).toBe(404);
    expect((await get(ama.sessionToken, `/v1/shop/market/${made.id}/on-site`)).json()).toEqual({ ok: true, on: false, link: null });
  });

  it('YuhHome’s row: newest first, one from each seller, never your own or what you have, by topic and country, never across a block or where it is off', async () => {
    const staff = await staffer('staff@example.com');
    const [ada, ben, me] = [await seller('ada.home'), await seller('ben.home'), await member('me@example.com', 'me.home')];
    await db.query("UPDATE users SET country = 'NG' WHERE id = ANY($1)", [[ada.userId, me.userId]]);
    await db.query("UPDATE users SET country = 'BR' WHERE id = $1", [ben.userId]);
    const at = (n: number) => (clock = new Date(clock.getTime() + n * 60_000));
    const old = await listed(ada, staff, { category: 'recipe-books', title: 'Jollof, 12 ways' });
    at(1);
    const bens = await listed(ben, staff, { title: 'Night in Olinda' });
    at(1);
    const adas = await listed(ada, staff);
    const ids = async (t: T, chip = 'for-you') => (await get(t.sessionToken, `/v1/market/home?chip=${chip}`)).json().items.map((x: { id: string }) => x.id);
    expect(await ids(me)).toEqual([adas, bens]);
    expect(await ids(ada)).toEqual([bens]);
    expect(await ids(me, 'food')).toEqual([old]);
    expect(await ids(me, 'faith')).toEqual([]);
    expect(await ids(me, 'nothing-like-it')).toEqual([]);
    expect(await ids(me, 'country')).toEqual([adas]);
    // Got it: the seller's next one takes its place.
    expect((await post(me.sessionToken, `/v1/market/items/${adas}/get`)).statusCode).toBe(200);
    expect(await ids(me)).toEqual([bens, old]);
    await db.query('INSERT INTO feature_switches (feature, place, is_on, changed_at) VALUES ($1, $2, false, $3)', ['yuhmarket', 'NG', clock.toISOString()]);
    expect(await ids(me)).toEqual([]);
    expect((await app.inject({ method: 'GET', url: '/v1/market/home' })).statusCode).toBe(401);
  });
});
