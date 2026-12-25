/** NOTICE on the server (registers/notice.v1.json): calls that ring on closed devices, sign-ins, sounds, limits and the locked screen. */
import { createDecipheriv, createECDH, createHmac } from 'node:crypto';
import { newKeepUp } from '@yuhshi/registers/keepup';
import { notify } from '../src/modules/notifications';
import { notice } from '@yuhshi/registers/notice';
import { sendAlerts } from '../src/modules/push';
import { sendRings, sweepRings, tellSignIns } from '../src/modules/ring';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { MemoryFileStore, MemoryVault, TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { buildServer, type AppContext } from '../src/server';

const START = '2026-12-01T10:00:00.000Z';
let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let files: MemoryFileStore;
let clock = new Date(START);
let ctx: AppContext;
let calls: { url: string; headers: Record<string, string>; body: Buffer }[] = [];
let answer = 201;

beforeEach(async () => {
  clock = new Date(START);
  calls = [];
  answer = 201;
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  files = new MemoryFileStore();
  const options = { db, providers: { email: mail, ageCheck: new TestAgeCheckProvider(), payments: new TestPaymentsProvider(), textMessages: new TestTextMessageProvider(), imageScan: new TestImageScanner() }, siteOrigin: 'https://yuhshi.com', now: () => clock, httpFetch: async (url: string, init?: RequestInit) => { calls.push({ url, headers: init?.headers as Record<string, string>, body: Buffer.from(init?.body as Uint8Array) }); return new Response(null, { status: answer }); }, files };
  app = await buildServer(options);
  ctx = { ...options, vault: new MemoryVault() } as unknown as AppContext;
});
afterEach(async () => {
  await app.close();
  await db.close();
});

const auth = (t: string) => ({ authorization: `Bearer ${t}` });
const call = (method: 'GET' | 'POST', url: string, token?: string, payload?: object) => app.inject({ method, url, headers: token ? auth(token) : {}, ...(payload ? { payload } : {}) });
interface Who { id: string; token: string; email: string }
async function signIn(email: string): Promise<Who> {
  await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email } });
  const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
  const r = (await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } })).json() as { userId: string; sessionToken: string };
  return { id: r.userId, token: r.sessionToken, email };
}

async function person(username: string, name: string): Promise<Who> {
  const w = await signIn(`${username}@example.com`);
  await db.query('UPDATE users SET display_name = $2, age_checked_at = $3 WHERE id = $1', [w.id, name, clock.toISOString()]);
  await db.query("INSERT INTO usernames (name, owner_id, status, claimed_at) VALUES ($1, $2, 'current', now())", [username, w.id]);
  return w;
}
/** A browser: its own keys, and what it reads when an alert arrives. */
function browser(name: string) {
  const e = createECDH('prime256v1');
  e.generateKeys();
  const auth = Buffer.alloc(16, name);
  const address = `https://updates.push.services.mozilla.com/wpush/v2/${name}`;
  const h = (k: Buffer, d: Buffer) => createHmac('sha256', k).update(d).digest();
  return {
    address,
    body: { kind: 'web', address, p256dh: e.getPublicKey('base64url'), auth: auth.toString('base64url'), lang: 'en' },
    read(b: Buffer) {
      const salt = b.subarray(0, 16);
      const from = b.subarray(21, 86);
      const prk = h(salt, h(h(auth, e.computeSecret(from)), Buffer.concat([Buffer.from('WebPush: info\0'), e.getPublicKey(), from, Buffer.from([1])])));
      const d = createDecipheriv('aes-128-gcm', h(prk, Buffer.from('Content-Encoding: aes128gcm\0\x01')).subarray(0, 16), h(prk, Buffer.from('Content-Encoding: nonce\0\x01')).subarray(0, 12));
      d.setAuthTag(b.subarray(-16));
      const words = Buffer.concat([d.update(b.subarray(86, -16)), d.final()]);
      expect(words.at(-1)).toBe(2);
      return JSON.parse(words.subarray(0, -1).toString()) as { id: string; title: string; tag: string; url: string; dir: string; silent?: boolean; group?: string; ring?: string; actions?: { id: string; title: string }[] };
    },
  };
}
const on = async (w: Who, b: ReturnType<typeof browser>, more = {}) => call('POST', '/v1/me/push/devices', w.token, { ...b.body, ...more });
const later = (minutes: number) => (clock = new Date(clock.getTime() + minutes * 60_000));
const tell = (to: Who, from: Who | null, kind = 'chat', link = {}) => notify(db, { userId: to.id, kind: kind as never, subject: `${kind}-1`, actorId: from?.id ?? null, link, now: clock });
const keepUp = async (a: Who, b: Who, setting?: object) => {
  await db.query('INSERT INTO keep_up (user_id, creator_id, at) VALUES ($1, $2, $3)', [a.id, b.id, clock.toISOString()]);
  if (setting) await db.query("INSERT INTO keep_up_settings (user_id, target_kind, target_id, setting, updated_at) VALUES ($1, 'person', $2, $3, $4)", [a.id, b.id, JSON.stringify({ ...newKeepUp('person'), ...setting }), clock.toISOString()]);
};


const both = async (a: Who, b: Who, setting?: object) => { await keepUp(a, b, setting); await keepUp(b, a); };
const ring = async (from: Who, to: Who) => (await call('POST', '/v1/go/calls', from.token, { to: to.id })).json() as { call: { id: string } };
const reads = (b: ReturnType<typeof browser>) => calls.filter((c) => c.url === b.address).map((c) => ({ ...b.read(c.body), headers: c.headers }));

describe('calls', () => {
  it('ring on every device with Answer and Decline, once, and stop everywhere when answered', async () => {
    const [ama, kofi] = [await person('ama', 'Ama'), await person('kofi', 'Kofi')];
    await both(ama, kofi);
    const phone = browser('one');
    await on(ama, phone);
    const { call: c } = await ring(kofi, ama);
    expect(await sendRings(ctx)).toEqual({ rang: 1, stopped: 0 });
    expect(await sendRings(ctx)).toEqual({ rang: 0, stopped: 0 });
    const [first] = reads(phone);
    expect(first).toMatchObject({ id: `ring:${c.id}`, tag: `missed-call:${c.id}`, ring: 'on', group: 'calls', actions: [{ id: 'answer', title: 'Answer' }, { id: 'decline', title: 'Decline' }] });
    expect(first!.title).toContain('Kofi');
    // Never delivered once it is no use.
    expect(first!.headers).toMatchObject({ ttl: String(notice.ring.keepSeconds), urgency: 'high' });
    expect((await call('POST', `/v1/now/calls/${c.id}/answer`, ama.token)).statusCode).toBe(200);
    expect(await sendRings(ctx)).toEqual({ rang: 0, stopped: 1 });
    expect(reads(phone)[1]).toMatchObject({ tag: `missed-call:${c.id}`, ring: 'off', silent: true, title: 'Answered on another device' });
    expect(await sendRings(ctx)).toEqual({ rang: 0, stopped: 0 });
  });
  it('leave one missed call in the ringing one’s place', async () => {
    const [ama, kofi] = [await person('ama', 'Ama'), await person('kofi', 'Kofi')];
    await both(ama, kofi);
    const phone = browser('one');
    await on(ama, phone);
    const { call: c } = await ring(kofi, ama);
    await sendRings(ctx);
    later(1);
    await call('GET', '/v1/now/call', kofi.token);
    await sendRings(ctx);
    await sendAlerts(ctx);
    const all = reads(phone);
    expect(all.map((a) => a.ring ?? 'missed')).toEqual(['on', 'off', 'missed']);
    expect(new Set(all.map((a) => a.tag))).toEqual(new Set([`missed-call:${c.id}`]));
  });
  it('ring everyone in a G-YuhGo, never whoever started it', async () => {
    const [ama, kofi, esi] = [await person('ama', 'Ama'), await person('kofi', 'Kofi'), await person('esi', 'Esi')];
    await both(kofi, ama);
    await both(kofi, esi);
    const [a, k, e] = [browser('one'), browser('two'), browser('six')];
    await on(ama, a);
    await on(kofi, k);
    await on(esi, e);
    const r = await call('POST', '/v1/go/rooms', kofi.token, { people: [ama.id, esi.id] });
    expect(r.statusCode).toBe(200);
    expect((await sendRings(ctx)).rang).toBe(2);
    expect(reads(k)).toEqual([]);
    const id = (r.json() as { room: { id: string } }).room.id;
    await call('POST', `/v1/go/rooms/${id}/decline`, ama.token);
    await sendRings(ctx);
    expect(reads(a).map((x) => x.ring)).toEqual(['on', 'off']);
    expect(reads(e).map((x) => x.ring)).toEqual(['on']);
  });
  it('in quiet hours ring only for who may', async () => {
    const [ama, kofi] = [await person('ama', 'Ama'), await person('kofi', 'Kofi')];
    await both(ama, kofi);
    await on(ama, browser('one'));
    const prefs = (x: object) => call('POST', '/v1/me/push/prefs', ama.token, { quiet: { from: 9, to: 12 }, ...x });
    const tries = async () => {
      const { call: c } = await ring(kofi, ama);
      const { rang } = await sendRings(ctx);
      await call('POST', `/v1/now/calls/${c.id}/decline`, ama.token);
      await sendRings(ctx);
      return rang;
    };
    await prefs({});
    expect(await tries()).toBe(0);
    await prefs({ callsQuiet: 'everyone' });
    expect(await tries()).toBe(1);
    await prefs({ callsQuiet: 'nobody' });
    expect(await tries()).toBe(0);
    await db.query("INSERT INTO keep_up_settings (user_id, target_kind, target_id, setting, updated_at) VALUES ($1, 'person', $2, $3, $4)", [ama.id, kofi.id, JSON.stringify({ ...newKeepUp('person'), liveThroughQuiet: true }), clock.toISOString()]);
    expect(await tries()).toBe(0);
    await prefs({ callsQuiet: 'chosen' });
    expect(await tries()).toBe(1);
  });
  it('name nobody when names are off, and are forgotten after a day', async () => {
    const [ama, kofi] = [await person('ama', 'Ama'), await person('kofi', 'Kofi')];
    await both(ama, kofi);
    const b = browser('one');
    await on(ama, b);
    await call('POST', '/v1/me/push/prefs', ama.token, { names: false });
    await ring(kofi, ama);
    await sendRings(ctx);
    expect(reads(b)[0]!.title).toBe('Someone is calling you on YuhShi');
    later(25 * 60);
    await sendRings(ctx);
    expect(await sweepRings(ctx)).toEqual({ removed: 1 });
  });
});

describe('what alerts, and how', () => {
  it('starts with the device’s own sound, and follows this device’s choice', async () => {
    const [ama, kofi] = [await person('ama', 'Ama'), await person('kofi', 'Kofi')];
    const b = browser('one');
    await on(ama, b);
    expect((await call('POST', '/v1/me/push/tones', ama.token, { tones: { messages: 'silent', calls: 'own', live: '../evil' } })).json()).toEqual({ ok: true, tones: { messages: 'silent', calls: 'own' } });
    // YuhShi opened again tells the address again: the choice stays.
    await on(ama, b);
    await tell(ama, kofi);
    await sendAlerts(ctx);
    expect(reads(b)[0]).toMatchObject({ silent: true, group: 'messages' });
    await call('POST', '/v1/me/push/tones', ama.token, { tones: {} });
    await tell(ama, kofi, 'reply');
    await sendAlerts(ctx);
    expect(reads(b)[1]!.silent).toBeUndefined();
  });
  it('says only that something is new about money, safety and YuhSupport', async () => {
    const ama = await person('ama', 'Ama');
    const b = browser('one');
    await on(ama, b);
    for (const kind of ['payout-sent', 'support', 'market-harmful']) await tell(ama, null, kind);
    await sendAlerts(ctx);
    expect(reads(b).map((x) => x.title)).toEqual(Array(3).fill('Something new in YuhShi'));
  });
  it('keeps to Important only and Only calls and safety, and leaves the list whole', async () => {
    const [ama, kofi] = [await person('ama', 'Ama'), await person('kofi', 'Kofi')];
    const b = browser('one');
    await on(ama, b);
    await call('POST', '/v1/me/push/prefs', ama.token, { mode: 'important' });
    for (const kind of ['chat', 'stamp']) await tell(ama, kofi, kind);
    await sendAlerts(ctx);
    expect(reads(b).map((x) => x.group)).toEqual(['messages']);
    await call('POST', '/v1/me/push/prefs', ama.token, { mode: 'calls' });
    for (const kind of ['reply', 'missed-call']) await tell(ama, kofi, kind);
    await sendAlerts(ctx);
    expect(reads(b).map((x) => x.group)).toEqual(['messages', 'calls']);
    expect(((await call('GET', '/v1/notifications', ama.token)).json() as { items: unknown[] }).items).toHaveLength(4);
  });
  it('stops at the daily limit on the person’s own clock; safety still comes', async () => {
    const [ama, kofi] = [await person('ama', 'Ama'), await person('kofi', 'Kofi')];
    const b = browser('one');
    await on(ama, b);
    for (let i = 0; i < notice.dailyMost + 5; i++) await notify(db, { userId: ama.id, kind: 'reply', subject: `c${i}`, actorId: kofi.id, now: clock });
    await sendAlerts(ctx);
    expect(calls).toHaveLength(notice.dailyMost);
    await tell(ama, null, 'market-harmful');
    await sendAlerts(ctx);
    expect(calls).toHaveLength(notice.dailyMost + 1);
    later(24 * 60);
    await notify(db, { userId: ama.id, kind: 'reply', subject: 'next', actorId: kofi.id, now: clock });
    await sendAlerts(ctx);
    expect(calls).toHaveLength(notice.dailyMost + 2);
  });
  it('tells a new sign-in to the other devices, once, also in quiet hours, never on the first way in', async () => {
    const ama = await person('ama', 'Ama');
    await db.query('UPDATE users SET signup_completed_at = $2 WHERE id = $1', [ama.id, clock.toISOString()]);
    const b = browser('one');
    await on(ama, b);
    await call('POST', '/v1/me/push/prefs', ama.token, { quiet: { from: 9, to: 12 } });
    expect(await tellSignIns(ctx)).toEqual({ told: 0 });
    later(2);
    await db.query("INSERT INTO sessions (token_hash, id, user_id, method, device_name, created_at, expires_at, shared) VALUES ('x', 'ses_new', $1, 'email-link', 'Firefox on Linux', $2, $3, false)", [ama.id, clock.toISOString(), new Date(clock.getTime() + 1e9).toISOString()]);
    expect(await tellSignIns(ctx)).toEqual({ told: 1 });
    expect(await tellSignIns(ctx)).toEqual({ told: 0 });
    await sendAlerts(ctx);
    expect(reads(b).map((x) => [x.title, x.group])).toEqual([['Something new in YuhShi', 'safety']]);
  });
});
