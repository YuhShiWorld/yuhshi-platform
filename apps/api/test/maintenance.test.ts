/** The switch that closes YuhShi for maintenance (registers/maintenance.v1.json). */
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { MemoryVault, TestAgeCheckProvider, TestEmailProvider, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { closeChecks, noticeOf, pageStaysOpen, staysOpen, stops, type Ask } from '@yuhshi/registers/maintenance';
import { buildServer } from '../src/server';

let db: Db;
let app: FastifyInstance;
let clock: Date;
const base: Ask = { scope: 'all', reason: 'better', words: '', when: 'now', startsAt: null, backAt: null, typed: 'close', seen: [] };

async function person(id: string, roles: string[] | null, method = 'passkey') {
  await db.query("INSERT INTO users (id, email, created_at) VALUES ($1, $1 || '@example.com', $2)", [id, clock.toISOString()]);
  if (roles) await db.query('INSERT INTO staff (user_id, roles, added_at) VALUES ($1, $2, $3)', [id, roles, clock.toISOString()]);
  const token = `token-${id}`;
  await db.query('INSERT INTO sessions (user_id, token_hash, method, created_at, expires_at) VALUES ($1, $2, $3, $4, $5)', [id, createHash('sha256').update(token).digest('hex'), method, clock.toISOString(), new Date(clock.getTime() + 86_400_000 * 30).toISOString()]);
  return { authorization: `Bearer ${token}` };
}
let staff: Record<string, string>;
let member: Record<string, string>;
beforeEach(async () => {
  clock = new Date('2026-12-29T10:00:00.000Z');
  db = await pgliteDb();
  await migrate(db);
  app = await buildServer({ db, vault: new MemoryVault(), now: () => clock, siteOrigin: 'https://yuhshi.com', providers: { email: new TestEmailProvider(), ageCheck: new TestAgeCheckProvider(), payments: new TestPaymentsProvider(), textMessages: new TestTextMessageProvider() } as never });
  staff = await person('usr_kofi', ['maintenance']);
  member = await person('usr_ama', null);
});
afterEach(async () => {
  await app.close();
  await db.close();
});
const post = (url: string, payload: object, headers = staff) => app.inject({ method: 'POST', url, payload, headers });
const get = (url: string, headers: Record<string, string> = {}) => app.inject({ url, headers });

it('closes everything for everyone but staff, and opens it again', async () => {
  expect((await get('/v1/videos/set', member)).json().code).not.toBe('maintenance');
  const on = await post('/internal/v1/maintenance', base);
  expect(on.statusCode).toBe(200);
  const shut = await get('/v1/videos/set', member);
  expect([shut.statusCode, shut.json().code, shut.headers['retry-after']]).toEqual([503, 'maintenance', '300']);
  expect(shut.json().maintenance).toMatchObject({ on: true, reason: 'better' });
  // Nothing of the switch itself is ever told: not the door, not who did it.
  expect(JSON.stringify(shut.json())).not.toMatch(/door|usr_/);
  expect((await get('/v1/videos/set', staff)).json().code).not.toBe('maintenance');
  const id = on.json().now.id;
  expect((await post(`/internal/v1/maintenance/${id}`, { did: 'open' })).json().now).toBeNull();
  expect((await get('/v1/videos/set', member)).json().code).not.toBe('maintenance');
  expect((await get('/internal/v1/maintenance', staff)).json().log.map((l: { did: string }) => l.did)).toEqual(['opened', 'closed']);
});

it('help, reporting, blocking, partners and the status page never close', async () => {
  await post('/internal/v1/maintenance', base);
  for (const p of ['/health', '/v1/public/status', '/v1/public/maintenance', '/v1/reports', '/v1/blocks', '/v1/me/support', '/v1/public/support/messages', '/v1/auth/passkey/options', '/v1/me', '/webhooks/stripe', '/internal/v1/rooms/notices']) expect(staysOpen(p), p).toBe(true);
  for (const p of ['/v1/me/orders', '/v1/pay/orders', '/v1/videos/set', '/v1/reportsx']) expect(staysOpen(p), p).toBe(false);
  expect((await post('/v1/reports', {}, member)).json().code).not.toBe('maintenance');
  const s = (await get('/v1/public/status')).json().status;
  expect(s.maintenance.on).toBe(true);
  expect(s.parts.find((p: { id: string }) => p.id === 'app').state).toBe('planned');
  for (const p of ['/status', '/ar/status', '/safety', '/support', '/support/case', '/robots.txt', '/_next/static/x.js']) expect(pageStaysOpen(p), p).toBe(true);
  for (const p of ['/', '/ar', '/pricing', '/supporters']) expect(pageStaysOpen(p), p).toBe(false);
});

it('only yuhshi.com closed leaves the app open', async () => {
  await post('/internal/v1/maintenance', { ...base, scope: 'site' });
  expect((await get('/v1/videos/set', member)).json().code).not.toBe('maintenance');
  expect((await get('/v1/public/maintenance')).json().maintenance).toMatchObject({ on: true, scope: 'site' });
});

it('a planned one closes by the clock alone, is said ahead, and can be called off', async () => {
  const startsAt = '2026-12-30T10:00:00.000Z';
  const planned = await post('/internal/v1/maintenance', { ...base, when: 'later', startsAt, backAt: '2026-12-30T11:00:00.000Z', typed: '' });
  expect(planned.json().now.on).toBe(false);
  expect((await get('/v1/videos/set', member)).json().code).not.toBe('maintenance');
  const m = (await get('/v1/public/maintenance')).json().maintenance;
  expect([noticeOf(m, new Date('2026-12-29T09:00:00Z')), noticeOf(m, new Date('2026-12-29T12:00:00Z')), noticeOf(m, new Date('2026-12-30T09:50:00Z'))]).toEqual(['none', 'quiet', 'last']);
  clock = new Date('2026-12-30T10:00:01.000Z');
  expect((await get('/v1/videos/set', member)).statusCode).toBe(503);
});

it('says what is missing and what to do, and asks for a yes where something would be cut short', async () => {
  const now = clock;
  const ids = (a: Partial<Ask>, r = { calls: 0, paying: 0 }) => closeChecks({ ...base, ...a }, now, r).map((c) => `${c.level}:${c.id}`);
  expect(ids({ scope: null, reason: null, typed: '' })).toEqual(['error:scope', 'error:reason', 'error:typed', 'warning:no-back']);
  expect(ids({ when: 'later', startsAt: null })).toContain('error:start');
  expect(ids({ when: 'later', startsAt: '2026-12-29T09:00:00Z' })).toContain('error:start-past');
  expect(ids({ backAt: '2026-12-29T10:01:00Z' })).toContain('error:back');
  expect(ids({ backAt: '2026-12-29T20:00:00Z' })).toContain('warning:long');
  const busy = closeChecks(base, now, { calls: 1, paying: 1 });
  expect(stops(busy, []).map((c) => c.id)).toEqual(['calls', 'paying']);
  expect(stops(busy, ['calls', 'paying'])).toEqual([]);
  for (const c of busy) expect(c.todo.length).toBeGreaterThan(10);
  await db.query("INSERT INTO now_calls (id, a_id, b_id, started_at) VALUES ('cal_1', 'usr_kofi', 'usr_ama', $1)", [clock.toISOString()]);
  const no = await post('/internal/v1/maintenance', base);
  expect([no.statusCode, no.json().field]).toEqual([422, 'calls']);
  expect((await post('/internal/v1/maintenance', { ...base, seen: ['calls'] })).statusCode).toBe(200);
});

it('one at a time; members and staff without the role see nothing of it; the door opens only with its key', async () => {
  const first = await post('/internal/v1/maintenance', base);
  expect((await post('/internal/v1/maintenance', base)).statusCode).toBe(409);
  expect((await post('/internal/v1/maintenance', base, member)).statusCode).toBe(404);
  const other = await person('usr_efua', ['blog']);
  expect((await get('/internal/v1/maintenance', other)).statusCode).toBe(404);
  const door = first.json().now.door;
  expect((await get(`/v1/public/maintenance?door=${door}`)).json().inside).toBe(true);
  expect((await get('/v1/public/maintenance?door=guess')).json().inside).toBe(false);
});

it('timed work that sends or charges waits; safety goes on', async () => {
  const jobs = app as unknown as { mayRun: (n: string) => Promise<boolean> };
  expect(await jobs.mayRun('sweepNotifications')).toBe(true);
  await post('/internal/v1/maintenance', base);
  expect([await jobs.mayRun('sweepNotifications'), await jobs.mayRun('caseTimers'), await jobs.mayRun('status')]).toEqual([false, true, true]);
});

it('opening while something isn’t working is said first', async () => {
  const id = (await post('/internal/v1/maintenance', base)).json().now.id;
  await db.query("INSERT INTO status_now (part, state, since, seen_at) VALUES ('media', 'trouble', $1, $1)", [clock.toISOString()]);
  expect((await post(`/internal/v1/maintenance/${id}`, { did: 'open' })).json().field).toBe('trouble');
  expect((await post(`/internal/v1/maintenance/${id}`, { did: 'open', seen: ['trouble'] })).json().now).toBeNull();
});
