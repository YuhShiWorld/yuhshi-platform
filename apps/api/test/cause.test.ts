/** NOTICE 96: one cause, one line, never one for each thing, and once more when it works again. */
import { words } from '@yuhshi/i18n';
import { isStatusPart } from '@yuhshi/registers/status';
import { tellWorksAgain, touched } from '../src/cause';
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

const down = (part: string, on = true) => db.query("INSERT INTO status_now (part, state, since, seen_at) VALUES ($1, $2, $3, $3) ON CONFLICT (part) DO UPDATE SET state = $2, since = $3", [part, on ? 'trouble' : 'works', clock.toISOString()]);
const say = (to: Who, kind: string, subject: string, from?: Who) => notify(db, { userId: to.id, kind: kind as never, subject, actorId: from?.id ?? null, now: clock });
const list = async (w: Who) => (await call('GET', '/v1/notifications', w.token)).json() as { unread: number; items: { id: string; kind: string; unread: boolean; link: Record<string, unknown>; held?: { kind: string; subject: string }[] }[] };

describe('one cause', () => {
  it('is one line for everything it touches; the rest stands under it, and nothing is lost', async () => {
    const [ama, kofi] = [await person('ama', 'Ama'), await person('kofi', 'Kofi')];
    const b = browser('one');
    await on(ama, b);
    await down('paying');
    // Also at the very same moment, and inside someone else's transaction.
    await Promise.all(['a', 'b'].map((x) => say(ama, 'renew-failed', `plan:${x}`)));
    await db.transaction((tx) => notify(tx, { userId: ama.id, kind: 'renew-failed', subject: 'plan:c', now: clock }));
    await say(ama, 'payout-stopped', 'pay_1');
    await say(ama, 'chat', 'c1', kofi);
    await sendAlerts(ctx);
    await sendAlerts(ctx);
    expect(reads(b).map((a) => a.title).sort()).toEqual(['Kofi wrote to you in YuhChat', 'Paying isn’t working right now']);
    const l = await list(ama);
    expect(l.items.map((i) => i.kind).sort()).toEqual(['chat', 'service-trouble']);
    expect(l.unread).toBe(2);
    expect(l.items.find((i) => i.kind === 'service-trouble')!.held!.map((h) => h.subject).sort()).toEqual(['pay_1', 'plan:a', 'plan:b', 'plan:c']);
    // Nobody who isn't touched hears of it.
    expect((await list(kofi)).items).toEqual([]);

    expect(await tellWorksAgain(ctx)).toEqual({ told: 0 });
    later(20);
    await down('paying', false);
    expect(await tellWorksAgain(ctx)).toEqual({ told: 1 });
    expect(await tellWorksAgain(ctx)).toEqual({ told: 0 });
    await sendAlerts(ctx);
    expect(reads(b).at(-1)!.title).toBe('Paying works again. Something still needs you');
    expect(reads(b)).toHaveLength(3);
    expect((await list(ama)).items.map((i) => i.kind).sort()).toEqual(['chat', 'payout-stopped', 'renew-failed', 'renew-failed', 'renew-failed', 'service-trouble']);
  });
  it('down again soon after is the same line without another alert; much later it is said again', async () => {
    const ama = await person('ama', 'Ama');
    const b = browser('one');
    await on(ama, b);
    await down('paying');
    await say(ama, 'renew-failed', 'plan:a');
    await sendAlerts(ctx);
    later(5);
    await down('paying', false);
    await tellWorksAgain(ctx);
    await sendAlerts(ctx);
    expect(reads(b)).toHaveLength(2);
    later(10);
    await down('paying');
    await say(ama, 'renew-failed', 'plan:b');
    await sendAlerts(ctx);
    expect(reads(b)).toHaveLength(2);
    expect((await list(ama)).items.filter((i) => i.kind === 'service-trouble')).toMatchObject([{ link: { part: 'paying' }, unread: true }]);
    await down('paying', false);
    later(1);
    await tellWorksAgain(ctx);
    later(120);
    await down('paying');
    await say(ama, 'renew-failed', 'plan:c');
    await sendAlerts(ctx);
    expect(reads(b).at(-1)!.title).toBe('Paying isn’t working right now');
  });
  it('comes from a note a person wrote too, never from slow or planned work, and other parts go on as always', async () => {
    const ama = await person('ama', 'Ama');
    const note = (state: string) => db.query("INSERT INTO status_notes (id, parts, state, words, opened_at, by_id) VALUES ($1, '{media}', $1, '[]', $2, $3)", [state, clock.toISOString(), ama.id]);
    const kofi = await person('kofi', 'Kofi');
    await note('slow');
    await note('planned');
    await say(ama, 'keep-up-round-up', 'r1');
    expect((await list(ama)).items.map((i) => i.kind)).toEqual(['keep-up-round-up']);
    await note('trouble');
    await say(ama, 'keep-up-round-up', 'r2');
    await say(ama, 'renew-failed', 'plan:a');
    await say(ama, 'missed-call', 'm1', kofi);
    expect((await list(ama)).items.map((i) => i.kind).sort()).toEqual(['keep-up-round-up', 'missed-call', 'renew-failed', 'service-trouble']);
  });
  it('switched off, each thing comes by itself again', async () => {
    const ama = await person('ama', 'Ama');
    await db.query("UPDATE users SET notify = '{\"service-trouble\": false}' WHERE id = $1", [ama.id]);
    await down('paying');
    await say(ama, 'renew-failed', 'plan:a');
    expect((await list(ama)).items.map((i) => i.kind)).toEqual(['renew-failed']);
  });
  it('reaches someone whose payment is only waiting, and says nothing while all works', async () => {
    const ama = await person('ama', 'Ama');
    await touched(db, ama.id, 'paying', clock);
    expect((await list(ama)).items).toEqual([]);
    await down('paying');
    await touched(db, ama.id, 'paying', clock);
    await touched(db, ama.id, 'paying', clock);
    expect((await list(ama)).items).toMatchObject([{ kind: 'service-trouble', held: [] }]);
    // Never heard (no alerts here, not opened): it changes without an alert.
    await down('paying', false);
    expect(await tellWorksAgain(ctx)).toEqual({ told: 0 });
    expect((await list(ama)).items[0]!.link).toMatchObject({ part: 'paying' });
    expect((await list(ama)).items[0]!.link.needs).toBeUndefined();
  });
  it('a long fault that touches very many never holds up what works again elsewhere', async () => {
    const ama = await person('ama', 'Ama');
    await db.query("INSERT INTO users (id, created_at) SELECT 'usr_many' || g, $1 FROM generate_series(1, 1001) g", [clock.toISOString()]);
    await db.query("INSERT INTO notifications (id, user_id, kind, subject, link, at, push) SELECT 'ntf_many' || g, 'usr_many' || g, 'service-trouble', 'many' || g, '{\"part\":\"paying\"}', $1, 'none' FROM generate_series(1, 1001) g", [clock.toISOString()]);
    later(1);
    await down('paying');
    await down('calls');
    await touched(db, ama.id, 'calls', clock);
    await call('POST', '/v1/notifications/read', ama.token, {});
    await down('calls', false);
    await tellWorksAgain(ctx);
    expect((await list(ama)).items[0]!.link.back).toBeTruthy();
    expect((await db.query("SELECT 1 FROM notifications WHERE kind = 'service-trouble' AND link->>'back' IS NULL")).length).toBe(1001);
  });
  it('names only parts and kinds that exist, with their words', () => {
    const kinds = Object.values(notice.groups).flatMap((g) => g.kinds as string[]);
    for (const [part, of] of Object.entries(notice.cause.of)) {
      expect(isStatusPart(part)).toBe(true);
      for (const k of of) expect(kinds, k).toContain(k);
      for (const x of ['', '.back', '.means', ...(notice.cause.needs.includes(part) ? ['.needs'] : [])]) for (const l of ['en', 'ar']) expect(words(l).t(`cause.${part}${x}` as never), `${l} ${part}${x}`).not.toContain('cause.');
    }
  });
});
