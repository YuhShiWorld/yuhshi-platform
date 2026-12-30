/** Alerts while YuhShi is closed, quiet hours and Keep up news (registers/push.v1.json; build session M1). */
import { createECDH, createVerify, createPublicKey, generateKeyPairSync, createDecipheriv, createHmac } from 'node:crypto';
import { newKeepUp } from '@yuhshi/registers/keepup';
import { actionSet, actionSets, clockIn, eventStart, isPushAddress, isQuiet, pushPrefs, roundUpAt, soundOf } from '@yuhshi/registers/push';
import { sendRoundUps, tellEvents, tellKeepUps } from '../src/modules/keep-up-news';
import { notify } from '../src/modules/notifications';
import { importantFrom, markImportant } from '../src/modules/important-live';
import { sendReminders } from '../src/modules/notice-actions';
import { sendAlerts } from '../src/modules/push';
import { apns, fcm } from '../src/push/phones';
import { pair, sealed, vapid, webKeys } from '../src/push/web';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { MemoryFileStore, MemoryVault, TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { hashToken } from '../src/auth';
import { buildServer, type AppContext } from '../src/server';
import { unseal } from '../src/seal';

const DAY = 86_400_000;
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
      return JSON.parse(words.subarray(0, -1).toString()) as { id: string; title: string; tag: string; url: string; dir: string };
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
async function video(owner: Who, format = 'glints', more: { visibility?: string; except?: string[]; card?: boolean } = {}) {
  const id = newId('video');
  await db.query("INSERT INTO video_posts (id, owner_id, format, status, visibility, comments, hold_comments, open_to_requests, title, seconds, width, height, copies, created_at, posted_at, except_ids, card) VALUES ($1, $2, $3, 'posted', $4, 'everyone', false, false, 'Harvest', 10, 720, 1280, '{}', $5, $5, $6, $7)", [id, owner.id, format, more.visibility ?? 'everyone', clock.toISOString(), more.except ?? [], more.card ? '{"words":"Hi","card":"dawn"}' : null]);
  return id;
}
const notes = async (w: Who) => (await db.query<{ kind: string; link: { news?: string[][] }; id: string }>('SELECT id, kind, link FROM notifications WHERE user_id = $1 ORDER BY at, id', [w.id]));

describe('the standards', () => {
  it('seals words as the web push standard’s own example (RFC 8291, appendix A)', () => {
    const b64 = (x: string) => Buffer.from(x, 'base64url');
    const ua = createECDH('prime256v1');
    ua.setPrivateKey(b64('q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94'));
    const out = sealed('When I grow up, I want to be a watermelon', { p256dh: ua.getPublicKey('base64url'), auth: 'BTBZMqHH6r4Tts7J_aSIgg' }, { salt: b64('DGv6ra1nlYgDCS1FRnbzlw'), privateKey: b64('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw') });
    expect(out.toString('base64url')).toBe('DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
  });
  it('says who sends it, signed, to that push service only (RFC 8292)', async () => {
    const [ama, kofi] = [await person('ama', 'Ama'), await person('kofi', 'Kofi')];
    const b = browser('one');
    expect((await on(ama, b)).statusCode).toBe(201);
    await tell(ama, kofi);
    await sendAlerts(ctx);
    const [, t, k] = /^vapid t=(.+), k=(.+)$/.exec(calls[0]!.headers.authorization!)!;
    const [h, c, s] = t!.split('.');
    expect(JSON.parse(Buffer.from(c!, 'base64url').toString())).toMatchObject({ aud: 'https://updates.push.services.mozilla.com', sub: 'https://yuhshi.com' });
    expect(k).toBe((await webKeys(ctx.vault)).publicKey);
    const raw = Buffer.from(k!, 'base64url');
    const key = createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: raw.subarray(1, 33).toString('base64url'), y: raw.subarray(33).toString('base64url') }, format: 'jwk' });
    expect(createVerify('sha256').update(`${h}.${c}`).verify({ key, dsaEncoding: 'ieee-p1363' }, Buffer.from(s!, 'base64url'))).toBe(true);
  });
  it('signs with every key, also one that comes a byte short', () => {
    // 1 key in 256 starts with a zero byte, which the library leaves out: without filling it, no alert was ever sent.
    const e = createECDH('prime256v1');
    e.setPrivateKey(Buffer.concat([Buffer.alloc(1), Buffer.alloc(31, 7)]));
    const keys = pair(e);
    expect(Buffer.from(keys.privateKey, 'base64url')).toHaveLength(32);
    const [, head, sign] = /^vapid t=(.+)\.([^.]+), k=/.exec(vapid('https://updates.push.services.mozilla.com/x', keys, 'https://yuhshi.com', clock))!;
    const raw = Buffer.from(keys.publicKey, 'base64url');
    const key = createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: raw.subarray(1, 33).toString('base64url'), y: raw.subarray(33).toString('base64url') }, format: 'jwk' });
    expect(createVerify('sha256').update(head!).verify({ key, dsaEncoding: 'ieee-p1363' }, Buffer.from(sign!, 'base64url'))).toBe(true);
  });
  it('writes to phones through Google and Apple once their keys are there', async () => {
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
    const seen: { url: string; body: string }[] = [];
    const g = fcm({ client_email: 'a@b', private_key: privateKey, project_id: 'yuh' }, async (url, i) => (seen.push({ url, body: i.body }), { status: url.includes('token') ? 200 : 404, json: async () => ({ access_token: 'tok', expires_in: 3600 }) }), () => clock);
    const a = { id: 'n1', title: 'Kofi wrote to you in YuhChat', tag: 'chat:1', url: '/notifications?open=n1', lang: 'en', live: false, sound: 'message' as const, actions: [{ id: 'join' as const, title: 'Join' }, { id: 'remind-1h' as const, title: 'Remind me in 1 hour' }] };
    expect(await g('device-token', a)).toBe('gone');
    await g('device-token', a);
    expect(seen.map((x) => x.url)).toEqual(['https://oauth2.googleapis.com/token', 'https://fcm.googleapis.com/v1/projects/yuh/messages:send', 'https://fcm.googleapis.com/v1/projects/yuh/messages:send']);
    expect(JSON.parse(seen[1]!.body).message.notification).toBeUndefined();
    const m = JSON.parse(seen[1]!.body).message;
    expect(m).toMatchObject({ token: 'device-token', data: { title: a.title, tag: a.tag, channelId: 'yuhshi-message', categoryId: 'yuhshi_join_remind_1h' } });
    expect(JSON.parse(m.data.body)).toEqual({ id: 'n1', url: a.url });
    const ec = generateKeyPairSync('ec', { namedCurve: 'P-256', privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
    const got: Record<string, string>[] = [];
    const i = apns({ keyId: 'K', teamId: 'T', key: ec.privateKey }, () => clock, async (host, headers) => (got.push({ host, ...headers }), got.length > 1 ? { status: 400, reason: 'BadDeviceToken' } : { status: 200 }));
    expect([await i('abc', a), await i('abc', a)]).toEqual(['ok', 'gone']);
    expect(got[0]).toMatchObject({ host: 'https://api.push.apple.com', ':path': '/3/device/abc', 'apns-topic': 'com.yuhshi.app', 'apns-push-type': 'alert' });
  });
  it('knows quiet hours over midnight, each person’s clock and the browsers’ own push services', () => {
    const p = pushPrefs({ quiet: { from: 22, to: 7 }, roundUpHour: 23 });
    expect([21, 22, 3, 6, 7].map((hour) => isQuiet(p, { weekday: 'monday', hour }))).toEqual([false, true, true, true, false]);
    expect(roundUpAt(p, 'monday')).toBe(7);
    expect(clockIn('Asia/Tokyo', new Date('2026-12-24T16:30:00Z'))).toEqual({ date: '2026-12-25', weekday: 'friday', hour: 1 });
    expect(clockIn('Nowhere/Land', new Date('2026-12-24T16:30:00Z')).hour).toBe(16);
    expect(pushPrefs({ quiet: { from: 5, to: 5 }, roundUpHour: 99, names: 'x' })).toEqual({ quiet: null, quietDays: {}, busy: null, calm: [], names: true, sounds: true, roundUpHour: 18, start: null, saverRoundUps: false, week: 'off', holidayUntil: null, mode: 'everything', callsQuiet: 'chosen', dot: true, answers: ['say-on-way', 'say-later', 'say-yes', 'say-no'] });
    expect(['https://fcm.googleapis.com/fcm/send/x', 'https://web.push.apple.com/x', 'https://db5p.notify.windows.com/w/?token=x'].every(isPushAddress)).toBe(true);
    expect(['http://fcm.googleapis.com/x', 'https://evil.com/fcm.googleapis.com', 'https://fcm.googleapis.com.evil.com/x', 'https://a@fcm.googleapis.com/x', 'https://fcm.googleapis.com:8080/x', 'https://169.254.169.254/x'].some(isPushAddress)).toBe(false);
  });
});

describe('alerts', () => {
  it('reach the devices switched on, once, in their language, and never say the words or a count', async () => {
    const [ama, kofi] = [await person('ama', 'Ama'), await person('kofi', 'Kofi Boateng')];
    const b = browser('one');
    await on(ama, b, { lang: 'ar' });
    await tell(ama, kofi);
    expect(await sendAlerts(ctx)).toEqual({ sent: 1 });
    expect(await sendAlerts(ctx)).toEqual({ sent: 0 });
    expect(calls).toHaveLength(1);
    const a = b.read(calls[0]!.body);
    expect(a).toMatchObject({ dir: 'rtl', tag: 'chat:chat-1' });
    expect(a.title).toContain('Kofi Boateng');
    expect(a.url).toBe(`/notifications?open=${(await notes(ama))[0]!.id}`);
    // Names off: only that there is something new.
    await call('POST', '/v1/me/push/prefs', ama.token, { names: false });
    await call('POST', '/v1/me/push/here', ama.token, { lang: 'en', zone: 'Africa/Douala' });
    later(1);
    await tell(ama, kofi);
    await sendAlerts(ctx);
    expect(b.read(calls[1]!.body).title).toBe('Something new in YuhShi');
  });
  it('stay silent in quiet hours on the person’s own clock, except Live from the people chosen', async () => {
    const [ama, kofi] = [await person('ama', 'Ama'), await person('kofi', 'Kofi')];
    await on(ama, browser('one'));
    await call('POST', '/v1/me/push/prefs', ama.token, { quiet: { from: 19, to: 21 } });
    await call('POST', '/v1/me/push/here', ama.token, { zone: 'Asia/Tokyo' });
    await tell(ama, kofi);
    await sendAlerts(ctx);
    expect(calls).toHaveLength(0);
    await db.query("INSERT INTO pub_streams (id, host_id, audience, except_ids, invited_ids, keep_replay, started_at, counted_at) VALUES ('pub_1', $1, 'everyone', '{}', '{}', false, $2, $2)", [kofi.id, clock.toISOString()]);
    await keepUp(ama, kofi, { liveThroughQuiet: true });
    await tell(ama, kofi, 'pub-live', { pubId: 'pub_1' });
    await sendAlerts(ctx);
    expect(calls).toHaveLength(1);
    // Travelling: her clock follows her, and it is not quiet there.
    await call('POST', '/v1/me/push/here', ama.token, { zone: 'Africa/Douala' });
    later(1);
    await tell(ama, kofi);
    await sendAlerts(ctx);
    expect(calls).toHaveLength(2);
    // Live that has ended says nothing.
    await tell(ama, kofi, 'pub-live', { pubId: 'pub_1' });
    await db.query('UPDATE pub_streams SET ended_at = $1', [clock.toISOString()]);
    await sendAlerts(ctx);
    expect(calls).toHaveLength(2);
  });
  it('end with the sign-in, are refused on a shared device, and forget a browser that is gone', async () => {
    const [ama, kofi] = [await person('ama', 'Ama'), await person('kofi', 'Kofi')];
    await on(ama, browser('one'));
    answer = 410;
    await tell(ama, kofi);
    await sendAlerts(ctx);
    expect((await call('GET', '/v1/me/push', ama.token)).json().devices).toEqual([]);
    answer = 201;
    await on(ama, browser('two'));
    await db.query('UPDATE sessions SET revoked_at = $1 WHERE user_id = $2', [clock.toISOString(), ama.id]);
    later(1);
    await tell(ama, kofi);
    await sendAlerts(ctx);
    expect(calls).toHaveLength(1);
    await db.query('UPDATE sessions SET revoked_at = NULL, shared = true');
    expect((await on(ama, browser('three'))).statusCode).toBe(403);
    expect((await on(ama, browser('x'), { address: 'https://evil.com/x' })).statusCode).toBe(422);
  });
  it('try again when the push service is down, never for something old or read already', async () => {
    const [ama, kofi] = [await person('ama', 'Ama'), await person('kofi', 'Kofi')];
    await on(ama, browser('one'));
    answer = 503;
    await tell(ama, kofi);
    expect(await sendAlerts(ctx)).toEqual({ sent: 0 });
    answer = 201;
    later(2);
    expect(await sendAlerts(ctx)).toEqual({ sent: 1 });
    await tell(ama, kofi);
    later(1);
    await call('POST', '/v1/notifications/read', ama.token, { all: true });
    await sendAlerts(ctx);
    await tell(ama, kofi);
    later(61);
    await sendAlerts(ctx);
    expect(calls).toHaveLength(2);
    expect((await call('POST', '/v1/me/push/test', ama.token, {})).json()).toEqual({ ok: true });
    // From the Sounds screen: with the sound of the group being tried.
    expect((await call('POST', '/v1/me/push/test', ama.token, { group: 'calls' })).json()).toEqual({ ok: true });
    expect((await call('POST', '/v1/me/push/test', ama.token, { group: 'nothing-like-it' })).json()).toEqual({ ok: true });
    expect((await call('POST', '/v1/me/push/devices/remove', ama.token, {})).json().devices).toEqual([]);
    expect((await call('POST', '/v1/me/push/test', ama.token, {})).statusCode).toBe(409);
  });
  it('says whether alerts reach this device: when one last got through, and what holds them back', async () => {
    const [ama, kofi] = [await person('ama', 'Ama'), await person('kofi', 'Kofi')];
    const health = async () => (await call('GET', '/v1/me/push/health', ama.token)).json();
    expect(await health()).toMatchObject({ here: false, reachedAt: null });
    const b = browser('one');
    await on(ama, b);
    await call('POST', '/v1/me/push/here', ama.token, { zone: 'Africa/Douala' });
    answer = 503;
    await call('POST', '/v1/me/push/test', ama.token, {});
    expect(await health()).toMatchObject({ here: true, reachedAt: null, quiet: false, quietUntil: null, full: false });
    answer = 201;
    await call('POST', '/v1/me/push/test', ama.token, {});
    const at = clock.toISOString();
    later(5);
    expect(await health()).toMatchObject({ reachedAt: at });
    // Switched on again on the same device: what is known stays. Nobody else's sign-in learns it.
    await on(ama, b);
    expect(await health()).toMatchObject({ reachedAt: at });
    expect((await call('GET', '/v1/me/push/health', kofi.token)).json()).toMatchObject({ here: false, reachedAt: null });
    expect((await call('GET', '/v1/me/push/health')).statusCode).toBe(401);
    // 11:05 in Douala; quiet from 11 to 14 there ends at 13:00 UTC.
    await call('POST', '/v1/me/push/prefs', ama.token, { quiet: { from: 11, to: 14 }, mode: 'calls' });
    expect(await health()).toMatchObject({ quiet: true, quietUntil: '2026-12-01T13:00:00.000Z', mode: 'calls' });
  });
  it('one browser belongs to whoever switched alerts on there last', async () => {
    const [ama, kofi] = [await person('ama', 'Ama'), await person('kofi', 'Kofi')];
    const b = browser('one');
    await on(ama, b);
    await on(kofi, b);
    expect((await call('GET', '/v1/me/push', ama.token)).json().devices).toEqual([]);
    expect((await call('GET', '/v1/me/push', kofi.token)).json().devices).toMatchObject([{ kind: 'web', here: true }]);
  });
});

describe('news from Keep ups', () => {
  const start = async () => {
    const [ama, kofi] = [await person('ama', 'Ama'), await person('kofi', 'Kofi')];
    await call('POST', '/v1/me/push/here', ama.token, { zone: 'Africa/Douala' });
    await tellKeepUps(ctx);
    later(1);
    return { ama, kofi };
  };
  it('comes right away for what was chosen, one an hour for each person, and nothing across a block or left out', async () => {
    const { ama, kofi } = await start();
    await keepUp(ama, kofi, {});
    later(1);
    await video(kofi);
    await video(kofi);
    later(1);
    expect(await tellKeepUps(ctx)).toEqual({ told: 1 });
    expect(await tellKeepUps(ctx)).toEqual({ told: 0 });
    later(70);
    await video(kofi, 'glints', { except: [ama.id] });
    await video(kofi, 'glints', { visibility: 'connected' });
    later(1);
    expect(await tellKeepUps(ctx)).toEqual({ told: 0 });
    await video(kofi);
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [kofi.id, ama.id, clock.toISOString()]);
    later(1);
    expect(await tellKeepUps(ctx)).toEqual({ told: 0 });
  });
  it('keeps the first new thing right away, then the rest in one round-up at 18:00 on her clock', async () => {
    const { ama, kofi } = await start();
    await keepUp(ama, kofi, {});
    later(1);
    await video(kofi, 'yarns');
    later(1);
    expect(await tellKeepUps(ctx)).toEqual({ told: 1 });
    expect((await call('GET', '/v1/notifications', ama.token)).json().items[0].why).toEqual({ because: 'first' });
    later(1);
    const second = await video(kofi, 'yarns', { card: true });
    later(1);
    expect(await tellKeepUps(ctx)).toEqual({ told: 0 });
    expect(await sendRoundUps(ctx)).toEqual({ sent: 0 });
    clock = new Date('2026-12-01T17:05:00.000Z');
    expect(await sendRoundUps(ctx)).toEqual({ sent: 1 });
    expect(await sendRoundUps(ctx)).toEqual({ sent: 0 });
    const n = (await notes(ama)).at(-1)!;
    expect(n.kind).toBe('keep-up-round-up');
    expect(n.link.news).toEqual([['video', second]]);
    const page = (await call('GET', `/v1/me/keep-up-news/${n.id}`, ama.token)).json();
    expect(page.groups).toMatchObject([{ person: { displayName: 'Kofi' }, things: [{ what: 'video', format: 'yarns', id: second }] }]);
    expect((await call('GET', `/v1/me/keep-up-news/${n.id}`, kofi.token)).statusCode).toBe(404);
    // The next day there is nothing new, so nothing comes.
    clock = new Date('2026-12-02T17:05:00.000Z');
    expect(await sendRoundUps(ctx)).toEqual({ sent: 0 });
  });
  it('respects Nothing, a pause, a holiday, quiet hours and someone away for a month', async () => {
    const { ama, kofi } = await start();
    await keepUp(ama, kofi, { level: 'nothing' });
    const set = (s: object) => db.query('UPDATE keep_up_settings SET setting = setting || $1::jsonb', [JSON.stringify(s)]);
    const go = async () => {
      later(61);
      await video(kofi);
      later(1);
      return (await tellKeepUps(ctx)).told;
    };
    expect(await go()).toBe(0);
    await set({ level: 'everything', pausedUntil: new Date(clock.getTime() + 86_400_000).toISOString() });
    expect(await go()).toBe(0);
    await set({ pausedUntil: null });
    await call('POST', '/v1/me/push/prefs', ama.token, { holidayDays: 7 });
    expect(await go()).toBe(0);
    await call('POST', '/v1/me/push/prefs', ama.token, { holidayDays: 0 });
    expect(await go()).toBe(1);
    // What comes in quiet hours doesn't ring; it is in the round-up when they end.
    await call('POST', '/v1/me/push/prefs', ama.token, { quiet: { from: 14, to: 19 } });
    expect(await go()).toBe(0);
    clock = new Date('2026-12-01T18:01:00.000Z');
    expect(await sendRoundUps(ctx)).toEqual({ sent: 1 });
    expect((await notes(ama)).at(-1)!.link.news).toHaveLength(2);
    await call('POST', '/v1/me/push/prefs', ama.token, { quiet: null });
    await db.query('UPDATE users SET push_seen_at = $2 WHERE id = $1', [ama.id, new Date(clock.getTime() - 31 * 86_400_000).toISOString()]);
    expect(await go()).toBe(0);
  });
  it('goes only where Keep up settings say: in YuhShi, as an alert, or both', async () => {
    const { ama, kofi } = await start();
    await on(ama, browser('one'));
    await keepUp(ama, kofi, { where: ['app'] });
    later(1);
    await video(kofi);
    later(1);
    await tellKeepUps(ctx);
    await sendAlerts(ctx);
    expect(calls).toHaveLength(0);
    await db.query("UPDATE keep_up_settings SET setting = setting || '{\"where\":[\"phone\"]}'::jsonb");
    later(61);
    await video(kofi);
    later(1);
    await tellKeepUps(ctx);
    await sendAlerts(ctx);
    expect(calls).toHaveLength(1);
    expect((await call('GET', '/v1/notifications', ama.token)).json().unread).toBe(0);
  });
});

describe('buttons on alerts, why a notice came, and the sounds', () => {
  type Item = { id: string; kind: string; several?: boolean; actions: string[]; why: { because: string; what?: string } | null; remindAt: string | null; unread: boolean };
  const items = async (w: Who): Promise<Item[]> => (await call('GET', '/v1/notifications', w.token)).json().items;
  const act = (w: Who, id: string, action: string, lang = 'en') => call('POST', `/v1/notifications/${id}/act`, w.token, { action, lang });
  const live = async (host: Who, id: string) => {
    await db.query("INSERT INTO pub_streams (id, host_id, audience, except_ids, invited_ids, keep_replay, started_at, counted_at) VALUES ($3, $1, 'everyone', '{}', '{}', false, $2, $2)", [host.id, clock.toISOString(), id]);
  };
  const told = (to: Who, host: Who, id: string) => notify(db, { userId: to.id, kind: 'pub-live', subject: id, actorId: host.id, link: { pubId: id }, now: clock });

  const undo = (w: Who, id: string) => call('POST', `/v1/notifications/${id}/undo`, w.token, { lang: 'en' });
  const settings = () => db.query<{ setting: { kinds: Record<string, string>; pausedUntil: string | null } }>('SELECT setting FROM keep_up_settings');
  const inLater = () => db.query('SELECT video_id FROM saved_list_items');
  async function glint(ama: Who, kofi: Who, setting?: object) {
    await tellKeepUps(ctx);
    await keepUp(ama, kofi, setting);
    later(1);
    await video(kofi);
    later(1);
    await tellKeepUps(ctx);
    return (await items(ama))[0]! as Item & { fewer: boolean };
  }
  it('Undo puts back what a button did, once, for its own reader and only for a few seconds', async () => {
    const [ama, kofi] = [await person('ama', 'Ama'), await person('kofi', 'Kofi')];
    const n = await glint(ama, kofi, {});
    expect((await act(ama, n.id, 'watch-later')).json()).toMatchObject({ undo: 10 });
    expect((await undo(kofi, n.id)).statusCode).toBe(409);
    expect((await undo(ama, n.id)).json()).toEqual({ ok: true, said: 'Put back as it was' });
    expect([await inLater(), (await items(ama))[0]!.unread]).toEqual([[], true]);
    expect((await undo(ama, n.id)).statusCode).toBe(409);
    // A video that was there before stays.
    await act(ama, n.id, 'watch-later');
    await act(ama, n.id, 'watch-later');
    await undo(ama, n.id);
    expect(await inLater()).toHaveLength(1);
    // A pause: the setting is as it was. A reminder: gone.
    const before = (await settings())[0]!.setting;
    await act(ama, n.id, 'pause');
    expect((await settings())[0]!.setting.pausedUntil).toBeTruthy();
    await undo(ama, n.id);
    expect((await settings())[0]!.setting).toEqual(before);
    await act(ama, n.id, 'remind-1h');
    await undo(ama, n.id);
    expect((await items(ama))[0]!.remindAt).toBeNull();
    // Changed again since: that stays.
    await act(ama, n.id, 'pause');
    await db.query("UPDATE keep_up_settings SET setting = setting || '{\"level\": \"nothing\"}'");
    await undo(ama, n.id);
    expect((await settings())[0]!.setting).toMatchObject({ level: 'nothing' });
    await act(ama, n.id, 'remind-1h');
    later(1);
    expect((await undo(ama, n.id)).statusCode).toBe(409);
    expect((await items(ama))[0]!.remindAt).toBeTruthy();
  });
  it('Fewer like this: one kind from one person a step less, then every step, and Undo where nothing was set', async () => {
    const [ama, kofi] = [await person('ama', 'Ama'), await person('kofi', 'Kofi')];
    const n = await glint(ama, kofi, {});
    await db.query('DELETE FROM keep_up_settings');
    expect(n.fewer).toBe(true);
    expect((await act(ama, n.id, 'fewer')).json()).toMatchObject({ undo: 10, said: expect.stringMatching(/YuhGlints.*once a day/) });
    expect((await settings())[0]!.setting.kinds.glints).toBe('daily');
    await undo(ama, n.id);
    expect(await settings()).toEqual([]);
    for (const step of ['daily', 'weekly', 'off']) {
      await act(ama, n.id, 'fewer');
      expect((await settings())[0]!.setting.kinds.glints).toBe(step);
    }
    expect((await act(ama, n.id, 'fewer')).statusCode).toBe(409);
    expect(((await items(ama))[0] as Item & { fewer: boolean }).fewer).toBe(false);
  });
  it('Fewer like this for any other kind: it stays in the list without an alert, and safety and orders never do', async () => {
    const [ama, kofi] = [await person('ama', 'Ama'), await person('kofi', 'Kofi')];
    const b = browser('one');
    await on(ama, b);
    const send = async (kind: string, subject: string) => {
      await notify(db, { userId: ama.id, kind: kind as never, subject, actorId: kind === 'reply' ? kofi.id : null, now: clock });
      await sendAlerts(ctx);
      return ((await items(ama)) as (Item & { fewer: boolean })[]).find((i) => i.kind === kind)!;
    };
    const one = await send('reply', 'a');
    expect((await act(ama, one.id, 'fewer')).json().said).toMatch(/in YuhShi only/);
    const was = calls.length;
    const two = await send('reply', 'b');
    expect([calls.length - was, two.unread, two.fewer]).toEqual([0, true, false]);
    // Another kind still alerts; Undo brings this one back.
    await send('stamp', 'c');
    expect(calls.length - was).toBe(1);
    await undo(ama, one.id);
    await send('reply', 'd');
    expect(calls.length - was).toBe(2);
    const safe = await send('new-sign-in', 'e');
    expect(safe.fewer).toBe(false);
    expect((await act(ama, safe.id, 'fewer')).statusCode).toBe(409);
  });

  it('a new YuhGlint: Save to Watch later and Pause, each done without opening YuhShi, by its own reader only', async () => {
    const [ama, kofi] = [await person('ama', 'Ama'), await person('kofi', 'Kofi')];
    const b = browser('one');
    await on(ama, b);
    await tellKeepUps(ctx);
    await keepUp(ama, kofi, { liveThroughQuiet: true });
    later(1);
    const v = await video(kofi);
    later(1);
    await tellKeepUps(ctx);
    await sendAlerts(ctx);
    const a = b.read(calls[0]!.body) as unknown as { id: string; actions: { id: string; title: string }[]; silent?: boolean };
    expect(a.actions).toEqual([{ id: 'watch-later', title: 'Save to Watch later' }, { id: 'pause', title: 'Pause Kofi for a day' }, { id: 'remind-1h', title: 'Remind me in 1 hour' }]);
    expect(a.silent).toBeUndefined();
    const n = (await items(ama))[0]!;
    expect(n).toMatchObject({ id: a.id, actions: ['watch-later', 'pause', 'remind-1h'], why: { because: 'choice', what: 'glints' }, unread: true });
    expect((await act(kofi, a.id, 'watch-later')).statusCode).toBe(404);
    expect((await act(ama, a.id, 'watch-later')).json()).toMatchObject({ ok: true, said: 'Saved to Watch later' });
    expect(await db.query("SELECT i.video_id FROM saved_list_items i JOIN saved_lists l ON l.id = i.list_id WHERE l.owner_id = $1 AND l.kind = 'later'", [ama.id])).toEqual([{ video_id: v }]);
    expect((await act(ama, a.id, 'pause')).json().said).toContain('Kofi');
    const s = (await db.query<{ setting: { pausedUntil: string; liveThroughQuiet: boolean } }>('SELECT setting FROM keep_up_settings'))[0]!.setting;
    expect(s).toMatchObject({ pausedUntil: new Date(clock.getTime() + DAY).toISOString(), liveThroughQuiet: true });
    expect((await items(ama))[0]!.unread).toBe(false);
    expect((await act(ama, a.id, 'join')).statusCode).toBe(409);
    expect((await act(ama, a.id, 'delete')).statusCode).toBe(409);
    // With names off, no button names anyone.
    await call('POST', '/v1/me/push/prefs', ama.token, { names: false, sounds: false });
    await db.query("UPDATE keep_up_settings SET setting = setting || '{\"pausedUntil\": null}'::jsonb");
    later(70);
    await video(kofi);
    later(1);
    await tellKeepUps(ctx);
    await sendAlerts(ctx);
    const quiet = b.read(calls[1]!.body) as unknown as { actions: { title: string }[]; silent?: boolean };
    expect(quiet.actions.map((x) => x.title)).toContain('Pause for a day');
    expect(JSON.stringify(quiet)).not.toContain('Kofi');
    expect(quiet.silent).toBe(true);
    expect((await items(ama))[0]!.why).toEqual({ because: 'choice', what: 'glints' });
  });

  it('never keeps a YuhYarn for later, and offers no Pause for someone you don’t keep up with', async () => {
    const [ama, kofi] = [await person('ama', 'Ama'), await person('kofi', 'Kofi')];
    const y = await video(kofi, 'yarns');
    await notify(db, { userId: ama.id, kind: 'keep-up-new', subject: kofi.id, actorId: kofi.id, link: { news: [['video', y]] }, now: clock });
    await tell(ama, kofi);
    expect((await items(ama)).map((i) => i.actions)).toEqual(expect.arrayContaining([['remind-1h'], []]));
  });

  it('comes back after an hour as new, says so in quiet hours, and not at all once the Live has ended', async () => {
    const [ama, kofi] = [await person('ama', 'Ama'), await person('kofi', 'Kofi')];
    await on(ama, browser('one'));
    await call('POST', '/v1/me/push/here', ama.token, { zone: 'Africa/Douala' });
    await keepUp(ama, kofi, {});
    await live(kofi, 'pub_1');
    await told(ama, kofi, 'pub_1');
    await sendAlerts(ctx);
    const n = (await items(ama))[0]!;
    expect(n.actions).toEqual(['join', 'remind-1h', 'pause']);
    // 10:00 UTC is 11:00 in Douala, so an hour later is 12:00 there.
    expect((await act(ama, n.id, 'remind-1h')).json().said).toMatch(/12:00/);
    expect((await items(ama))[0]!).toMatchObject({ unread: false, remindAt: new Date(clock.getTime() + 3600_000).toISOString() });
    later(59);
    expect(await sendReminders(ctx)).toEqual({ back: 0 });
    later(1);
    expect(await sendReminders(ctx)).toEqual({ back: 1 });
    expect(await sendReminders(ctx)).toEqual({ back: 0 });
    await sendAlerts(ctx);
    expect(calls).toHaveLength(2);
    expect((await items(ama))[0]!).toMatchObject({ unread: true, remindAt: null, id: n.id });
    await call('POST', '/v1/me/push/prefs', ama.token, { quiet: { from: 13, to: 15 } });
    expect((await act(ama, n.id, 'remind-1h')).json().said).toContain('Quiet hours');
    await db.query('UPDATE pub_streams SET ended_at = $1', [clock.toISOString()]);
    expect((await act(ama, n.id, 'remind-1h')).statusCode).toBe(409);
    later(60);
    expect(await sendReminders(ctx)).toEqual({ back: 0 });
    expect(await items(ama)).toEqual([]);
  });

  it('a reminder never holds back something new from the same person', async () => {
    const [ama, kofi] = [await person('ama', 'Ama'), await person('kofi', 'Kofi')];
    await tellKeepUps(ctx);
    await keepUp(ama, kofi, {});
    later(1);
    await video(kofi);
    later(1);
    expect(await tellKeepUps(ctx)).toEqual({ told: 1 });
    await act(ama, (await items(ama))[0]!.id, 'remind-1h');
    later(60);
    await sendReminders(ctx);
    later(1);
    await video(kofi);
    later(1);
    expect(await tellKeepUps(ctx)).toEqual({ told: 1 });
    expect((await notes(ama)).filter((n) => n.kind === 'keep-up-new')).toHaveLength(2);
  });

  it('several Keep ups Live at once are one alert and one line, never how many', async () => {
    const [ama, kofi, efua] = [await person('ama', 'Ama'), await person('kofi', 'Kofi'), await person('efua', 'Efua')];
    const b = browser('one');
    await on(ama, b);
    for (const p of [kofi, efua]) await keepUp(ama, p, {});
    await live(kofi, 'pub_1');
    await told(ama, kofi, 'pub_1');
    await sendAlerts(ctx);
    expect(b.read(calls[0]!.body)).toMatchObject({ tag: 'pub-live', title: 'Kofi is live on YuhPub' });
    later(5);
    await live(efua, 'pub_2');
    await told(ama, efua, 'pub_2');
    await sendAlerts(ctx);
    expect(calls).toHaveLength(2);
    // The same place on the screen, so it takes over from the first.
    expect(b.read(calls[1]!.body)).toMatchObject({ tag: 'pub-live', title: 'Some of your keep ups are live', url: '/notifications?open=live' });
    const list = await items(ama);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: 'live', several: true, unread: true, actions: [] });
    await call('POST', '/v1/notifications/read', ama.token, { subject: 'live' });
    expect((await items(ama))[0]!.unread).toBe(false);
    // One of them ends: the other is an ordinary line again.
    await db.query("UPDATE pub_streams SET ended_at = $1 WHERE id = 'pub_1'", [clock.toISOString()]);
    expect((await items(ama)).filter((i) => i.several)).toEqual([]);
  });

  it('says which setting sent a Live, or that it was an invitation', async () => {
    const [ama, kofi, efua] = [await person('ama', 'Ama'), await person('kofi', 'Kofi'), await person('efua', 'Efua')];
    await keepUp(ama, kofi, { level: 'live-only' });
    await live(kofi, 'pub_1');
    await told(ama, kofi, 'pub_1');
    expect((await items(ama))[0]!.why).toEqual({ because: 'live-only', what: 'live' });
    await db.query('UPDATE pub_streams SET ended_at = $1', [clock.toISOString()]);
    await live(efua, 'pub_2');
    await told(ama, efua, 'pub_2');
    expect((await items(ama))[0]!).toMatchObject({ why: { because: 'invited' }, actions: ['join', 'remind-1h'] });
  });

  it('gives each kind its own sound, and a person’s own only when their Live comes through quiet hours', async () => {
    expect([soundOf('pub-live'), soundOf('keep-up-new'), soundOf('keep-up-new', true), soundOf('event-reminder'), soundOf('chat')]).toEqual(['live', 'video', 'event', 'event', 'message']);
    // Every set of buttons an alert can have is one the phones prepared, with a name iPhones accept.
    const names = actionSets().map(actionSet);
    expect(names).toContain(actionSet(['watch-later', 'remind-1h']));
    expect(new Set(names).size).toBe(names.length);
    expect(names.every((n) => /^[a-z0-9_]+$/.test(n))).toBe(true);
  });
});

describe('every Keep up in one place', () => {
  const begin = async () => {
    const [ama, kofi] = [await person('ama', 'Ama'), await person('kofi', 'Kofi')];
    await call('POST', '/v1/me/push/here', ama.token, { zone: 'Africa/Douala' });
    await tellKeepUps(ctx);
    later(1);
    return { ama, kofi };
  };
  const post = async (who: Who, format = 'glints') => {
    later(61);
    await video(who, format);
    later(1);
    return (await tellKeepUps(ctx)).told;
  };
  it('your own start counts for someone never set, a new thing and a Live alike', async () => {
    const { ama, kofi } = await begin();
    await call('POST', '/v1/me/push/prefs', ama.token, { start: 'nothing' });
    await keepUp(ama, kofi);
    expect(await post(kofi)).toBe(0);
    expect(await notify(db, { userId: ama.id, kind: 'pub-live', subject: 'pub_1', actorId: kofi.id, link: { pubId: 'pub_1' }, now: clock })).toBe(false);
    await call('POST', '/v1/me/push/prefs', ama.token, { start: 'everything' });
    expect(await post(kofi, 'yarns')).toBe(1);
    expect((await call('GET', '/v1/notifications', ama.token)).json().items[0].why).toMatchObject({ because: 'everything', what: 'yarns' });
  });
  it('Data Saver turns right away into the round-up only for who chose that, and nothing is lost', async () => {
    const { ama, kofi } = await begin();
    await keepUp(ama, kofi, {});
    await call('POST', '/v1/me/push/here', ama.token, { saver: true });
    expect(await post(kofi)).toBe(1);
    await call('POST', '/v1/me/push/prefs', ama.token, { saverRoundUps: true });
    expect(await post(kofi)).toBe(0);
    clock = new Date('2026-12-01T17:05:00.000Z');
    expect(await sendRoundUps(ctx)).toEqual({ sent: 1 });
    expect((await notes(ama)).at(-1)!.link.news).toHaveLength(1);
    await call('POST', '/v1/me/push/here', ama.token, { saver: false });
    expect(await post(kofi)).toBe(1);
  });
  it('suggests making someone quieter once a month at most, never for someone opened, quiet or new', async () => {
    const { ama, kofi } = await begin();
    const efua = await person('efua', 'Efua');
    const ask = async () => (await call('GET', '/v1/me/keep-ups/quieter', ama.token)).json().person?.displayName ?? null;
    await keepUp(ama, kofi, {});
    await keepUp(ama, efua, {});
    await db.query("UPDATE sessions SET expires_at = '2028-01-01'");
    for (let i = 0; i < 4; i++) { await post(kofi); await post(efua); }
    expect(await ask()).toBeNull();
    clock = new Date(clock.getTime() + 61 * DAY);
    await call('POST', '/v1/me/push/here', ama.token, {});
    for (let i = 0; i < 4; i++) { await post(kofi); await post(efua); }
    await call('POST', '/v1/notifications/read', ama.token, { subject: efua.id });
    // Asked again the same week it is the same person; answered, nothing more for a month.
    expect([await ask(), await ask()]).toEqual(['Kofi', 'Kofi']);
    await call('POST', '/v1/me/keep-ups/quieter', ama.token, {});
    expect(await ask()).toBeNull();
    clock = new Date(clock.getTime() + 31 * DAY);
    await call('POST', '/v1/me/push/here', ama.token, {});
    await post(kofi);
    expect(await ask()).toBe('Kofi');
    await db.query("UPDATE keep_up_settings SET setting = setting || '{\"level\": \"nothing\"}'::jsonb");
    await db.query('UPDATE users SET push_quieter = NULL');
    expect(await ask()).toBeNull();
  });
  it('an important Live reaches who hears of Live in a round-up, once a week, never Nothing, a pause or Live not chosen', async () => {
    const { kofi } = await begin();
    const live = async (id: string) => {
      await db.query("INSERT INTO pub_streams (id, host_id, audience, except_ids, invited_ids, keep_replay, started_at, counted_at) VALUES ($3, $1, 'everyone', '{}', '{}', false, $2, $2)", [kofi.id, clock.toISOString(), id]);
      return markImportant(db, kofi.id, id, clock);
    };
    const kinds = newKeepUp('person').kinds;
    const who = [['daily', { kinds: { ...kinds, live: 'daily' } }], ['off', { kinds: { ...kinds, live: 'off' } }], ['nothing', { level: 'nothing' }], ['paused', { pausedUntil: '2027-01-01T00:00:00.000Z' }]] as const;
    expect(await live('pub_1')).toBe(true);
    const got: Record<string, boolean[]> = {};
    for (const [name, setting] of who) {
      const p = await person(name, name);
      await keepUp(p, kofi, setting);
      const send = (important: boolean) => notify(db, { userId: p.id, kind: 'pub-live', subject: 'pub_1', actorId: kofi.id, link: { pubId: 'pub_1' }, important, now: clock });
      got[name] = [await send(false), await send(true)];
      if (name === 'daily') expect((await call('GET', '/v1/notifications', p.token)).json().items[0].why.because).toBe('important');
    }
    expect(got).toEqual({ daily: [false, true], off: [false, false], nothing: [false, false], paused: [false, false] });
    later(60);
    expect(await live('pub_2')).toBe(false);
    expect((await call('GET', '/v1/me/important-live', kofi.token)).json().from).toBe('2026-12-08T10:01:00.000Z');
    clock = new Date('2026-12-08T10:02:00.000Z');
    expect(await importantFrom(db, kofi.id, clock)).toBeNull();
  });
  it('a list made public is news once it holds something to watch; the round-up’s videos can be kept ready', async () => {
    const { ama, kofi } = await begin();
    await keepUp(ama, kofi, {});
    const v = await video(kofi, 'glints');
    later(1);
    await tellKeepUps(ctx);
    const list = async (id: string, items: string[]) => {
      await db.query("INSERT INTO saved_lists (id, owner_id, kind, name, visibility, created_at, updated_at) VALUES ($1, $2, 'own', $1, 'private', $3, $3)", [id, kofi.id, clock.toISOString()]);
      for (const x of items) await db.query('INSERT INTO saved_list_items (list_id, video_id, at) VALUES ($1, $2, $3)', [id, x, clock.toISOString()]);
      later(1);
      await db.query("UPDATE saved_lists SET visibility = 'public', updated_at = $2 WHERE id = $1", [id, clock.toISOString()]);
    };
    await list('Harvest songs', [v]);
    await list('Empty', []);
    await call('POST', '/v1/me/push/prefs', ama.token, { quiet: { from: 11, to: 17 } });
    later(5);
    const second = await video(kofi, 'glints');
    const hidden = await video(kofi, 'glints', { except: [ama.id] });
    later(1);
    await tellKeepUps(ctx);
    // Before it comes, the next round-up's videos are known to the person's own device only.
    expect((await call('GET', '/v1/me/keep-ups/ready', ama.token)).json().items.map((i: { id: string }) => i.id)).toEqual([second]);
    clock = new Date('2026-12-01T17:05:00.000Z');
    expect(await sendRoundUps(ctx)).toEqual({ sent: 1 });
    const n = (await notes(ama)).at(-1)!;
    const things = (await call('GET', `/v1/me/keep-up-news/${n.id}`, ama.token)).json().groups[0].things;
    expect(things.map((t: { what: string; title: string }) => [t.what, t.title])).toEqual([['list', 'Harvest songs'], ['video', 'Harvest']]);
    expect(JSON.stringify(things)).not.toContain(hidden);
    expect((await call('GET', '/v1/me/keep-ups/ready', ama.token)).json().items.map((i: { id: string }) => i.id)).toEqual([second]);
    expect((await call('GET', '/v1/me/keep-ups/ready', kofi.token)).json().items).toEqual([]);
  });
});

describe('YuhEvent reminders, where a Live is from, and the calm week', () => {
  const HOUR = 3_600_000;
  const event = async (host: Who, hours: number, going: Who[], more: { record?: boolean; paid?: boolean } = {}) => {
    const id = newId('yuhEvent');
    await db.query("INSERT INTO yuh_events (id, host_id, title, topic, starts_at, minutes, audience, record, created_at, updated_at) VALUES ($1, $2, 'Drawing together', 'language', $3, 60, 'public', $4, $5, $5)", [id, host.id, new Date(clock.getTime() + hours * HOUR).toISOString(), more.record ?? false, clock.toISOString()]);
    for (const g of going) await db.query('INSERT INTO yuh_event_people (event_id, user_id, going_at, paid) VALUES ($1, $2, $3, $4)', [id, g.id, clock.toISOString(), more.paid ?? false]);
    return id;
  };
  const set = (w: Who, id: string, kinds: Record<string, string>) => call('POST', '/v1/me/push/prefs', w.token, {}).then(() => db.query("INSERT INTO keep_up_settings (user_id, target_kind, target_id, setting, updated_at) VALUES ($1, 'event', $2, $3, $4) ON CONFLICT (user_id, target_kind, target_id) DO UPDATE SET setting = $3", [w.id, id, JSON.stringify({ ...eventStart(), kinds: { ...eventStart().kinds, ...kinds } }), clock.toISOString()]));
  const about = (host: Who, to: Who, id: string, kind: string) => notify(db, { userId: to.id, kind: kind as never, subject: id, actorId: host.id, link: { eventId: id }, now: clock });

  it('each kind follows what was chosen for that event; an hour before only for who asked, once', async () => {
    const [ama, kofi, lin] = [await person('ama', 'Ama'), await person('kofi', 'Kofi'), await person('lin', 'Lin')];
    const id = await event(kofi, 1.5, [ama, lin]);
    await set(ama, id, { 'hour-before': 'now', starting: 'off', changes: 'off' });
    expect(await tellEvents(ctx)).toEqual({ told: 0 });
    later(35);
    expect(await tellEvents(ctx)).toEqual({ told: 1 });
    expect(await tellEvents(ctx)).toEqual({ told: 0 });
    expect((await call('GET', '/v1/notifications', ama.token)).json().items[0].why).toEqual({ because: 'event', what: 'hour-before' });
    expect(await notes(lin)).toHaveLength(0);
    expect(await about(kofi, ama, id, 'event-live')).toBe(false);
    expect(await about(kofi, lin, id, 'event-live')).toBe(true);
    expect(await about(kofi, ama, id, 'event-changed')).toBe(false);
    // With a ticket, a change is always told.
    await db.query('UPDATE yuh_event_people SET paid = true WHERE user_id = $1', [ama.id]);
    expect(await about(kofi, ama, id, 'event-changed')).toBe(true);
  });
  it('tells once that a shared recording is ready, to who was going and wants it, never across a block', async () => {
    const [ama, kofi, lin, sam] = [await person('ama', 'Ama'), await person('kofi', 'Kofi'), await person('lin', 'Lin'), await person('sam', 'Sam')];
    const id = await event(kofi, -2, [ama, lin, sam], { record: true });
    await set(lin, id, { recordings: 'off' });
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [kofi.id, sam.id, clock.toISOString()]);
    await db.query("UPDATE yuh_events SET recording_status = 'ready' WHERE id = $1", [id]);
    expect(await tellEvents(ctx)).toEqual({ told: 0 });
    await db.query('UPDATE yuh_events SET recording_shared = true WHERE id = $1', [id]);
    expect(await tellEvents(ctx)).toEqual({ told: 1 });
    expect(await tellEvents(ctx)).toEqual({ told: 0 });
    expect((await notes(ama)).map((n) => n.kind)).toEqual(['event-recording']);
    expect(await notes(lin)).toHaveLength(0);
    expect(await notes(sam)).toHaveLength(0);
  });
  it('says when an event starts in your own quiet hours, only to someone going', async () => {
    const [ama, kofi] = [await person('ama', 'Ama'), await person('kofi', 'Kofi')];
    const id = await event(kofi, 12, [ama], { record: true });
    await call('POST', '/v1/me/push/prefs', ama.token, { quiet: { from: 22, to: 7 } });
    await call('POST', '/v1/me/push/here', ama.token, { zone: 'Africa/Douala' });
    const facts = (await call('GET', `/v1/me/event-alerts/${id}`, ama.token)).json();
    expect(facts).toMatchObject({ title: 'Drawing together', recorded: true, quiet: true, ticket: false, keepsUp: false, host: { displayName: 'Kofi' } });
    await call('POST', '/v1/me/push/here', ama.token, { zone: 'America/New_York' });
    expect((await call('GET', `/v1/me/event-alerts/${id}`, ama.token)).json().quiet).toBe(false);
    expect((await call('GET', `/v1/me/event-alerts/${id}`, kofi.token)).statusCode).toBe(404);
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [kofi.id, ama.id, clock.toISOString()]);
    expect((await call('GET', `/v1/me/event-alerts/${id}`, ama.token)).statusCode).toBe(404);
  });
  it('a Live says where it is from only when the host chose a place', async () => {
    const [ama, kofi] = [await person('ama', 'Ama'), await person('kofi', 'Kofi')];
    await keepUp(ama, kofi, {});
    const b = browser('one');
    await on(ama, b);
    for (const [id, link] of [['pub_1', { pubId: 'pub_1' }], ['pub_2', { pubId: 'pub_2', country: 'CM' }]] as const) {
      await db.query("UPDATE pub_streams SET ended_at = $1 WHERE ended_at IS NULL", [clock.toISOString()]);
      await db.query("INSERT INTO pub_streams (id, host_id, audience, except_ids, invited_ids, keep_replay, started_at, counted_at) VALUES ($1, $2, 'public', '{}', '{}', false, $3, $3)", [id, kofi.id, clock.toISOString()]);
      await notify(db, { userId: ama.id, kind: 'pub-live', subject: id, actorId: kofi.id, link, now: clock });
      await sendAlerts(ctx);
      later(1);
    }
    const said = calls.map((c) => b.read(c.body).title);
    expect(said[0]).not.toContain('Cameroon');
    expect(said[1]).toBe('Kofi is live from Cameroon');
  });
  const sunday = async () => {
    const [ama, kofi, lin] = [await person('ama', 'Ama'), await person('kofi', 'Kofi'), await person('lin', 'Lin')];
    clock = new Date('2026-12-02T10:00:00.000Z');
    await keepUp(ama, kofi, {});
    await keepUp(ama, lin, { level: 'nothing' });
    for (const [t, who] of [['Basket weaving', kofi], ['Silent course', lin]] as const) await db.query("INSERT INTO learn_courses (id, code, teacher_id, title, subject, status, opened_at, created_at, updated_at) VALUES ($1, $1, $2, $3, 'language', 'open', $4, $4, $4)", [newId('course'), who.id, t, clock.toISOString()]);
    await db.query("INSERT INTO pub_streams (id, host_id, audience, except_ids, invited_ids, keep_replay, started_at, counted_at, ended_at) VALUES ('pub_1', $1, 'public', '{}', '{}', false, $2, $2, $2), ('pub_2', $1, 'public', '{}', '{}', false, $2, $2, $2)", [kofi.id, new Date(clock.getTime() + HOUR).toISOString()]);
    await db.query('INSERT INTO pub_people (stream_id, user_id, joined_at, seen_at, on_screen) VALUES ($1, $2, $3, $3, false)', ['pub_2', ama.id, clock.toISOString()]);
    const id = await event(kofi, 24 * 6, []);
    await call('POST', '/v1/me/push/here', ama.token, { zone: 'UTC' });
    return { ama, kofi, id };
  };
  it('the calm week comes on Sunday only when chosen: new courses, events coming up and Lives missed', async () => {
    const { ama, id } = await sunday();
    clock = new Date('2026-12-06T18:01:00.000Z');
    await sendRoundUps(ctx);
    expect((await notes(ama)).filter((n) => n.kind === 'keep-up-week')).toHaveLength(0);
    await db.query('UPDATE users SET push_round_up_at = NULL');
    expect((await call('POST', '/v1/me/push/prefs', ama.token, { week: 'app' })).json().prefs.week).toBe('app');
    await sendRoundUps(ctx);
    const n = (await notes(ama)).find((x) => x.kind === 'keep-up-week')!;
    expect(n.link.news!.map((x) => x[0]).sort()).toEqual(['course', 'event', 'missed']);
    expect(n.link.news).toContainEqual(['event', id]);
    expect(n.link.news).toContainEqual(['missed', 'pub_1']);
    const page = (await call('GET', `/v1/me/keep-up-news/${n.id}`, ama.token)).json();
    expect(page.groups).toHaveLength(1);
    expect(page.groups[0].things.map((t: { what: string }) => t.what).sort()).toEqual(['course', 'event', 'missed']);
    // The Monday after, nothing.
    clock = new Date('2026-12-07T18:01:00.000Z');
    await sendRoundUps(ctx);
    expect((await notes(ama)).filter((x) => x.kind === 'keep-up-week')).toHaveLength(1);
  });
  it('In YuhLetter means one email on Sunday and nothing before it; the calm week can go there too', async () => {
    const { ama, kofi } = await sunday();
    await db.query("UPDATE keep_up_settings SET setting = setting || $1::jsonb WHERE target_id = $2", [JSON.stringify({ where: ['letter'] }), kofi.id]);
    await video(kofi, 'glints');
    await video(kofi, 'yarns');
    await video(kofi, 'glints', { except: [ama.id] });
    await tellKeepUps(ctx);
    later(1);
    await tellKeepUps(ctx);
    clock = new Date('2026-12-04T18:01:00.000Z');
    await sendRoundUps(ctx);
    expect(await notes(ama)).toHaveLength(0);
    await call('POST', '/v1/me/push/prefs', ama.token, { week: 'letter' });
    clock = new Date('2026-12-06T18:01:00.000Z');
    await sendRoundUps(ctx);
    await sendRoundUps(ctx);
    const got = mail.outbox.filter((m) => m.subject === 'This week from your keep ups');
    expect(got).toHaveLength(1);
    expect(got[0]!.to).toBe(ama.email);
    expect(got[0]!.text.match(/Kofi: Harvest/g)).toHaveLength(1);
    expect(got[0]!.text).toContain('Kofi: Basket weaving, a new course');
    expect(got[0]!.text).not.toContain('Silent course');
    expect(await notes(ama)).toHaveLength(0);
  });
});
