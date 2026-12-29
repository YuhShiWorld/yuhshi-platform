/** The picture checks (registers/image-scan.v1.json scenes, copies) and the Console's Pictures desk: a person decides, never about their own, and never on a private message. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { MemoryFileStore, TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { encodePng } from '@yuhshi/scan';
import { decidePhoto } from '../src/modules/photos';
import { dbPrintStore, sweepPrints } from '../src/picture-prints';
import { buildServer, type AppContext } from '../src/server';

let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let scan: TestImageScanner;
let files: MemoryFileStore;
const clock = new Date('2026-12-01T10:00:00.000Z');
beforeEach(async () => {
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  scan = new TestImageScanner();
  files = new MemoryFileStore();
  app = await buildServer({ ownerUserIds: [], db, providers: { email: mail, ageCheck: new TestAgeCheckProvider(), payments: new TestPaymentsProvider(), textMessages: new TestTextMessageProvider(), imageScan: scan }, siteOrigin: 'https://yuhshi.com', now: () => clock, environment: 'test', files });
});
afterEach(async () => {
  await app.close();
  await db.close();
});
type Who = { userId: string; h: { authorization: string } };
async function member(name: string, roles?: string): Promise<Who> {
  await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email: `${name}@example.com` } });
  const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
  const r = (await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } })).json() as { userId: string; sessionToken: string };
  await db.query("UPDATE users SET display_name = $2, country = 'GH', email_confirmed_at = $3, age_checked_at = $3, created_at = '2026-10-01' WHERE id = $1", [r.userId, name, clock.toISOString()]);
  await app.inject({ method: 'POST', url: '/v1/me/names', headers: { authorization: `Bearer ${r.sessionToken}` }, payload: { realName: `${name} Real`, displayName: name } });
  await db.query('DELETE FROM usernames WHERE owner_id = $1', [r.userId]);
  await db.query("INSERT INTO usernames (name, owner_id, status, claimed_at) VALUES ($1, $2, 'current', $3)", [name, r.userId, clock.toISOString()]);
  if (roles) {
    await db.query('INSERT INTO staff (user_id, roles, added_at) VALUES ($1, $2, $3)', [r.userId, roles, clock.toISOString()]);
    await db.query("UPDATE sessions SET method = 'passkey' WHERE user_id = $1", [r.userId]);
  }
  return { userId: r.userId, h: { authorization: `Bearer ${r.sessionToken}` } };
}
const call = (w: Who, method: 'GET' | 'POST', url: string, payload?: object) => app.inject({ method, url, headers: w.h, ...(method === 'POST' ? { payload: payload ?? {} } : {}) });
const data = async () => Buffer.from(await encodePng({ width: 480, height: 480, data: new Uint8Array(480 * 480 * 4).fill(200) } as never)).toString('base64');
const send = async (w: Who, kind = 'profile') => (await call(w, 'POST', '/v1/me/photos', { kind, data: await data() })).json() as { id: string; status: string };
const desk = async (w: Who) => (await call(w, 'GET', '/internal/v1/pictures')).json().items as { id: string; found: string[]; kind: string }[];

describe('what a check that is not sure leads to', () => {
  it('a person looks: the scene check alone never refuses', () => {
    for (const l of ['weapons', 'drugs', 'violence', 'gore', 'hate-symbol', 'child', 'copy', 'possible-impersonation'] as const) expect(decidePhoto([l]).status, l).toBe('held');
    expect(decidePhoto(['weapons', 'nudity']).status).toBe('refused');
  });
  it('is shown or refused on the Console, once, by someone else', async () => {
    const [ama, staff] = [await member('ama'), await member('kofi', '{safety}')];
    scan.set(['hate-symbol']);
    const p = await send(ama);
    expect(p.status).toBe('held');
    expect((await call(ama, 'GET', '/internal/v1/pictures')).statusCode).toBe(404);
    const [item] = await desk(staff);
    expect(item).toMatchObject({ id: p.id, kind: 'profile', found: ['hate-symbol'] });
    // Never whose it is.
    expect(JSON.stringify(item)).not.toContain(ama.userId);
    const file = await call(staff, 'GET', `/internal/v1/pictures/${p.id}/file`);
    expect(file.statusCode).toBe(200);
    expect(file.headers['content-type']).toBe('image/webp');
    expect((await call(ama, 'GET', `/v1/people/${ama.userId}/photos/profile`)).statusCode).toBe(404);
    expect((await call(staff, 'POST', `/internal/v1/pictures/${p.id}`, { did: 'refuse' })).statusCode).toBe(422);
    expect((await call(staff, 'POST', `/internal/v1/pictures/${p.id}`, { did: 'show' })).statusCode).toBe(200);
    expect((await call(ama, 'GET', `/v1/people/${ama.userId}/photos/profile`)).statusCode).toBe(200);
    expect((await call(staff, 'POST', `/internal/v1/pictures/${p.id}`, { did: 'refuse', rule: 'no-hate' })).statusCode).toBe(409);
    expect(await desk(staff)).toEqual([]);
  });
  it('a refused one is deleted, and an approved one replaces the photo shown before', async () => {
    const [ama, staff] = [await member('ama'), await member('kofi', '{safety}')];
    const first = await send(ama);
    expect(first.status).toBe('shown');
    scan.set(['weapons']);
    const second = await send(ama);
    // The photo people see stays until a person has decided.
    expect((await call(ama, 'GET', `/v1/people/${ama.userId}/photos/profile`)).statusCode).toBe(200);
    await call(staff, 'POST', `/internal/v1/pictures/${second.id}`, { did: 'show' });
    expect((await db.query<{ id: string }>("SELECT id FROM profile_photos WHERE user_id = $1 AND kind = 'profile'", [ama.userId])).map((r) => r.id)).toEqual([second.id]);
    scan.set(['gore']);
    const third = await send(ama);
    expect((await call(staff, 'POST', `/internal/v1/pictures/${third.id}`, { did: 'refuse', rule: 'no-threats' })).statusCode).toBe(200);
    expect((await db.query<{ status: string; rule: string; reason: string; file_key: string | null }>('SELECT status, rule, reason, file_key FROM profile_photos WHERE id = $1', [third.id]))[0]).toEqual({ status: 'refused', rule: 'no-threats', reason: 'gore', file_key: null });
    expect([...(files as unknown as { files: Map<string, unknown> }).files.keys()].some((k) => k.includes(third.id))).toBe(false);
  });
  it('staff never decide about their own', async () => {
    const staff = await member('kofi', '{safety}');
    scan.set(['weapons']);
    const p = await send(staff);
    expect(await desk(staff)).toEqual([]);
    expect((await call(staff, 'GET', `/internal/v1/pictures/${p.id}/file`)).statusCode).toBe(404);
    expect((await call(staff, 'POST', `/internal/v1/pictures/${p.id}`, { did: 'show' })).statusCode).toBe(403);
  });
  it('a picture in a private message is never looked at: its sender is told', async () => {
    const [ama, esi, staff] = [await member('ama'), await member('esi'), await member('kofi', '{safety}')];
    for (const [a, b] of [[ama, esi], [esi, ama]] as const) await db.query('INSERT INTO keep_up (user_id, creator_id, at) VALUES ($1, $2, $3)', [a.userId, b.userId, clock.toISOString()]);
    scan.set(['weapons']);
    const r = await call(ama, 'POST', `/v1/chat/with/${esi.userId}/media/photos`, { data: await data() });
    expect(r.json(), r.body).toMatchObject({ status: 'refused', reason: 'weapons' });
    expect(await desk(staff)).toEqual([]);
  });
});

describe('copies of someone else’s picture', () => {
  const A = 'd8f8f1eec0f4a84f0e37022a078f63f0b36e2ed596621e1d33e6239c4e9c9b22';
  const flip = (hex: string, bits: number[]) => {
    let n = BigInt(`0x${hex}`);
    for (const b of bits) n ^= 1n << BigInt(b);
    return n.toString(16).padStart(64, '0');
  };
  it('finds every copy within the distance, only from someone else, only while it is shown', async () => {
    const [ama, esi] = [await member('ama'), await member('esi')];
    const prints = dbPrintStore(db, () => clock);
    const { id } = await send(ama);
    const about = { use: 'profile', place: 'profile_photos', id, ownerId: ama.userId } as const;
    await prints.keep(about, A);
    const mine = { ...about, id: 'pho_new' };
    const theirs = { ...mine, ownerId: esi.userId };
    // 31 bits spread as evenly as they can be: at most two in each word but one.
    const spread = Array.from({ length: 31 }, (_, i) => (i * 8) % 256);
    expect(new Set(spread).size).toBe(31);
    expect(await prints.copied(theirs, flip(A, spread))).toBe(true);
    expect(await prints.copied(theirs, flip(A, [...spread, 1, 2, 3]))).toBe(false);
    expect(await prints.copied(mine, A)).toBe(false);
    expect(await prints.copied({ ...theirs, use: 'listing' }, A)).toBe(false);
    await db.query('DELETE FROM profile_photos WHERE id = $1', [id]);
    expect(await prints.copied(theirs, A)).toBe(false);
    await sweepPrints({ db } as unknown as AppContext);
    expect(await db.query('SELECT 1 FROM picture_prints')).toEqual([]);
  });
});
