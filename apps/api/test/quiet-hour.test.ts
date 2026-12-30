/** Unavailable for 1 hour (NOTICE, point 119): it goes on and off in one tap and never undoes what someone chose. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { endModes } from '../src/profile-mode';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { MemoryFileStore, TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { buildServer, type AppContext } from '../src/server';

let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let clock: Date;
const ctx = () => ({ db, now: () => clock, providers: {}, environment: 'test' }) as unknown as AppContext;
const wait = (hours: number) => void (clock = new Date(clock.getTime() + hours * 3_600_000));
beforeEach(async () => {
  clock = new Date('2026-12-01T10:00:00.000Z'); // a Tuesday
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  app = await buildServer({ ownerUserIds: [], db, providers: { email: mail, ageCheck: new TestAgeCheckProvider(), payments: new TestPaymentsProvider(), textMessages: new TestTextMessageProvider(), imageScan: new TestImageScanner() }, siteOrigin: 'https://yuhshi.com', now: () => clock, environment: 'test', files: new MemoryFileStore() });
});
afterEach(async () => {
  await app.close();
  await db.close();
});

type Who = { userId: string; name: string; h: { authorization: string } };
async function member(name: string): Promise<Who> {
  await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email: `${name}@example.com` } });
  const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
  const r = (await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } })).json() as { userId: string; sessionToken: string };
  await db.query("UPDATE users SET display_name = $2, real_name = 'Real', country = 'GH', languages = '{en}', email_confirmed_at = $3, phone_confirmed_at = $3, age_checked_at = $3, created_at = '2026-10-01', findable = true, meet_visible = true, signup_completed_at = $3 WHERE id = $1", [r.userId, name, clock.toISOString()]);
  await db.query('DELETE FROM usernames WHERE owner_id = $1', [r.userId]);
  await db.query("INSERT INTO usernames (name, owner_id, status, claimed_at) VALUES ($1, $2, 'current', $3)", [name, r.userId, clock.toISOString()]);
  return { userId: r.userId, name, h: { authorization: `Bearer ${r.sessionToken}` } };
}
const call = (w: Who | null, method: 'GET' | 'POST' | 'PUT', url: string, payload?: object) => app.inject({ method, url, headers: w?.h ?? {}, ...(method === 'GET' ? {} : { payload: payload ?? {} }) });
const keep = (a: Who, b: Who) => db.query('INSERT INTO keep_up (user_id, creator_id, at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [a.userId, b.userId, clock.toISOString()]);
const hour = async (w: Who, on: boolean) => (await call(w, 'POST', '/v1/me/quiet-hour', { on })).json();
const look = async (w: Who) => (await call(w, 'GET', '/v1/me/quiet-hour')).json();
const mode = (w: Who, body: object) => call(w, 'PUT', '/v1/me/profile-mode', body);

describe('unavailable for 1 hour', () => {
  it('begins at once, holds calls and ends by itself', async () => {
    const [ama, ben] = [await member('ama'), await member('ben')];
    await keep(ama, ben);
    await keep(ben, ama);
    expect(await look(ama)).toMatchObject({ state: 'here', chosen: false, until: null });
    expect(await hour(ama, true)).toMatchObject({ ok: true, state: 'away', chosen: true, until: '2026-12-01T11:00:00.000Z', began: true });
    expect((await call(ben, 'GET', '/v1/profiles/@ama')).json()).toMatchObject({ state: 'away', away: { until: '2026-12-01T11:00:00.000Z', reason: null }, write: 'yes', call: false });
    wait(1.02);
    await endModes(ctx());
    expect(await look(ama)).toMatchObject({ state: 'here', until: null });
    expect((await call(ben, 'GET', '/v1/profiles/@ama')).json()).toMatchObject({ state: 'here', call: true });
  });
  it('goes back in one tap, and keeps everything else as it was', async () => {
    const [ama, ben] = [await member('ama'), await member('ben')];
    await keep(ama, ben);
    await mode(ama, { private: true, reach: [ben.userId], parts: { country: 'me' }, week: { days: ['friday'], from: 9, to: 17 } });
    await hour(ama, true);
    expect(await hour(ama, false)).toMatchObject({ state: 'here', began: false });
    expect((await call(ama, 'GET', '/v1/me/profile-mode')).json().mode).toMatchObject({ private: true, reach: [ben.userId], parts: { country: 'me' }, week: { days: ['friday'], from: 9, to: 17 }, state: 'here', until: null });
  });
  it('never shortens a longer time and makes a shorter one an hour from now', async () => {
    const ama = await member('ama');
    await mode(ama, { state: 'away', length: '8h', reason: 'studying' });
    expect(await hour(ama, true)).toMatchObject({ until: '2026-12-01T18:00:00.000Z', began: false });
    wait(7.5);
    expect(await hour(ama, true)).toMatchObject({ until: '2026-12-01T18:30:00.000Z', began: false });
    expect((await call(ama, 'GET', '/v1/me/profile-mode')).json().mode.reason).toBe('studying');
    await mode(ama, { state: 'away', length: 'back' });
    expect(await hour(ama, true)).toMatchObject({ state: 'away', until: null, began: false });
  });
  it('never brings someone hidden into view, on or off', async () => {
    const ama = await member('ama');
    await mode(ama, { state: 'hidden', length: 'back' });
    expect(await hour(ama, true)).toMatchObject({ state: 'hidden', began: false });
    expect(await hour(ama, false)).toMatchObject({ state: 'hidden' });
  });
  it('starts afresh when hiding was over a moment ago, with the videos back', async () => {
    const ama = await member('ama');
    await db.query("INSERT INTO video_posts (id, owner_id, format, status, visibility, comments, seconds, width, height, copies, created_at, posted_at) VALUES ('vid_1', $1, 'glints', 'posted', 'everyone', 'everyone', 10, 720, 1280, '{}', $2, $2)", [ama.userId, clock.toISOString()]);
    const seen = async () => (await db.query<{ visibility: string }>("SELECT visibility FROM video_posts WHERE id = 'vid_1'"))[0]!.visibility;
    await mode(ama, { state: 'hidden', length: '1h' });
    expect(await seen()).toBe('only-me');
    wait(1.01);
    expect(await hour(ama, true)).toMatchObject({ state: 'away', began: true });
    expect(await seen()).toBe('everyone');
  });
  it('says so while the weekly hours hold, which end by themselves', async () => {
    const ama = await member('ama');
    await mode(ama, { week: { days: ['tuesday'], from: 9, to: 17 } });
    expect(await look(ama)).toMatchObject({ state: 'away', chosen: false, until: null });
  });
  it('is only for someone signed in, and only on or off', async () => {
    const ama = await member('ama');
    expect((await call(null, 'POST', '/v1/me/quiet-hour', { on: true })).statusCode).toBe(401);
    expect((await call(null, 'GET', '/v1/me/quiet-hour')).statusCode).toBe(401);
    expect((await call(ama, 'POST', '/v1/me/quiet-hour', {})).statusCode).toBe(422);
  });
});
