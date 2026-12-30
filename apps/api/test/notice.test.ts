/** NOTICE on the server (registers/notice.v1.json): calls that ring on closed devices, sign-ins, sounds, limits and the locked screen. */
import { createDecipheriv, createECDH, createHmac, generateKeyPairSync } from 'node:crypto';
import { newKeepUp } from '@yuhshi/registers/keepup';
import { notify } from '../src/modules/notifications';
import { notice, type Coming } from '@yuhshi/registers/notice';
import { closeElsewhere, sendAlerts } from '../src/modules/push';
import { apns, fcm } from '../src/push/phones';
import { comingFor } from '../src/modules/coming';
import { sweepEventReminders } from '../src/modules/events';
import { dayDate, momentIn } from '@yuhshi/registers/yuhshi-day';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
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
  it('ring a locked phone with a ticket that can ask and decline, and nothing else', async () => {
    const [ama, kofi] = [await person('ama', 'Ama'), await person('kofi', 'Kofi')];
    await both(ama, kofi);
    const key = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } }).privateKey;
    await ctx.vault.put('push/fcm', JSON.stringify({ project_id: 'yuhshi', client_email: 'a@yuhshi.iam', private_key: key }));
    const fetchWas = ctx.httpFetch;
    const sent: { ring?: string; call?: { id: string; name: string; named: boolean; group: boolean; ticket: string; until: number; sound: string | null } }[] = [];
    ctx.httpFetch = (async (url: string, init?: RequestInit) => {
      if (!String(url).includes('messages:send')) return new Response(JSON.stringify({ access_token: 'x', expires_in: 3600 }), { status: 200 });
      sent.push(JSON.parse((JSON.parse(String(init?.body)) as { message: { data: { body: string } } }).message.data.body));
      return new Response('{}', { status: 200 });
    }) as typeof ctx.httpFetch;
    try {
      expect((await call('POST', '/v1/me/push/devices', ama.token, { kind: 'android', address: 'a'.repeat(60), lang: 'en' })).statusCode).toBe(201);
      const door = async (what: string, ticket: unknown) => (await call('POST', `/v1/ring/${what}`, undefined, { ticket })).json();
      const { call: c } = await ring(kofi, ama);
      await sendRings(ctx);
      const got = sent[0]!.call!;
      expect(sent[0]!.ring).toBe('on');
      expect(got).toMatchObject({ id: c.id, name: 'Kofi', named: true, group: false, until: clock.getTime() + 30_000 });
      // Kept only as a fingerprint.
      expect(JSON.stringify(await db.query('SELECT ticket FROM call_rings'))).not.toContain(got.ticket);
      expect(await door('state', got.ticket)).toEqual({ ok: true, ringing: true, answered: false });
      // Anything else reads the same as a ring that is over, and changes nothing.
      for (const wrong of ['x'.repeat(43), '', null, 7]) expect(await door('state', wrong)).toEqual({ ok: true, ringing: false, answered: false });
      expect(await door('decline', 'x'.repeat(43))).toEqual({ ok: true });
      expect(await door('state', got.ticket)).toMatchObject({ ringing: true });
      // It opens no other door.
      expect((await call('GET', '/v1/now/call', got.ticket)).statusCode).toBe(401);
      expect(await door('decline', got.ticket)).toEqual({ ok: true });
      expect(await door('state', got.ticket)).toEqual({ ok: true, ringing: false, answered: false });
      // The caller is told nothing.
      expect((await call('GET', '/v1/now/call', kofi.token)).json().call).toMatchObject({ id: c.id, ringing: true });
      await call('POST', `/v1/now/calls/${c.id}/end`, kofi.token);
      await sendRings(ctx);
      // Names hidden on a locked phone, and a G-YuhGo; a late decline doesn't leave a call that was answered.
      await call('POST', '/v1/me/push/prefs', ama.token, { names: false });
      sent.length = 0;
      const r = (await call('POST', '/v1/go/rooms', kofi.token, { people: [ama.id] })).json() as { room: { id: string } };
      await sendRings(ctx);
      const room = sent[0]!.call!;
      expect(room).toMatchObject({ id: r.room.id, name: '', named: false, group: true });
      expect((await call('POST', `/v1/go/rooms/${r.room.id}/join`, ama.token)).statusCode).toBe(200);
      expect(await door('state', room.ticket)).toEqual({ ok: true, ringing: false, answered: true });
      await door('decline', room.ticket);
      expect(await db.query("SELECT state FROM go_room_people WHERE room_id = $1 AND user_id = $2", [r.room.id, ama.id])).toEqual([{ state: 'in' }]);
    } finally {
      ctx.httpFetch = fetchWas;
    }
  });
  it('reach an iPhone on its address for calls, never late', async () => {
    const seen: { headers: Record<string, string>; body: { call?: unknown; aps: object } }[] = [];
    const key = generateKeyPairSync('ec', { namedCurve: 'P-256', privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } }).privateKey;
    const send = apns({ keyId: 'K', teamId: 'T', key } as never, () => clock, (async (_o: string, headers: Record<string, string>, body: string) => { seen.push({ headers, body: JSON.parse(body) }); return { status: 200 }; }) as never);
    const a = { id: 'ring:nwc_1', title: 'Kofi', tag: 'x', url: '/', lang: 'en', live: true, ring: 'on' as const, call: { id: 'nwc_1', name: '', named: false, group: false, ticket: 't', until: 1 } };
    expect(await send('ab', a, true)).toBe('ok');
    expect(seen[0]!.headers).toMatchObject({ 'apns-topic': expect.stringMatching(/\.voip$/), 'apns-push-type': 'voip', 'apns-priority': '10', 'apns-expiration': '0' });
    // Nothing in it but the call; a hidden name isn't in it at all.
    expect(seen[0]!.body).toEqual({ aps: {}, call: a.call });
    await send('ab', a);
    expect(seen[1]!.headers['apns-push-type']).toBe('alert');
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
      // It rings on for the caller, who stops it.
      await call('POST', `/v1/now/calls/${c.id}/end`, kofi.token);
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
  it('one kind can have a sound of its own, and discreet mode never says which kind came', async () => {
    const [ama, kofi] = [await person('ama', 'Ama'), await person('kofi', 'Kofi')];
    const b = browser('one');
    await on(ama, b);
    expect((await call('POST', '/v1/me/push/tones', ama.token, { tones: { messages: 'silent', 'kind:chat': 'bell', 'kind:evil': 'bell' } })).json()).toEqual({ ok: true, tones: { messages: 'silent', 'kind:chat': 'bell' } });
    await tell(ama, kofi, 'chat');
    await tell(ama, kofi, 'reply');
    await sendAlerts(ctx);
    const got = Object.fromEntries(reads(b).map((a) => [(a as { kind?: string }).kind, a.silent === true]));
    expect(got).toEqual({ chat: false, reply: true });
    await call('POST', '/v1/me/push/discreet', ama.token, { on: true });
    later(60);
    await tell(ama, kofi, 'mention');
    await sendAlerts(ctx);
    expect(Object.keys(reads(b)[2]!)).not.toContain('kind');
    expect(Object.keys(reads(b)[2]!)).not.toContain('group');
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
    // Spread over the day: many in the same minutes are one line instead (storm.test.ts).
    for (let i = 0; i < notice.dailyMost + 5; i++) {
      await notify(db, { userId: ama.id, kind: 'reply', subject: `c${i}`, actorId: kofi.id, now: clock });
      await sendAlerts(ctx);
      later(5);
    }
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
    // A code for the Home Screen gives the same device name as Safari did, and is told all the same.
    later(2);
    await db.query("INSERT INTO sessions (token_hash, id, user_id, method, device_name, created_at, expires_at, shared) VALUES ('y', 'ses_home', $1, 'home-code', 'Firefox on Linux', $2, $3, false)", [ama.id, clock.toISOString(), new Date(clock.getTime() + 1e9).toISOString()]);
    expect(await tellSignIns(ctx)).toEqual({ told: 1 });
  });
});

/** NOTICE part 2: dates that ring without internet, and what waits for an answer. */
const at = (minutes: number) => new Date(clock.getTime() + minutes * 60_000).toISOString();
const coming = async (w: Who, lang = 'en') => ((await call('GET', `/v1/me/coming?lang=${lang}`, w.token)).json() as { coming: Coming[] }).coming;
const waits = async (w: Who) => ((await call('GET', '/v1/me/waiting', w.token)).json() as { items: { kind: string; person: { displayName: string } | null }[] }).items;
const block = (a: Who, b: Who) => db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [a.id, b.id, clock.toISOString()]);
async function event(host: Who, going: Who, minutes: number, id = 'evt_1') {
  await db.query("INSERT INTO yuh_events (id, host_id, title, topic, starts_at, minutes, audience, created_at, updated_at) VALUES ($1, $2, 'Highlife night', 'music', $3, 60, 'public', $4, $4)", [id, host.id, at(minutes), clock.toISOString()]);
  await db.query('INSERT INTO yuh_event_people (event_id, user_id, going_at) VALUES ($1, $2, $3)', [id, going.id, clock.toISOString()]);
}

describe('coming dates', () => {
  it('come with their moments and the words of the alert, soonest first, in the reader’s language', async () => {
    const [ama, kofi] = [await person('ama', 'Ama'), await person('kofi', 'Kofi')];
    await event(kofi, ama, 2 * 1440);
    await db.query("INSERT INTO explore_experiences (id, host_id, title, kind, minutes, group_size, audience, created_at, updated_at) VALUES ('exp_1', $1, 'Market walk', 'walk', 45, 6, 'everyone', $2, $2)", [kofi.id, at(0)]);
    await db.query("INSERT INTO explore_sessions (id, experience_id, starts_at, created_at) VALUES ('ses_1', 'exp_1', $1, $2)", [at(60), at(0)]);
    await db.query("INSERT INTO explore_people (session_id, user_id, booked_at) VALUES ('ses_1', $1, $2)", [ama.id, at(0)]);
    await db.query("INSERT INTO learn_courses (id, code, teacher_id, title, subject, created_at, updated_at) VALUES ('crs_1', 'abc', $1, 'Twi', 'languages', $2, $2)", [kofi.id, at(0)]);
    await db.query("INSERT INTO learn_enrolments (course_id, user_id, at) VALUES ('crs_1', $1, $2)", [ama.id, at(0)]);
    await db.query("INSERT INTO learn_classes (id, course_id, title, minutes, starts_at, created_at) VALUES ('cls_1', 'crs_1', 'Greetings', 30, $1, $2)", [at(300), at(0)]);
    const list = await coming(ama);
    expect(list.map((c) => [c.kind, c.at, c.open])).toEqual([
      ['explore-reminder', at(50), { experience: 'exp_1' }],
      ['class-reminder', at(290), { course: 'crs_1' }],
      ['event-reminder', at(1440), { event: 'evt_1' }],
      ['event-reminder', at(2 * 1440 - 10), { event: 'evt_1' }],
    ]);
    // Shown by when it starts, not by when it rings.
    expect(list[2]!.starts).toBe(at(2 * 1440));
    // Who and what kind, never the event's own words.
    expect(list[2]!.title).toBe("Kofi's event is coming up");
    expect((await coming(ama, 'ar'))[2]!.title).toMatch(/[\u0600-\u06ff]/);
    // The host is never reminded of their own.
    expect(await coming(kofi)).toEqual([]);
  });
  it('leave out what was cancelled, left, blocked, switched off, in quiet hours or on a shared device', async () => {
    const [ama, kofi] = [await person('ama', 'Ama'), await person('kofi', 'Kofi')];
    await event(kofi, ama, 60);
    const one = async () => (await coming(ama)).length;
    expect(await one()).toBe(1);
    const off = async (sql: string, back: string) => {
      await db.query(sql);
      expect(await one(), sql).toBe(0);
      await db.query(back);
      expect(await one(), back).toBe(1);
    };
    await off('UPDATE yuh_events SET cancelled_at = now()', 'UPDATE yuh_events SET cancelled_at = NULL');
    await off('UPDATE yuh_event_people SET going_at = NULL', 'UPDATE yuh_event_people SET going_at = now()');
    await off("UPDATE users SET notify = '{\"event-reminder\": false}'", "UPDATE users SET notify = '{}'");
    await off(`UPDATE users SET push_prefs = '{"quiet": {"from": 10, "to": 12}}', push_zone = 'UTC'`, "UPDATE users SET push_prefs = '{}'");
    await off(`UPDATE users SET push_prefs = '{"mode": "calls"}'`, "UPDATE users SET push_prefs = '{}'");
    await off(`UPDATE users SET push_prefs = '{"busy": {"days": ["tuesday"], "from": 8, "to": 16}}'`, "UPDATE users SET push_prefs = '{}'");
    await off('UPDATE sessions SET shared = true', 'UPDATE sessions SET shared = false');
    await block(kofi, ama);
    expect(await one()).toBe(0);
  });
  it('are never told twice: a phone that keeps one isn’t sent it, every other device is', async () => {
    const [ama, kofi] = [await person('ama', 'Ama'), await person('kofi', 'Kofi')];
    await event(kofi, ama, 60);
    const phone = browser('one');
    await on(ama, phone);
    const keys = (await coming(ama)).map((c) => c.id);
    // A browser can't promise to ring while it is closed, so it still gets the reminder.
    expect((await call('POST', '/v1/me/coming/kept', ama.token, { keeps: keys })).statusCode).toBe(200);
    expect((await db.query<{ keeps: unknown[] }>('SELECT keeps FROM push_devices'))[0]!.keeps).toEqual([]);
    expect((await call('POST', '/v1/me/coming/kept', ama.token, { keeps: ['anything'] })).statusCode).toBe(422);
    const second = browser('two');
    const again = await signIn(ama.email);
    await on(again, second);
    await db.query('UPDATE push_devices SET keeps = $2 WHERE address = $1', [phone.address, JSON.stringify(keys)]);
    later(50);
    await sweepEventReminders(ctx);
    await sendAlerts(ctx);
    expect(reads(phone)).toHaveLength(0);
    expect(reads(second)).toHaveLength(1);
    // Telling YuhShi its address again keeps what the phone keeps.
    await on(ama, phone);
    expect((await db.query<{ keeps: unknown[] }>('SELECT keeps FROM push_devices WHERE address = $1', [phone.address]))[0]!.keeps).toEqual(keys);
    // The event moved: that is news, and comes.
    await notify(db, { userId: ama.id, kind: 'event-changed', subject: 'evt_1', actorId: kofi.id, link: { eventId: 'evt_1' }, now: clock });
    await sendAlerts(ctx);
    expect(reads(phone)).toHaveLength(1);
  });
  it('bring back a Remind me, and YuhShi Day for who asked', async () => {
    const [ama, kofi] = [await person('ama', 'Ama'), await person('kofi', 'Kofi')];
    await tell(ama, kofi, 'missed-call');
    await db.query('UPDATE notifications SET remind_at = $1', [at(60)]);
    const [n] = await coming(ama);
    expect(n).toMatchObject({ kind: 'missed-call', at: at(60) });
    expect(n!.open.note).toBeTruthy();
    await db.query('DELETE FROM notifications');
    const year = clock.getUTCFullYear();
    const noon = momentIn(new Date(Date.parse(`${dayDate(year + 1)}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10), 12, 'Africa/Accra');
    await db.query("INSERT INTO day_people (user_id, year, time_zone, remind) VALUES ($1, $2, 'Africa/Accra', true)", [ama.id, year + 1]);
    clock = new Date(noon.getTime() - 86_400_000);
    await db.query("UPDATE sessions SET expires_at = expires_at + interval '3 years'").catch(() => undefined);
    const day = await comingFor(db, ama.id, 'en', clock);
    expect(day.map((c) => c.kind)).toEqual(['day-reminder', 'day-started']);
    expect(day[0]!.at).toBe(noon.toISOString());
  });
});

describe('Waiting on me', () => {
  it('lists what each service still has open, and drops it once answered', async () => {
    const [ama, kofi] = [await person('ama', 'Ama'), await person('kofi', 'Kofi')];
    await db.query("INSERT INTO yuh_spaces (id, founder_id, name, type, access, created_at, updated_at) VALUES ('spc_1', $1, 'Accra', 'culture', 'approval', $2, $2), ('spc_2', $3, 'Ama', 'culture', 'approval', $2, $2)", [kofi.id, at(0), ama.id]);
    await db.query("INSERT INTO yuh_space_members (space_id, user_id, role, joined_at) VALUES ('spc_2', $1, 'founder', $2)", [ama.id, at(0)]);
    await db.query("INSERT INTO yuh_space_asks (space_id, user_id, kind, by_id, at) VALUES ('spc_1', $1, 'invite', $2, $3), ('spc_2', $2, 'request', $2, $4)", [ama.id, kofi.id, at(1), at(2)]);
    await db.query("INSERT INTO exchanges (id, asker_id, partner_id, status, length, matching, created_at, matched_at, due_at) VALUES ('exc_1', $1, $2, 'active', 'short', 'direct', $3, $3, $4)", [ama.id, kofi.id, at(0), at(1000)]);
    await db.query("INSERT INTO pay_family (owner_id, member_id, state, at) VALUES ($1, $2, 'invited', $3)", [kofi.id, ama.id, at(3)]);
    expect((await waits(ama)).map((x) => [x.kind, x.person?.displayName])).toEqual([['family-invite', 'Kofi'], ['space-request', 'Kofi'], ['space-invite', 'Kofi'], ['turn', 'Kofi']]);
    // Not Kofi's turn yet; after Ama's it is, and only then.
    expect(await waits(kofi)).toEqual([]);
    // A word on your Fusion Card waits for the other's yes.
    await db.query("INSERT INTO keepsakes (id, a_id, b_id, made_at, word, word_by, a_yes) VALUES ('exc_1', $1, $2, $3, 'Akwaaba', $1, true)", [ama.id, kofi.id, at(0)]);
    expect((await waits(kofi)).map((x) => x.kind)).toEqual(['card-asked']);
    await db.query('UPDATE keepsakes SET b_yes = true');
    expect(await waits(kofi)).toEqual([]);
    await db.query("INSERT INTO exchange_turns (exchange_id, user_id, step, words, created_at, delete_after) VALUES ('exc_1', $1, 'share', 'Akwaaba', $2, $3)", [ama.id, at(5), at(9999)]);
    expect((await waits(kofi)).map((x) => x.kind)).toEqual(['turn']);
    await db.query("UPDATE yuh_space_asks SET answered_at = now()");
    expect((await waits(ama)).map((x) => x.kind)).toEqual(['family-invite']);
    await block(ama, kofi);
    expect(await waits(ama)).toEqual([]);
    expect((await call('GET', '/v1/me/waiting')).statusCode).toBe(401);
  });
  it('knows a Group YuhShi, a renewal, a survey and YuhWork, each for whoever has to answer', async () => {
    const [ama, kofi] = [await person('ama', 'Ama'), await person('kofi', 'Kofi')];
    const kinds = async (w: Who) => (await waits(w)).map((x) => x.kind);
    // Group YuhShi: a clue to write, then someone else's clue to guess.
    await db.query("INSERT INTO group_rounds (id, game, status, created_at, due_at) VALUES ('grp_1', 'word', 'clues', $1, $2)", [at(0), at(600)]);
    await db.query("INSERT INTO group_people (group_id, user_id, country, clue_at) VALUES ('grp_1', $1, 'GH', NULL), ('grp_1', $2, 'KE', $3)", [ama.id, kofi.id, at(0)]);
    expect([await kinds(ama), await kinds(kofi)]).toEqual([['group-answer'], []]);
    await db.query("UPDATE group_rounds SET status = 'guesses'");
    expect([await kinds(ama), await kinds(kofi)]).toEqual([['group-answer'], []]);
    await db.query("INSERT INTO group_guesses (group_id, of_id, by_id, guess, at) VALUES ('grp_1', $1, $2, 'x', $3)", [kofi.id, ama.id, at(0)]);
    expect(await kinds(ama)).toEqual([]);
    // A renewal that didn't work, until its day.
    await db.query("INSERT INTO pay_renewals (user_id, kind, item_id, title, period, ends_at, problem) VALUES ($1, 'plan', 'plus', 'YuhPass Plus', 'monthly', $2, 'declined')", [ama.id, at(500)]);
    expect(await kinds(ama)).toEqual(['renew-fix']);
    await db.query('UPDATE pay_renewals SET problem = NULL');
    // A survey begun, and one that only waits to be opened.
    await db.query("INSERT INTO surveys (id, maker_id, brand, lang, minutes, hour_cents, people, open_days, state, decided_at, created_at, updated_at) VALUES ('srv_1', $1, 'Kente', 'en', 5, 900, 10, 7, 'ready', $2, $2, $2)", [kofi.id, at(0)]);
    await db.query("INSERT INTO survey_takes (id, survey_id, user_id, started_at, until) VALUES ('stk_1', 'srv_1', $1, $2, $3)", [ama.id, at(0), at(60)]);
    expect([await kinds(ama), await kinds(kofi)]).toEqual([['survey-finish'], ['survey-open']]);
    await db.query('DELETE FROM survey_takes');
    await db.query("UPDATE surveys SET state = 'open'");
    // YuhWork: a quote to give, a quote to answer, work to check, a date to agree, a stop to answer.
    await db.query("INSERT INTO work_services (id, owner_id, code, category, created_at, updated_at) VALUES ('wsv_1', $1, 'abc', 'design', $2, $2)", [kofi.id, at(0)]);
    await db.query("INSERT INTO work_jobs (id, service_id, buyer_id, seller_id, title, category, brief, moved_at, created_at) VALUES ('wjb_1', 'wsv_1', $1, $2, 'Logo', 'design', 'A logo', $3, $3)", [ama.id, kofi.id, at(0)]);
    expect([await kinds(ama), await kinds(kofi)]).toEqual([[], ['work-asked']]);
    await db.query("UPDATE work_jobs SET state = 'quoted', quote_until = $1", [at(100)]);
    expect([await kinds(ama), await kinds(kofi)]).toEqual([['work-quoted'], []]);
    await db.query("UPDATE work_jobs SET state = 'agreed', quote_until = NULL");
    await db.query("INSERT INTO market_orders (id, number, kind, subject_id, buyer_id, seller_id, title, way, amount, currency, seller_gets, payment_ref, step, created_at, updated_at) VALUES ('ord_1', 'Y1', 'work', 'wjb_1', $1, $2, 'Logo', 'message', 1000, 'USD', 900, 'p1', 'delivered', $3, $3)", [ama.id, kofi.id, at(0)]);
    await db.query("INSERT INTO work_stages (id, job_id, n, title, amount, days, revisions, order_id) VALUES ('wst_1', 'wjb_1', 1, 'Draft', 1000, 5, 1, 'ord_1')");
    // Once, in YuhWork, and not a second time as an order.
    expect([await kinds(ama), await kinds(kofi)]).toEqual([['work-check'], []]);
    await db.query("UPDATE market_orders SET step = 'in-progress'");
    await db.query('UPDATE work_stages SET new_due_at = $1', [at(900)]);
    expect([await kinds(ama), await kinds(kofi)]).toEqual([['work-date'], []]);
    await db.query("UPDATE work_stages SET new_due_at = NULL, cancel_asked = 'No time'");
    expect((await waits(kofi)).map((x) => [x.kind, x.person?.displayName])).toEqual([['work-stop', 'Ama']]);
    expect(await kinds(ama)).toEqual([]);
  });
  it('answers every service on the register without a mistake', async () => {
    const ama = await person('ama', 'Ama');
    expect(await waits(ama)).toEqual([]);
    const src = readFileSync(join(__dirname, '../src/modules/coming.ts'), 'utf8');
    for (const k of notice.waiting.kinds) expect(src).toContain(`'${k}'`);
  });
});

describe('opened on one device, gone from the others', () => {
  const PHONE = "INSERT INTO push_devices (id, user_id, session_id, kind, address, lang, at) SELECT $1, user_id, id, $2, $1, 'en', now() FROM sessions WHERE user_id = $3 LIMIT 1";
  it('tells every other device which, a browser with its next alert, and never wakes it only for this', async () => {
    const [ama, kofi] = [await person('ama', 'Ama'), await person('kofi', 'Kofi')];
    const b = browser('one');
    await on(ama, b);
    await tell(ama, kofi, 'turn');
    await sendAlerts(ctx);
    const first = reads(b)[0]!;
    const gone = async () => ((await call('GET', '/v1/notifications', ama.token)).json() as { gone: string[] }).gone;
    // Still new: nothing to take away but the line for several Lives, which nobody has.
    expect(await gone()).toEqual(['live']);
    expect(await closeElsewhere(ctx)).toEqual({ closed: 0 });
    later(1);
    await call('POST', '/v1/notifications/read', ama.token, { subject: 'turn-1' });
    expect(await gone()).toContain(first.id);
    expect(await closeElsewhere(ctx)).toEqual({ closed: 1 });
    expect(await closeElsewhere(ctx)).toEqual({ closed: 0 });
    expect(calls.filter((c) => c.url === b.address)).toHaveLength(1);
    later(1);
    await tell(ama, kofi, 'reply');
    await sendAlerts(ctx);
    expect((reads(b)[1] as unknown as { gone: string[] }).gone).toContain(first.id);
    // Forgotten after two days: the alert is long gone by itself.
    later(3 * 1440);
    expect(await gone()).toEqual(['live']);
  });
  it('never takes away what came back with Remind me', async () => {
    const [ama, kofi] = [await person('ama', 'Ama'), await person('kofi', 'Kofi')];
    await on(ama, browser('one'));
    await tell(ama, kofi, 'missed-call');
    await sendAlerts(ctx);
    later(1);
    await call('POST', '/v1/notifications/read', ama.token, { all: true });
    await closeElsewhere(ctx);
    await db.query("UPDATE notifications SET read_at = NULL, at = $1, push = 'wait'", [clock.toISOString()]);
    later(1);
    await sendAlerts(ctx);
    expect((await db.query<{ closed: boolean }>('SELECT closed FROM notifications'))[0]!.closed).toBe(false);
    expect(((await call('GET', '/v1/notifications', ama.token)).json() as { gone: string[] }).gone).toEqual(['live']);
  });
  it('wakes phones without a sound or a word, an iPhone at most every 20 minutes', async () => {
    const [ama, kofi] = [await person('ama', 'Ama'), await person('kofi', 'Kofi')];
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
    const http: string[] = [];
    const send = fcm({ client_email: 'a@b', private_key: privateKey, project_id: 'yuh' }, async (url, i) => (url.includes('token') ? 0 : http.push(i.body), { status: 200, json: async () => ({ access_token: 't', expires_in: 3600 }) }), () => clock);
    await send('phone', { id: 'gone', title: '', tag: 'gone', url: '/', lang: 'en', live: false, gone: ['ntf_1'] });
    const m = (JSON.parse(http[0]!) as { message: { data: Record<string, string>; notification?: unknown } }).message;
    expect(m.data).toEqual({ body: JSON.stringify({ gone: ['ntf_1'] }) });
    const ec = generateKeyPairSync('ec', { namedCurve: 'P-256', privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
    const apple: { h: Record<string, string>; b: string }[] = [];
    await apns({ keyId: 'k', teamId: 't', key: ec.privateKey }, () => clock, async (_x, h, b) => (apple.push({ h, b }), { status: 200 }))('phone', { id: 'gone', title: '', tag: 'gone', url: '/', lang: 'en', live: false, gone: ['ntf_1'] });
    expect(apple[0]!.h).toMatchObject({ 'apns-push-type': 'background', 'apns-priority': '5' });
    expect(JSON.parse(apple[0]!.b)).toEqual({ aps: { 'content-available': 1 }, gone: ['ntf_1'] });
    // Without the phones' keys nothing is sent and nothing fails.
    await db.query(PHONE, ['ios-1', 'ios', ama.id]);
    await tell(ama, kofi, 'turn');
    await db.query('UPDATE notifications SET alerted_at = at, read_at = $1', [at(1)]);
    expect(await closeElsewhere(ctx)).toEqual({ closed: 1 });
  });
});

describe('people someone doesn’t want to be reminded of', () => {
  const video = async (owner: Who) => {
    const id = newId('video');
    await db.query("INSERT INTO video_posts (id, owner_id, format, status, visibility, comments, hold_comments, open_to_requests, title, seconds, width, height, copies, created_at, posted_at) VALUES ($1, $2, 'glints', 'posted', 'everyone', 'everyone', false, false, 'Harvest', 10, 720, 1280, '{}', $3, $3)", [id, owner.id, clock.toISOString()]);
    return id;
  };
  const say = (to: Who, from: Who, kind: string, subject = `${kind}-1`, link = {}) => notify(db, { userId: to.id, kind: kind as never, subject, actorId: from.id, link, now: clock });

  it('are brought up nowhere, are still found, and come back whole', async () => {
    const [ama, kofi, esi] = [await person('ama', 'Ama'), await person('kofi', 'Kofi'), await person('esi', 'Esi')];
    for (const p of [kofi, esi]) await db.query('INSERT INTO keep_up (user_id, creator_id, at) VALUES ($1, $2, $3)', [ama.id, p.id, clock.toISOString()]);
    await db.query('UPDATE users SET meet_visible = true, signup_completed_at = $1', [clock.toISOString()]);
    const [his, hers] = [await video(kofi), await video(esi)];
    await say(ama, kofi, 'mention');
    await say(ama, kofi, 'order-moved');
    const get = async (url: string) => (await call('GET', url, ama.token)).json();
    const ids = async () => ({
      keep: (await get('/v1/me/keep-up')).keepingUpWith.map((p: { userId: string }) => p.userId).sort(),
      meet: (await get('/v1/meet')).people.map((p: { userId: string }) => p.userId).sort(),
      set: (await get('/v1/videos/sets?format=glints&kind=fresh')).set.items.map((v: { id: string }) => v.id).sort(),
    });
    const before = await ids();
    expect(before).toEqual({ keep: [kofi.id, esi.id].sort(), meet: [kofi.id, esi.id].sort(), set: [his, hers].sort() });

    expect((await call('POST', '/v1/me/kindly', ama.token, { username: '@Kofi', on: true })).json().people).toMatchObject([{ userId: kofi.id, username: 'kofi' }]);
    expect(await ids()).toEqual({ keep: [esi.id], meet: [esi.id], set: [hers] });
    // The list: what he caused is gone; the order stays.
    expect((await get('/v1/notifications')).items.map((n: { kind: string }) => n.kind)).toEqual(['order-moved']);
    expect(await say(ama, kofi, 'mention', 'm2')).toBe(false);
    expect(await say(ama, kofi, 'chat')).toBe(false);
    expect(await say(ama, kofi, 'missed-call')).toBe(true);
    // Looked for on purpose he is there, and for choosing who may not see something.
    expect((await get(`/v1/videos/sets?format=glints&kind=from&creator=${kofi.id}`)).set.items.map((v: { id: string }) => v.id)).toEqual([his]);
    expect((await get('/v1/me/keep-up?all=1')).keepingUpWith).toHaveLength(2);
    // Every other place that shows people answers as usual.
    for (const url of ['/v1/passport', '/v1/exchanges', '/v1/friends', '/v1/friends?all=1', '/v1/pub/live', '/v1/events', '/v1/explore/experiences', '/v1/learn/lessons', '/v1/learn/courses', '/v1/me/video-history', '/v1/chat/list', '/v1/chat/people', '/v1/me/waiting', '/v1/me/keep-ups/quieter', '/v1/yarns']) expect((await call('GET', url, ama.token)).statusCode, url).toBe(200);
    // He notices nothing: she is still there for him, and what she does still reaches him.
    expect((await call('GET', '/v1/meet', kofi.token)).json().people.map((p: { userId: string }) => p.userId)).toContain(ama.id);
    expect(await say(kofi, ama, 'mention')).toBe(true);
    expect((await call('GET', '/v1/me/kindly', kofi.token)).json().people).toEqual([]);

    await call('POST', '/v1/me/kindly', ama.token, { person: kofi.id, on: false });
    expect(await ids()).toEqual(before);
    expect(await say(ama, kofi, 'mention', 'm3')).toBe(true);
  });
  it('can’t be yourself or nobody', async () => {
    const ama = await person('ama', 'Ama');
    for (const body of [{ username: 'nobody.here', on: true }, { person: ama.id, on: true }, { on: true }]) expect((await call('POST', '/v1/me/kindly', ama.token, body)).statusCode).toBe(404);
    expect((await call('GET', '/v1/me/kindly')).statusCode).toBe(401);
  });
  it('leave the coming dates, except a place that was paid for', async () => {
    const [ama, kofi] = [await person('ama', 'Ama'), await person('kofi', 'Kofi')];
    const ev = newId('event');
    const starts = new Date(clock.getTime() + 2 * 86_400_000).toISOString();
    await db.query("INSERT INTO yuh_events (id, host_id, title, topic, starts_at, minutes, audience, created_at, updated_at) VALUES ($1, $2, 'Drums', 'music', $3, 60, 'public', $4, $4)", [ev, kofi.id, starts, clock.toISOString()]);
    await db.query('INSERT INTO yuh_event_people (event_id, user_id, going_at) VALUES ($1, $2, $3)', [ev, ama.id, clock.toISOString()]);
    const coming = async () => (await comingFor(db, ama.id, 'en', clock)).length;
    expect(await coming()).toBeGreaterThan(0);
    await call('POST', '/v1/me/kindly', ama.token, { person: kofi.id, on: true });
    expect(await coming()).toBe(0);
    expect(await say(ama, kofi, 'event-changed', ev, { eventId: ev })).toBe(false);
    await db.query('UPDATE yuh_event_people SET paid = true');
    expect(await coming()).toBeGreaterThan(0);
    expect(await say(ama, kofi, 'event-changed', ev, { eventId: ev })).toBe(true);
  });
  it('are only kinds of notice that exist', () => {
    const waiting = Object.keys((notice.waiting as { kinds: object }).kinds).concat(notice.waiting.kinds as unknown as string[]);
    for (const k of notice.kindly.still) expect(Object.values(notice.groups).some((g) => (g.kinds as string[]).includes(k)) || waiting.includes(k), k).toBe(true);
  });
});

describe('discreet mode', () => {
  it('says one plain thing on that device only, for everything, a call too, and stays after signing up again', async () => {
    const [ama, kofi] = [await person('ama', 'Ama'), await person('kofi', 'Kofi')];
    const b = browser('one');
    await call('POST', '/v1/me/push/devices', ama.token, { ...b.body, discreet: true });
    await notify(db, { userId: ama.id, kind: 'chat', subject: 'c1', actorId: kofi.id, now: clock });
    await sendAlerts(ctx);
    const seen = b.read(calls.at(-1)!.body);
    expect(seen).toMatchObject({ title: 'Something new', tag: 'new', plain: true });
    expect(JSON.stringify(seen)).not.toMatch(/YuhShi|Kofi|YuhChat|actions|group|undo/);
    // A call is the same one line, once: nothing more is said when it stops.
    await both(ama, kofi);
    const n = calls.length;
    const { call: c } = await ring(kofi, ama);
    await sendRings(ctx);
    expect(b.read(calls.at(-1)!.body)).toMatchObject({ title: 'Something new', tag: 'new' });
    expect(b.read(calls.at(-1)!.body).ring).toBeUndefined();
    await call('POST', `/v1/now/calls/${c.id}/answer`, ama.token);
    await sendRings(ctx);
    expect(calls).toHaveLength(n + 1);
    // Told again for the same sign-in: it stays.
    await call('POST', '/v1/me/push/devices', ama.token, b.body);
    await call('POST', '/v1/me/push/test', ama.token, {});
    expect(b.read(calls.at(-1)!.body)).toMatchObject({ id: 'test', title: 'Something new', plain: true });
    await call('POST', '/v1/me/push/discreet', ama.token, { on: false });
    await call('POST', '/v1/me/push/test', ama.token, {});
    expect(b.read(calls.at(-1)!.body)).toMatchObject({ title: 'Alerts work on this device' });
    expect((await call('POST', '/v1/me/push/discreet', ama.token, {})).statusCode).toBe(422);
  });
});
