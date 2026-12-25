/** Pause kindly, discreet devices and very much at once (registers/notice.v1.json pauseKindly, discreet, storm). */
import { createDecipheriv, createECDH, createHmac } from 'node:crypto';
import { newKeepUp } from '@yuhshi/registers/keepup';
import { notify } from '../src/modules/notifications';
import { notice } from '@yuhshi/registers/notice';
import { sendAlerts } from '../src/modules/push';
import { sendRings } from '../src/modules/ring';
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


const video = (id: string, by: Who, format: string, width = 720) =>
  db.query("INSERT INTO video_posts (id, owner_id, format, status, visibility, comments, title, seconds, width, height, copies, created_at, posted_at) VALUES ($1, $2, $3, 'posted', 'everyone', 'everyone', 'Weaving', 20, $4, 1280, $5, $6, $6)", [id, by.id, format, width, JSON.stringify({ main: { key: id, type: 'video/mp4', bytes: 3, width, height: 1280 } }), clock.toISOString()]);
const pause = (w: Who, other: Who, value = true) => call('POST', '/v1/me/kind-pauses', w.token, { person: other.id, on: value });
const many = async (to: Who, from: Who, n: number, kind = 'chat', start = 0) => {
  for (let i = start; i < start + n; i++) await notify(db, { userId: to.id, kind: kind as never, subject: `${kind}-${i}`, actorId: from.id, link: {}, now: clock });
};

describe('Pause kindly', () => {
  it('stops what reminds of someone, keeps what they write themselves, tells nobody, and gives it all back', async () => {
    const [ama, kofi, efua] = [await person('ama', 'Ama'), await person('kofi', 'Kofi'), await person('efua', 'Efua')];
    await both(ama, kofi);
    await both(ama, efua);
    await tell(ama, kofi, 'keep-up-new');
    await video('vid_K1', kofi, 'glints');
    await video('vid_E1', efua, 'glints');
    await video('vid_K2', kofi, 'yarns');
    const seen = async () => {
      const set = (await call('GET', '/v1/videos/sets?format=glints&kind=fresh', ama.token)).json() as { set: { items: { id: string }[] } };
      const yarns = JSON.stringify((await call('GET', '/v1/yarns', ama.token)).json());
      const notes = (await call('GET', '/v1/notifications', ama.token)).json() as { items: { kind: string }[] };
      return { glints: set.set.items.map((i) => i.id).sort(), yarn: yarns.includes('vid_K2'), kinds: notes.items.map((i) => i.kind).sort() };
    };
    expect(await seen()).toEqual({ glints: ['vid_E1', 'vid_K1'], yarn: true, kinds: ['keep-up-new'] });

    const r = (await pause(ama, kofi)).json() as { paused: { userId: string }[]; known: { userId: string }[] };
    expect(r.paused.map((p) => p.userId)).toEqual([kofi.id]);
    expect(r.known.map((p) => p.userId)).toEqual([efua.id]);
    expect(await tell(ama, kofi, 'pub-live', { pubId: 'pub_1' })).toBe(false);
    expect(await tell(ama, kofi, 'chat')).toBe(true);
    expect(await seen()).toEqual({ glints: ['vid_E1'], yarn: false, kinds: ['chat'] });
    // Opened by themselves, their videos are there.
    expect(JSON.stringify((await call('GET', `/v1/videos/sets?format=glints&kind=from&creator=${kofi.id}`, ama.token)).json())).toContain('vid_K1');
    // The other person sees and hears nothing of it.
    expect((await db.query('SELECT 1 FROM notifications WHERE user_id = $1', [kofi.id])).length).toBe(0);
    expect(JSON.stringify((await call('GET', '/v1/me/kind-pauses', kofi.token)).json())).not.toContain('"paused":[{');

    await pause(ama, kofi, false);
    expect(await seen()).toEqual({ glints: ['vid_E1', 'vid_K1'], yarn: true, kinds: ['chat', 'keep-up-new'] });
  });
  it('stops a reminder already on its way, and takes only a real person', async () => {
    const [ama, kofi] = [await person('ama', 'Ama'), await person('kofi', 'Kofi')];
    const phone = browser('one');
    await on(ama, phone);
    await tell(ama, kofi, 'invite-joined');
    await pause(ama, kofi);
    await sendAlerts(ctx);
    expect(reads(phone)).toEqual([]);
    expect((await pause(ama, ama)).statusCode).toBe(422);
    expect((await call('POST', '/v1/me/kind-pauses', ama.token, { person: 'usr_nobody' })).statusCode).toBe(422);
  });
});

describe('a discreet device', () => {
  it('names neither YuhShi nor a person, without buttons; a call rings as a call; other devices stay as they are', async () => {
    const [ama, kofi] = [await person('ama', 'Ama'), await person('kofi', 'Kofi')];
    await both(ama, kofi);
    const [shared, own_] = [browser('one'), browser('two')];
    const again = await signIn(ama.email);
    await on(ama, shared);
    await on(again, own_);
    expect((await call('POST', '/v1/me/push/discreet', ama.token, { on: true })).json()).toEqual({ ok: true, on: true });
    await tell(ama, kofi);
    await sendAlerts(ctx);
    const [a] = reads(shared) as unknown as { title: string; plain?: boolean; actions?: unknown }[];
    expect(a).toMatchObject({ title: 'Something new', plain: true });
    expect(a!.actions).toBeUndefined();
    expect(reads(own_)[0]!.title).toContain('Kofi');
    await ring(kofi, ama);
    await sendRings(ctx);
    expect(reads(shared).at(-1)).toMatchObject({ title: 'A call', ring: 'on', actions: [{ id: 'answer' }, { id: 'decline' }] });
    // The address told again keeps the choice.
    await on(ama, shared);
    await call('POST', '/v1/me/push/test', ama.token, {});
    expect(reads(shared).at(-1)!.title).toBe('Something new');
    for (const m of reads(shared)) expect(m.title).not.toMatch(/YuhShi|Yuh|Kofi/);
  });
});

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
