import { describe, expect, it } from 'vitest';
import 'fake-indexeddb/auto';
import { newId } from '@yuhshi/contracts';
import {
  budgetFor,
  connectionMode,
  Drafts,
  httpSender,
  IdbStore,
  MediaCache,
  MemoryMediaFiles,
  MemoryStore,
  Outbox,
  SyncEngine,
  SqliteStore,
  aesGcmSealer,
  nobleGcm,
  lockKeyBytes,
  type SqliteDatabase,
  type OpResult,
  type Sender,
  type WireOp,
} from '../src/index';

const AMA = 'usr_01JD3Z8K7Q2M4N5P6R7S8T9V0W';
const KOJO = 'usr_01JD3Z8K7Q2M4N5P6R7S8T9V0X';
const subject = (n: number) => `xch_01JD3Z8K7Q2M4N5P6R7S8T9V${String(n).padStart(2, '0')}`.slice(0, 30);

function clock(start = '2026-12-01T10:00:00.000Z') {
  let t = new Date(start).getTime();
  return { now: () => new Date(t), advance: (ms: number) => (t += ms) };
}

/** A server that answers like /v1/ops and remembers every op it applied (applied once only). */
function fakeServer(answer: (op: WireOp) => OpResult['state'] = () => 'delivered') {
  const applied = new Map<string, OpResult>();
  const calls: WireOp[][] = [];
  const send: Sender = async (ops) => {
    calls.push(ops);
    return {
      ok: true,
      results: ops.map((o) => {
        if (!applied.has(o.opId)) {
          const state = answer(o);
          applied.set(o.opId, { opId: o.opId, state, ...(state !== 'delivered' ? { code: 'ageCheckNeeded', message: 'Finish the age check to meet and message people.' } : {}) });
        }
        return applied.get(o.opId)!;
      }),
    };
  };
  return { send, applied, calls };
}

describe('outbox (W2)', () => {
  it('saves first, then sends safety first and media last, and clears what was delivered', async () => {
    const c = clock();
    const box = new Outbox(new MemoryStore(), { ownerId: AMA, lite: false, now: c.now });
    const seen: string[] = [];
    box.onChange((op) => seen.push(`${op.type}:${op.state}`));
    await box.add({ type: 'media.added', subject: subject(1), priority: 'media' });
    c.advance(1);
    await box.add({ type: 'report.filed', subject: subject(2), priority: 'safety' });
    c.advance(1);
    await box.add({ type: 'phrase.saved', subject: subject(3), priority: 'essential' });
    expect((await box.list()).map((o) => o.priority)).toEqual(['safety', 'essential', 'media']);
    expect(await box.statusOf(subject(2))).toBe('saved-locally');
    const server = fakeServer();
    const summary = await box.flush(server.send, 'online');
    expect(summary).toMatchObject({ sent: 3, delivered: 3, waiting: 0 });
    expect(server.calls[0]!.map((o) => o.type)).toEqual(['report.filed', 'phrase.saved', 'media.added']);
    expect(await box.list()).toEqual([]);
    expect(seen).toContain('report.filed:on-its-way');
    expect(seen).toContain('report.filed:submitted');
    expect(seen).toContain('report.filed:delivered');
  });

  it('keeps media and downloads waiting on a weak connection, and sends nothing offline', async () => {
    const box = new Outbox(new MemoryStore(), { ownerId: AMA, lite: true });
    await box.add({ type: 'media.added', subject: subject(1), priority: 'media' });
    await box.add({ type: 'phrase.saved', subject: subject(2), priority: 'essential' });
    const server = fakeServer();
    expect((await box.flush(server.send, 'offline')).stopped).toBe('offline');
    expect(server.calls).toHaveLength(0);
    const weak = await box.flush(server.send, 'weak');
    expect(weak).toMatchObject({ delivered: 1, waiting: 1 });
    expect(await box.statusOf(subject(1))).toBe('saved-locally');
    expect((await box.flush(server.send, 'weak', true)).delivered).toBe(1);
  });

  it('goes back to waiting when the connection drops, retries later, and the server applies it once only', async () => {
    const c = clock();
    const box = new Outbox(new MemoryStore(), { ownerId: AMA, lite: false, now: c.now });
    await box.add({ type: 'phrase.saved', subject: subject(1), priority: 'essential' });
    const server = fakeServer();
    // The server applied it, but the answer never arrived.
    const lost: Sender = async (ops) => (await server.send(ops), { ok: false, kind: 'network' });
    expect((await box.flush(lost, 'online')).stopped).toBe('network');
    const [op] = await box.list();
    expect(op).toMatchObject({ state: 'saved-locally', attempts: 1 });
    expect(op!.message).toMatch(/connection dropped/);
    // Not yet due.
    expect((await box.flush(server.send, 'online')).sent).toBe(0);
    c.advance(2_500);
    expect(await box.flush(server.send, 'online')).toMatchObject({ sent: 1, delivered: 1 });
    expect(server.applied.size).toBe(1);
  });

  it('marks refusals as needing attention with the reason, and tries again only when the person asks', async () => {
    let allow = false;
    const box = new Outbox(new MemoryStore(), { ownerId: AMA, lite: false });
    const { op } = (await box.add({ type: 'exchange.requested', subject: subject(1), priority: 'essential' })) as { ok: true; op: { opId: string } };
    const server = fakeServer(() => (allow ? 'delivered' : 'needs-attention'));
    expect(await box.flush(server.send, 'online')).toMatchObject({ needsAttention: 1, waiting: 0 });
    const [waiting] = await box.list();
    expect(waiting).toMatchObject({ state: 'needs-attention', code: 'ageCheckNeeded' });
    expect((await box.flush(server.send, 'online')).sent).toBe(0);
    allow = true;
    server.applied.clear();
    expect(await box.retry(op.opId)).toBe(true);
    expect(await box.flush(server.send, 'online')).toMatchObject({ delivered: 1 });
  });

  it('waits after a server error and stops cleanly when the person is signed out', async () => {
    const c = clock();
    const box = new Outbox(new MemoryStore(), { ownerId: AMA, lite: false, now: c.now });
    await box.add({ type: 'phrase.saved', subject: subject(1), priority: 'essential' });
    expect((await box.flush(async () => ({ ok: false, kind: 'server', retryable: true }), 'online')).stopped).toBe('server');
    expect((await box.list())[0]).toMatchObject({ state: 'failed' });
    c.advance(5_000);
    expect((await box.flush(async () => ({ ok: false, kind: 'signed-out' }), 'online')).stopped).toBe('signed-out');
    expect((await box.list())[0]!.state).toBe('saved-locally');
  });

  it('refuses new work when its space is full instead of removing anything', async () => {
    const box = new Outbox(new MemoryStore(), { ownerId: AMA, lite: true });
    const budget = budgetFor('yuhshi.db:outbox', true);
    expect(budget).toBeLessThan(budgetFor('yuhshi.db:outbox', false));
    const big = 'x'.repeat(Math.floor(budget / 3));
    expect((await box.add({ type: 'note', subject: subject(1), priority: 'drafts', payload: { big } })).ok).toBe(true);
    expect((await box.add({ type: 'note', subject: subject(2), priority: 'drafts', payload: { big } })).ok).toBe(true);
    const third = await box.add({ type: 'note', subject: subject(3), priority: 'drafts', payload: { big, more: big } });
    expect(third).toMatchObject({ ok: false, reason: 'storage-full' });
    expect(await box.list()).toHaveLength(2);
  });

  it('sends in batches the API accepts', async () => {
    const box = new Outbox(new MemoryStore(), { ownerId: AMA, lite: false });
    for (let i = 0; i < 230; i++) await box.add({ type: 'phrase.saved', subject: subject(i % 90), priority: 'essential' });
    const server = fakeServer();
    expect(await box.flush(server.send, 'online')).toMatchObject({ delivered: 230 });
    expect(server.calls.map((c) => c.length)).toEqual([100, 100, 30]);
  });
});

describe('drafts and media (W2)', () => {
  it('keeps drafts per person and removes them after 30 days untouched', async () => {
    const c = clock();
    const store = new MemoryStore();
    const ama = new Drafts(store, { ownerId: AMA, lite: false, now: c.now });
    const kojo = new Drafts(store, { ownerId: KOJO, lite: false, now: c.now });
    await ama.save('d1', 'message', { text: 'Hello from Accra' });
    await kojo.save('d2', 'message', { text: 'Bonjour' });
    expect((await ama.list()).map((d) => d.id)).toEqual(['d1']);
    expect(await ama.get('d2')).toBeUndefined();
    c.advance(31 * 24 * 60 * 60 * 1000);
    await kojo.save('d2', 'message', { text: 'Bonjour encore' });
    expect(await ama.sweep()).toBe(1);
    expect(await kojo.get('d2')).toBeTruthy();
  });

  it('removes media after 90 days unless both saved it, and never removes media still waiting to upload', async () => {
    const c = clock();
    const files = new MemoryMediaFiles();
    const media = new MediaCache(new MemoryStore(), files, { ownerId: AMA, lite: true, now: c.now });
    const item = (id: string, extra: object = {}) => ({ id, ref: `file:${id}`, bytes: 1000, compressed: true, savedByBoth: false, pendingUpload: false, ...extra });
    expect((await media.add(item('raw', { compressed: false }))).ok).toBe(false);
    await media.add(item('m1'));
    await media.add(item('m2', { savedByBoth: true }));
    await media.add(item('m3', { pendingUpload: true }));
    c.advance(91 * 24 * 60 * 60 * 1000);
    expect(await media.sweep()).toBe(1);
    expect(files.removed).toEqual(['file:m1']);
  });

  it('makes room from the oldest media already on Yuhshi, and refuses when only waiting uploads are left', async () => {
    const c = clock();
    const files = new MemoryMediaFiles();
    const media = new MediaCache(new MemoryStore(), files, { ownerId: AMA, lite: true, now: c.now });
    const budget = budgetFor('yuh_media', true);
    const half = Math.floor(budget / 2);
    await media.add({ id: 'old', ref: 'f:old', bytes: half, compressed: true, savedByBoth: false, pendingUpload: false });
    c.advance(1000);
    await media.add({ id: 'waiting', ref: 'f:waiting', bytes: half, compressed: true, savedByBoth: false, pendingUpload: true });
    const r = await media.add({ id: 'new', ref: 'f:new', bytes: half, compressed: true, savedByBoth: false, pendingUpload: false });
    expect(r).toMatchObject({ ok: true, freed: half });
    expect(files.removed).toEqual(['f:old']);
    const full = await media.add({ id: 'huge', ref: 'f:huge', bytes: budget, compressed: true, savedByBoth: false, pendingUpload: false });
    expect(full).toMatchObject({ ok: false, reason: 'storage-full' });
    expect(files.removed).not.toContain('f:waiting');
  });
});

describe('signing out on a shared phone (L15)', () => {
  it('never discards waiting work without a choice, and keeps it locked for the same person only', async () => {
    const store = new MemoryStore();
    const files = new MemoryMediaFiles();
    const ama = new SyncEngine(store, files, { ownerId: AMA, lite: true });
    await ama.outbox.add({ type: 'phrase.saved', subject: subject(1), priority: 'essential' });
    await ama.drafts.save('d1', 'message', { text: 'half written' });
    await store.put('data', `${AMA}:passport`, { stamps: 3 });
    const check = await ama.checkSignOut();
    expect(check).toMatchObject({ waiting: 1, drafts: 1 });
    expect(check.message).toMatch(/1 change has not been sent yet and 1 unfinished draft/);
    expect(await ama.signOut({})).toMatchObject({ ok: false, reason: 'choose' });
    expect(await ama.signOut({ waiting: 'send-first', drafts: 'clear' })).toMatchObject({ ok: false, reason: 'still-waiting' });
    expect(await ama.signOut({ waiting: 'keep-locked', drafts: 'clear' })).toEqual({ ok: true });
    expect(await store.get('data', `${AMA}:passport`)).toBeUndefined();

    // Kojo signs in on the same phone: Ama's work is not visible and is never sent with his.
    const kojo = new SyncEngine(store, files, { ownerId: KOJO, lite: true });
    await kojo.start();
    expect(await kojo.outbox.list()).toEqual([]);
    const server = fakeServer();
    await kojo.outbox.add({ type: 'phrase.saved', subject: subject(2), priority: 'essential' });
    await kojo.outbox.flush(server.send, 'online');
    expect(server.calls.flat().map((o) => o.subject)).toEqual([subject(2)]);

    // Ama comes back: her work resumes and goes.
    const back = new SyncEngine(store, files, { ownerId: AMA, lite: true });
    expect((await back.start()).resumed).toBe(1);
    expect(await back.outbox.flush(server.send, 'online')).toMatchObject({ delivered: 1 });
  });

  it('seals locked work with the owner key, so the phone holds nothing readable until the owner is back', async () => {
    const store = new MemoryStore();
    const files = new MemoryMediaFiles();
    const key = Buffer.from(Uint8Array.from({ length: 32 }, (_, i) => i)).toString('base64url');
    const ama = new SyncEngine(store, files, { ownerId: AMA, lite: true });
    await ama.outbox.add({ type: 'message.sent', subject: subject(1), priority: 'essential', payload: { text: 'See you in Accra' } });
    expect(await ama.signOut({ waiting: 'keep-locked' }, aesGcmSealer(key))).toEqual({ ok: true });

    const raw = JSON.stringify(await store.all('outbox'));
    expect(raw).not.toContain('See you in Accra');
    expect(raw).not.toContain('message.sent');
    expect(raw).not.toContain(subject(1));

    // A wrong key opens nothing and loses nothing.
    const wrong = Buffer.alloc(32, 7).toString('base64url');
    expect((await new SyncEngine(store, files, { ownerId: AMA, lite: true }).start(aesGcmSealer(wrong))).resumed).toBe(0);
    expect(await store.all('outbox')).toHaveLength(1);

    const back = new SyncEngine(store, files, { ownerId: AMA, lite: true });
    expect((await back.start(aesGcmSealer(key))).resumed).toBe(1);
    const [op] = await back.outbox.list();
    expect(op).toMatchObject({ type: 'message.sent', payload: { text: 'See you in Accra' }, state: 'saved-locally' });
    expect(op).not.toHaveProperty('sealed');
    expect(op).not.toHaveProperty('locked');
  });

  it('seals the same way on the web (Web Crypto) and on phones (library), so either can open the other', async () => {
    const key = Buffer.alloc(32, 3).toString('base64url');
    const web = aesGcmSealer(key);
    const phone = aesGcmSealer(key, undefined, () => nobleGcm(lockKeyBytes(key)));
    expect(await phone.open(await web.seal('Akwaaba'))).toBe('Akwaaba');
    expect(await web.open(await phone.seal('Mbote'))).toBe('Mbote');
    expect(await web.open('s1.AAAA.BBBB')).toBeNull();
  });

  it('discards waiting work only when the person chooses to', async () => {
    const store = new MemoryStore();
    const ama = new SyncEngine(store, new MemoryMediaFiles(), { ownerId: AMA, lite: false });
    await ama.outbox.add({ type: 'phrase.saved', subject: subject(1), priority: 'essential' });
    expect(await ama.signOut({ waiting: 'discard' })).toEqual({ ok: true });
    expect(await store.all('outbox')).toEqual([]);
  });
});

describe('device storage and connection', () => {
  it('keeps yuhshi.db in SQLite on phones and Lite (the expo-sqlite calls), surviving a reopen', async () => {
    const { DatabaseSync } = await import('node:sqlite');
    const file = new DatabaseSync(':memory:');
    const db: SqliteDatabase = {
      async execAsync(sql) {
        file.exec(sql);
      },
      async runAsync(sql, ...p) {
        return file.prepare(sql).run(...p);
      },
      async getFirstAsync<T>(sql: string, ...p: Array<string | number | null>) {
        return (file.prepare(sql).get(...p) as T | undefined) ?? null;
      },
      async getAllAsync<T>(sql: string, ...p: Array<string | number | null>) {
        return file.prepare(sql).all(...p) as T[];
      },
    };
    const first = await SqliteStore.open(db);
    const box = new Outbox(first, { ownerId: AMA, lite: true });
    await box.add({ type: 'phrase.saved', subject: subject(1), priority: 'essential', payload: { text: 'Akwaaba' } });
    await first.put('drafts', 'd1', { text: 'half' });
    const again = await SqliteStore.open(db);
    expect((await new Outbox(again, { ownerId: AMA, lite: true }).list()).map((o) => o.payload)).toEqual([{ text: 'Akwaaba' }]);
    expect(await again.get('drafts', 'd1')).toEqual({ text: 'half' });
    await again.delete('drafts', 'd1');
    expect(await again.get('drafts', 'd1')).toBeUndefined();
    await expect(again.get('nope' as never, 'x')).rejects.toThrow(/Unknown table/);
  });

  it('keeps the outbox in IndexedDB as yuhshi.db and survives a reopen (closing the app)', async () => {
    const first = await IdbStore.open();
    const box = new Outbox(first, { ownerId: AMA, lite: false });
    await box.add({ type: 'phrase.saved', subject: subject(1), priority: 'essential' });
    first.close();
    const again = await IdbStore.open();
    const reopened = new Outbox(again, { ownerId: AMA, lite: false });
    expect(await reopened.list()).toHaveLength(1);
    again.close();
  });

  it('treats 2G, slow 2G and data saver as weak, and no network as offline', () => {
    expect(connectionMode({ onLine: false })).toBe('offline');
    expect(connectionMode({ onLine: true, connection: { effectiveType: '2g' } })).toBe('weak');
    expect(connectionMode({ onLine: true, connection: { effectiveType: '4g', saveData: true } })).toBe('weak');
    expect(connectionMode({ onLine: true, connection: { effectiveType: '3g' } })).toBe('online');
  });

  it('turns every way /v1/ops can answer into a plain outcome', async () => {
    const ok = httpSender({ base: 'https://app.yuhshi.com', fetch: async () => new Response(JSON.stringify({ ok: true, results: [{ opId: 'op_1', state: 'delivered' }] }), { status: 200 }) });
    expect(await ok([])).toMatchObject({ ok: true });
    const down = httpSender({ base: '', fetch: async () => Promise.reject(new Error('offline')) });
    expect(await down([])).toEqual({ ok: false, kind: 'network' });
    const out = httpSender({ base: '', fetch: async () => new Response('{}', { status: 401 }) });
    expect(await out([])).toEqual({ ok: false, kind: 'signed-out' });
    const busy = httpSender({ base: '', fetch: async () => new Response(JSON.stringify({ ok: false, retryable: true, message: 'Busy' }), { status: 503 }) });
    expect(await busy([])).toEqual({ ok: false, kind: 'server', retryable: true, message: 'Busy' });
    expect(newId('operation')).toMatch(/^op_/);
  });

});

describe('sealed files (L28 downloads)', () => {
  it('seals bytes so only the same key opens them, and refuses changed files', async () => {
    const key = 'AQIDBAUGBwgJCgsMDQ4PEBESExQVFhcYGRobHB0eHyA';
    const plain = new Uint8Array(4096).map((_, i) => i % 251);
    const sealed = await aesGcmSealer(key).sealBytes(plain);
    expect(sealed[0]).toBe(1);
    expect(Buffer.from(sealed).includes(Buffer.from(plain.subarray(0, 64)))).toBe(false);
    expect(await aesGcmSealer(key).openBytes(sealed)).toEqual(plain);
    const changed = sealed.slice();
    changed[40] = (changed[40]! + 1) % 256;
    expect(await aesGcmSealer(key).openBytes(changed)).toBeNull();
    expect(await aesGcmSealer('B'.repeat(43)).openBytes(sealed)).toBeNull();
  });
});

