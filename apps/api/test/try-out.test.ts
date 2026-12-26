/** NOTICE 41: the last week, to try the choices on before they are switched on. */
import { words } from '@yuhshi/i18n';
import { pushPrefs, tryOut } from '@yuhshi/registers/push';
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


type Week = { zone: string | null; items: { id: string; kind: string; title: string; at: string; chosen: boolean }[] };
const week = async (w: Who, lang = 'en') => (await call('GET', `/v1/me/push/last-week?lang=${lang}`, w.token)).json() as Week;
const say = (to: Who, from: Who | null, kind: string, subject: string) => notify(db, { userId: to.id, kind: kind as never, subject, actorId: from?.id ?? null, now: clock });

describe('try it before you switch it on', () => {
  it('is the person’s own last week, as alerts say it, without anything older, private or changed', async () => {
    const [ama, kofi] = [await person('ama', 'Ama'), await person('kofi', 'Kofi')];
    await say(ama, kofi, 'chat', 'old');
    later(8 * 24 * 60);
    await say(ama, kofi, 'chat', 'c1');
    await say(ama, null, 'order-moved', 'o1');
    const before = await db.query('SELECT * FROM notifications ORDER BY id');
    const seen = await week(ama);
    expect(seen.items.map((i) => i.title).sort()).toEqual(['Kofi wrote to you in YuhChat', 'Something new in YuhShi']);
    expect((await week(ama, 'ar')).items.map((i) => i.title).join()).toContain('Kofi');
    expect((await week(kofi)).items).toEqual([]);
    expect((await call('GET', '/v1/me/push/last-week')).statusCode).toBe(401);
    // Looking changes nothing: nothing is marked, sent or kept.
    expect(await db.query('SELECT * FROM notifications ORDER BY id')).toEqual(before);
    expect(calls).toEqual([]);
  });
  it('leaves out what never was an alert, and people blocked or not to be reminded of', async () => {
    const [ama, kofi, efe] = [await person('ama', 'Ama'), await person('kofi', 'Kofi'), await person('efe', 'Efe')];
    await say(ama, kofi, 'chat', 'c1');
    await say(ama, efe, 'chat', 'c2');
    await say(ama, null, 'stamp', 's1');
    await db.query("UPDATE notifications SET push = 'none' WHERE subject = 's1'");
    await db.query('INSERT INTO kind_pauses (user_id, person_id, at) VALUES ($1, $2, $3)', [ama.id, kofi.id, clock.toISOString()]);
    expect((await week(ama)).items.map((i) => i.title)).toEqual(['Efe wrote to you in YuhChat']);
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [efe.id, ama.id, clock.toISOString()]);
    expect((await week(ama)).items).toEqual([]);
  });
  it('says the same as the real alerts did', async () => {
    const [ama, kofi] = [await person('ama', 'Ama'), await person('kofi', 'Kofi')];
    const b = browser('one');
    await on(ama, b);
    await call('POST', '/v1/me/push/here', ama.token, { zone: 'Africa/Douala', lang: 'en' });
    const prefs = { quiet: { from: 22, to: 7 }, mode: 'important' };
    await call('POST', '/v1/me/push/prefs', ama.token, prefs);
    const kinds = ['chat', 'stamp', 'missed-call', 'chat', 'new-sign-in'];
    for (let i = 0; i < 60; i++) {
      await say(ama, kinds[i % 5] === 'stamp' || kinds[i % 5] === 'new-sign-in' ? null : kofi, kinds[i % 5]!, `x${i}`);
      await sendAlerts(ctx);
      // A day and a half, a few in the same minutes too.
      later(i % 30 < 18 ? 0.25 : 60);
    }
    const real = (await db.query<{ id: string; rang: boolean }>('SELECT id, alerted_at IS NOT NULL AS rang FROM notifications')).map((r) => [r.id, r.rang] as const);
    const w = await week(ama);
    const tried = tryOut(w.items, pushPrefs(prefs), w.zone);
    expect(Object.fromEntries([...tried].map(([id, e]) => [id, e === 'comes']))).toEqual(Object.fromEntries(real));
    expect(new Set(tried.values())).toEqual(new Set(['comes', 'quiet', 'mode', 'much']));
  });
});
