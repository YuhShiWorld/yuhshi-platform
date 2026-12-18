/** W2 end to end: the device outbox (@yuhshi/sync) against the real API, and the 90-day media rule (G9). */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { migrate, pgliteDb, readStream, type Db } from '@yuhshi/db';
import { MemoryFileStore, TestAgeCheckProvider, TestEmailProvider, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { httpSender, MemoryStore, Outbox, type Sender } from '@yuhshi/sync';
import { buildServer } from '../src/server';

let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let age: TestAgeCheckProvider;
let files: MemoryFileStore;
let clock = new Date('2026-12-01T10:00:00.000Z');

beforeEach(async () => {
  clock = new Date('2026-12-01T10:00:00.000Z');
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  age = new TestAgeCheckProvider();
  files = new MemoryFileStore();
  app = await buildServer({
    db,
    providers: { email: mail, ageCheck: age, payments: new TestPaymentsProvider(), textMessages: new TestTextMessageProvider() },
    siteOrigin: 'https://yuhshi.com',
    now: () => clock,
    files,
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

/** The phone's fetch, wired straight into the API. */
function phoneFetch(): typeof fetch {
  return (async (url: string, init?: RequestInit) => {
    const res = await app.inject({ method: (init?.method ?? 'GET') as 'POST', url: new URL(url).pathname, headers: init?.headers as Record<string, string>, payload: init?.body as string });
    return new Response(res.body, { status: res.statusCode, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
}

describe('offline outbox against the API (W2)', () => {
  it('sends saved work, shows why a contact step waits, and delivers it once the person is ready', async () => {
    const ama = await signIn('ama@example.com');
    const box = new Outbox(new MemoryStore(), { ownerId: ama.userId, lite: true, now: () => clock });
    const send = httpSender({ base: 'https://app.yuhshi.com', fetch: phoneFetch(), token: () => ama.sessionToken });
    const phrase = newId('phrase');
    const exchange = newId('exchange');
    await box.add({ type: 'phrase.saved', subject: phrase, priority: 'essential', payload: { text: 'Akwaaba' } });
    await box.add({ type: 'exchange.requested', subject: exchange, priority: 'essential' });
    expect(await box.flush(send, 'online')).toMatchObject({ delivered: 1, needsAttention: 1 });
    const [waiting] = await box.list();
    expect(waiting).toMatchObject({ subject: exchange, state: 'needs-attention', code: 'namesNeeded' });
    expect(waiting!.message).toMatch(/real name/);

    await app.inject({ method: 'POST', url: '/v1/me/names', headers: auth(ama.sessionToken), payload: { realName: 'Ama Mensah', displayName: 'Ama' } });
    const { checkId } = (await app.inject({ method: 'POST', url: '/v1/age-check', headers: auth(ama.sessionToken), payload: { method: 'mobile-network' } })).json();
    age.set(age.lastRef(), 'adult');
    await app.inject({ method: 'POST', url: `/v1/age-check/${checkId}/finish`, headers: auth(ama.sessionToken) });
    await app.inject({ method: 'POST', url: '/v1/me/country', headers: auth(ama.sessionToken), payload: { country: 'GH' } });

    // "Try again" sends the very same change (same op ID); now that she is ready, it goes through.
    expect(await box.retry(waiting!.opId)).toBe(true);
    expect(await box.flush(send, 'online')).toMatchObject({ delivered: 1, waiting: 0, needsAttention: 0 });
    expect((await readStream(db, phrase)).map((e) => e.type)).toEqual(['phrase.saved']);
    expect((await readStream(db, exchange)).map((e) => e.type)).toEqual(['exchange.requested']);
  });

  it('never doubles a change when the answer is lost on the way back', async () => {
    const ama = await signIn('ama@example.com');
    const box = new Outbox(new MemoryStore(), { ownerId: ama.userId, lite: false, now: () => clock });
    const real = httpSender({ base: 'https://app.yuhshi.com', fetch: phoneFetch(), token: () => ama.sessionToken });
    const lostAnswer: Sender = async (ops) => (await real(ops), { ok: false, kind: 'network' });
    const phrase = newId('phrase');
    await box.add({ type: 'phrase.saved', subject: phrase, priority: 'essential' });
    await box.flush(lostAnswer, 'online');
    clock = new Date(clock.getTime() + 3000);
    expect(await box.flush(real, 'online')).toMatchObject({ delivered: 1 });
    expect(await readStream(db, phrase)).toHaveLength(1);
  });

  it('stops and keeps everything when the session has ended', async () => {
    const box = new Outbox(new MemoryStore(), { ownerId: 'usr_x', lite: false });
    await box.add({ type: 'phrase.saved', subject: newId('phrase'), priority: 'essential' });
    const send = httpSender({ base: 'https://app.yuhshi.com', fetch: phoneFetch(), token: () => 'expired' });
    expect((await box.flush(send, 'online')).stopped).toBe('signed-out');
    expect(await box.list()).toHaveLength(1);
  });
});

describe('locked work on shared phones (W3)', () => {
  it('sends sign-in links to the app, where the sign-in cookie lives', async () => {
    await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email: 'ama@example.com' } });
    expect(mail.last()!.text).toMatch(/https:\/\/app\.yuhshi\.com\/signin#token=/);
  });

  it('gives each person one lock key, only to them, never cached, and the same key on every sign-in', async () => {
    expect((await app.inject({ method: 'GET', url: '/v1/me/lock-key' })).statusCode).toBe(401);
    const ama = await signIn('ama@example.com');
    const first = await app.inject({ method: 'GET', url: '/v1/me/lock-key', headers: auth(ama.sessionToken) });
    expect(first.headers['cache-control']).toBe('no-store');
    const key = first.json().key as string;
    expect(Buffer.from(key, 'base64url')).toHaveLength(32);
    const again = await signIn('ama@example.com');
    expect((await app.inject({ method: 'GET', url: '/v1/me/lock-key', headers: auth(again.sessionToken) })).json().key).toBe(key);
    const kojo = await signIn('kojo@example.com');
    expect((await app.inject({ method: 'GET', url: '/v1/me/lock-key', headers: auth(kojo.sessionToken) })).json().key).not.toBe(key);
    const stored = await db.query<{ sealed_key: string }>('SELECT sealed_key FROM lock_keys');
    expect(stored).toHaveLength(2);
    expect(JSON.stringify(stored)).not.toContain(key);
  });
});

describe('the 90-day media rule on the servers (G9)', () => {
  async function media(owner: string, other: string, opts: { daysAgo: number; savedBy?: string[] }) {
    const id = newId('media');
    const exchange = newId('exchange');
    const key = `media/${id}.webp`;
    await files.put(key, new Uint8Array([1, 2, 3]), 'image/webp');
    await db.query("INSERT INTO media_items (id, exchange_id, owner_id, participants, saved_by, storage_key, bytes, stored_at, kind) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'audio')", [
      id,
      exchange,
      owner,
      [owner, other],
      opts.savedBy ?? [],
      key,
      3,
      new Date(clock.getTime() - opts.daysAgo * 24 * 60 * 60 * 1000).toISOString(),
    ]);
    return { id, exchange, key };
  }

  it('removes media older than 90 days unless both people kept it, once, and records only which media went', async () => {
    const ama = await signIn('ama@example.com');
    const kojo = await signIn('kojo@example.com');
    const old = await media(ama.userId, kojo.userId, { daysAgo: 91 });
    const kept = await media(ama.userId, kojo.userId, { daysAgo: 120, savedBy: [ama.userId, kojo.userId] });
    const half = await media(ama.userId, kojo.userId, { daysAgo: 100, savedBy: [ama.userId] });
    const fresh = await media(ama.userId, kojo.userId, { daysAgo: 10 });
    expect(await app.jobs.expireMedia()).toEqual({ removed: 2, bytes: 6 });
    expect(await files.has(old.key)).toBe(false);
    expect(await files.has(half.key)).toBe(false);
    expect(await files.has(kept.key)).toBe(true);
    expect(await files.has(fresh.key)).toBe(true);
    expect(await app.jobs.expireMedia()).toEqual({ removed: 0, bytes: 0 });
    const events = await readStream(db, old.exchange);
    expect(events.map((e) => [e.type, e.payload])).toEqual([['exchange.media_expired', { mediaId: old.id }]]);
  });

  it('keeps media only when everyone in the exchange chooses to, and only they can choose', async () => {
    const ama = await signIn('ama@example.com');
    const kojo = await signIn('kojo@example.com');
    const nia = await signIn('nia@example.com');
    const m = await media(ama.userId, kojo.userId, { daysAgo: 1 });
    expect((await app.inject({ method: 'POST', url: `/v1/media/${m.id}/save`, headers: auth(nia.sessionToken) })).statusCode).toBe(404);
    const first = (await app.inject({ method: 'POST', url: `/v1/media/${m.id}/save`, headers: auth(ama.sessionToken) })).json();
    expect(first).toMatchObject({ kept: false });
    expect(first.message).toMatch(/other person keeps it too/);
    const second = (await app.inject({ method: 'POST', url: `/v1/media/${m.id}/save`, headers: auth(kojo.sessionToken) })).json();
    expect(second).toMatchObject({ kept: true });
    clock = new Date(clock.getTime() + 200 * 24 * 60 * 60 * 1000);
    expect((await app.jobs.expireMedia()).removed).toBe(0);
    expect((await readStream(db, m.exchange)).map((e) => e.type)).toEqual(['media.saved', 'media.saved']);
  });
});
