/** Very much at once (registers/notice.v1.json storm), and pairing that leaves out people someone isn’t reminded of. */
import { createDecipheriv, createECDH, createHmac } from 'node:crypto';
import { notify } from '../src/modules/notifications';
import { notice } from '@yuhshi/registers/notice';
import { sendAlerts } from '../src/modules/push';
import { pairExchanges } from '../src/modules/exchanges';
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


const reads = (b: ReturnType<typeof browser>) => calls.filter((c) => c.url === b.address).map((c) => ({ ...b.read(c.body), headers: c.headers }));


const many = async (to: Who, from: Who, n: number, kind = 'chat', start = 0) => {
  for (let i = start; i < start + n; i++) await notify(db, { userId: to.id, kind: kind as never, subject: `${kind}-${i}`, actorId: from.id, link: {}, now: clock });
};

describe('very much at once', () => {
  it('is one line without a number, then quiet for a while; safety still comes alone and first', async () => {
    const [ama, kofi] = [await person('ama', 'Ama'), await person('kofi', 'Kofi')];
    const phone = browser('one');
    await on(ama, phone);
    await many(ama, kofi, notice.storm.from + 4);
    await notify(db, { userId: ama.id, kind: 'market-harmful' as never, subject: 'file-1', link: {}, now: clock });
    await sendAlerts(ctx);
    const got = reads(phone);
    expect(got.map((m) => m.id === 'storm')).toEqual([false, true]);
    expect(got[1]!.title).toBe('A lot is new. It’s all in Notifications.');
    expect(got[1]!.title).not.toMatch(/\d/);
    later(5);
    await many(ama, kofi, 2, 'reply');
    await sendAlerts(ctx);
    expect(reads(phone)).toHaveLength(2);
    expect((await call('GET', '/v1/me/push/health', ama.token)).json()).toMatchObject({ storm: true });
    // Everything is in the list.
    expect(((await call('GET', '/v1/notifications', ama.token)).json() as { items: unknown[] }).items).toHaveLength(notice.storm.from + 7);
    later(notice.storm.calmMinutes);
    await many(ama, kofi, 1, 'mention');
    await sendAlerts(ctx);
    expect(reads(phone)).toHaveLength(3);
    expect(reads(phone)[2]!.title).toContain('Kofi');
  });
  it('leaves an ordinary few as they are', async () => {
    const [ama, kofi] = [await person('ama', 'Ama'), await person('kofi', 'Kofi')];
    const phone = browser('one');
    await on(ama, phone);
    await many(ama, kofi, notice.storm.from - 1);
    await sendAlerts(ctx);
    expect(reads(phone)).toHaveLength(notice.storm.from - 1);
  });
});

describe('people someone isn’t reminded of', () => {
  it('are never met again by chance in a YuhShi, whichever of the two chose it', async () => {
    const [ama, kofi] = [await person('ama', 'Ama'), await person('kofi', 'Kofi')];
    const wait = async (w: Who, country: string, n: number) => {
      await db.query('UPDATE users SET country = $2, languages = $3 WHERE id = $1', [w.id, country, ['en']]);
      await db.query("INSERT INTO exchanges (id, asker_id, status, length, matching, created_at, due_at, prompt) VALUES ($1, $2, 'matching', 'standard', 'different', $3, $4, 'food')", [`xch_${n}`, w.id, clock.toISOString(), new Date(clock.getTime() + 86_400_000).toISOString()]);
    };
    await wait(ama, 'NG', 1);
    await wait(kofi, 'GH', 2);
    await db.query('INSERT INTO kind_pauses (user_id, person_id, at) VALUES ($1, $2, $3)', [kofi.id, ama.id, clock.toISOString()]);
    expect(await pairExchanges(ctx)).toEqual({ paired: 0 });
    await db.query('DELETE FROM kind_pauses');
    expect(await pairExchanges(ctx)).toEqual({ paired: 1 });
  });
});
