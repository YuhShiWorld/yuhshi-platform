/** YuhDuet (registers/duets.v1.json; Master Blueprint L23): nobody else ever sees one before the creator's yes, and it goes with the first video. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { newId } from '@yuhshi/contracts';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { MemoryFileStore, TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { buildServer } from '../src/server';
import { sweepDuets } from '../src/modules/duets';

let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let clock: Date;
let ctx: Parameters<typeof sweepDuets>[0];
beforeEach(async () => {
  clock = new Date('2026-12-24T10:00:00.000Z');
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  const files = new MemoryFileStore();
  const deps = { db, providers: { email: mail, ageCheck: new TestAgeCheckProvider(), payments: new TestPaymentsProvider(), textMessages: new TestTextMessageProvider(), imageScan: new TestImageScanner() }, siteOrigin: 'https://yuhshi.com', now: () => clock, files };
  ctx = deps as never;
  app = await buildServer(deps as never);
});
afterEach(async () => { await app.close(); await db.close(); });

const auth = (t: string) => ({ authorization: `Bearer ${t}` });
async function member(name: string, country: string, checked = true) {
  await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email: `${name}@example.com` } });
  const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
  const who = (await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } })).json() as { userId: string; sessionToken: string };
  await app.inject({ method: 'POST', url: '/v1/me/names', headers: auth(who.sessionToken), payload: { realName: `${name} Real`, displayName: name } });
  await app.inject({ method: 'POST', url: '/v1/usernames', headers: auth(who.sessionToken), payload: { username: name } });
  if (checked) await db.query('UPDATE users SET age_checked_at = $2 WHERE id = $1', [who.userId, clock.toISOString()]);
  await app.inject({ method: 'POST', url: '/v1/me/country', headers: auth(who.sessionToken), payload: { country } });
  return who;
}
type Who = Awaited<ReturnType<typeof member>>;
const op = async (who: Who, type: string, subject: string, payload: Record<string, unknown>) =>
  (await app.inject({ method: 'POST', url: '/v1/ops', headers: auth(who.sessionToken), payload: { ops: [{ opId: newId('operation'), type, subject, occurredAt: clock.toISOString(), payload }] } })).json().results[0] as { state: string; code?: string; message?: string };
const file = readFileSync(join(__dirname, 'fixtures', 'glint.mp4'));
async function submit(who: Who, extra: Record<string, unknown> = {}) {
  const up = (await app.inject({ method: 'POST', url: '/v1/videos/uploads?format=glints&copy=main', headers: { ...auth(who.sessionToken), 'content-type': 'video/mp4' }, payload: file })).json();
  const id = newId('video');
  return { id, r: await op(who, 'video.submitted', id, { format: 'glints', upload: up.id, visibility: 'everyone', title: 'Jollof at home', ...extra }) };
}
/** Past the checks, as if a person had already looked. */
const pass = (id: string) => db.query("UPDATE video_posts SET status = 'posted', posted_at = $2, reviewed_by = owner_id WHERE id = $1", [id, clock.toISOString()]);
const get = (who: Who, url: string) => app.inject({ url, headers: auth(who.sessionToken) });
const post = (who: Who, url: string, payload: object = {}) => app.inject({ method: 'POST', url, headers: auth(who.sessionToken), payload });
const seen = async (who: Who) => ((await get(who, '/v1/videos/sets?format=glints')).json().set?.items ?? []) as Array<{ id: string; source: unknown; duets: boolean }>;
const status = async (id: string) => (await db.query<{ status: string }>('SELECT status FROM duets WHERE video_id = $1', [id]))[0]?.status;
const shown = async (id: string) => (await db.query<{ visibility: string; status: string }>('SELECT visibility, status FROM video_posts WHERE id = $1', [id]))[0]!;

async function world() {
  const [ama, kofi, lin] = [await member('ama', 'GH'), await member('kofi', 'KE'), await member('lin', 'BR')];
  const first = await submit(ama, { duets: true });
  await pass(first.id);
  return { ama, kofi, lin, first: first.id };
}
async function asked(w: Awaited<ReturnType<typeof world>>) {
  const d = await submit(w.kofi, { duetOf: w.first, title: 'With Ama' });
  expect(d.r.state).toBe('delivered');
  await pass(d.id);
  await sweepDuets(ctx);
  return d.id;
}

// Posting itself is in posts.ts (claude/patches/m4-duet-doors.patch).
const doors = readFileSync(join(__dirname, '../src/modules/posts.ts'), 'utf8').includes('duetFor(');
describe.skipIf(!doors)('YuhDuet', () => {
  it('needs the creator to have turned it on, an adult, and a YuhGlint that shows only its creator', async () => {
    const [ama, kofi, teen] = [await member('ama', 'GH'), await member('kofi', 'KE'), await member('teen', 'KE', false)];
    const v = await submit(ama);
    await pass(v.id);
    expect((await get(kofi, `/v1/videos/${v.id}/duet`)).statusCode).toBe(403);
    expect((await submit(kofi, { duetOf: v.id })).r.state).not.toBe('delivered');
    expect((await post(kofi, `/v1/me/videos/${v.id}/duets`, { on: true })).statusCode).toBe(403);
    expect((await post(ama, `/v1/me/videos/${v.id}/duets`, { on: true })).statusCode).toBe(200);
    expect((await get(kofi, `/v1/videos/${v.id}/duet`)).json().video).toMatchObject({ id: v.id, creator: { username: 'ama' } });
    expect((await get(teen, `/v1/videos/${v.id}/duet`)).statusCode).toBe(403);
    // Not with your own video, and not with one that shows someone else already.
    expect((await get(ama, `/v1/videos/${v.id}/duet`)).statusCode).toBe(403);
    await db.query('UPDATE video_posts SET source = $2 WHERE id = $1', [v.id, JSON.stringify({ kind: 'yuhhop', countries: ['GH'], dropCode: null })]);
    expect((await get(kofi, `/v1/videos/${v.id}/duet`)).statusCode).toBe(403);
  });

  it('is seen by nobody but the two until the yes, then by everyone with both flags', async () => {
    const w = await world();
    const id = await asked(w);
    expect(await shown(id)).toMatchObject({ visibility: 'only-me' });
    expect((await seen(w.lin)).map((v) => v.id)).not.toContain(id);
    for (const url of [`/v1/videos/${id}/file`, `/v1/duets/${id}/file`]) expect((await get(w.lin, url)).statusCode).toBe(404);
    expect((await get(w.ama, `/v1/duets/${id}/file`)).statusCode).toBe(200);
    // Its maker can't open it to people, save it or share it out before the yes, nor answer for the creator.
    expect((await op(w.kofi, 'video.visibility_changed', id, { visibility: 'everyone' })).state).not.toBe('delivered');
    expect((await get(w.kofi, `/v1/videos/${id}/save`)).statusCode).toBe(403);
    expect((await post(w.kofi, `/v1/duets/${id}/answer`, { yes: true })).statusCode).toBe(404);
    const waits = (await get(w.ama, '/v1/duets')).json().duets;
    expect(waits).toEqual([expect.objectContaining({ id, yours: false, state: 'waiting', with: expect.objectContaining({ username: 'kofi' }) })]);
    expect((await get(w.lin, '/v1/duets')).json().duets).toEqual([]);
    expect((await db.query("SELECT 1 FROM notifications WHERE user_id = $1 AND kind = 'duet-asked'", [w.ama.userId])).length).toBe(1);

    expect((await post(w.ama, `/v1/duets/${id}/answer`, { yes: true })).statusCode).toBe(200);
    const row = (await seen(w.lin)).find((v) => v.id === id)!;
    expect(row.source).toEqual({ kind: 'yuhduet', countries: ['GH', 'KE'], dropCode: null });
    // Never a YuhDuet of a YuhDuet.
    expect(row.duets).toBe(false);
    expect((await post(w.kofi, `/v1/me/videos/${id}/duets`, { on: true })).statusCode).toBe(403);
    expect((await db.query("SELECT 1 FROM notifications WHERE user_id = $1 AND kind = 'duet-answered'", [w.kofi.userId])).length).toBe(1);
  });

  it('a no deletes it, and so does taking it down later', async () => {
    const w = await world();
    const a = await asked(w);
    await post(w.ama, `/v1/duets/${a}/answer`, { yes: false });
    expect((await shown(a)).status).toBe('deleted');
    const b = await asked(w);
    await post(w.ama, `/v1/duets/${b}/answer`, { yes: true });
    await post(w.ama, `/v1/duets/${b}/answer`, { yes: false });
    expect((await shown(b)).status).toBe('deleted');
    expect((await get(w.kofi, '/v1/duets')).json().duets.map((d: { state: string }) => d.state)).toEqual(['no', 'no']);
    expect((await get(w.ama, '/v1/duets')).json().duets).toEqual([]);
  });

  it('is deleted when nobody answers in time', async () => {
    const w = await world();
    const id = await asked(w);
    clock = new Date(clock.getTime() + 13 * 86_400_000);
    await sweepDuets(ctx);
    expect(await status(id)).toBe('waiting');
    clock = new Date(clock.getTime() + 2 * 86_400_000);
    await sweepDuets(ctx);
    expect((await shown(id)).status).toBe('deleted');
  });

  it('follows the first video: hidden while it is not for everyone, gone when it is deleted', async () => {
    const w = await world();
    const id = await asked(w);
    await post(w.ama, `/v1/duets/${id}/answer`, { yes: true });
    await op(w.ama, 'video.visibility_changed', w.first, { visibility: 'connected' });
    expect((await shown(id)).visibility).toBe('only-me');
    expect((await op(w.kofi, 'video.visibility_changed', id, { visibility: 'everyone' })).state).not.toBe('delivered');
    await op(w.ama, 'video.visibility_changed', w.first, { visibility: 'everyone' });
    expect((await shown(id)).visibility).toBe('everyone');
    await op(w.ama, 'video.deleted', w.first, {});
    expect((await shown(id)).visibility).toBe('only-me');
    await sweepDuets(ctx);
    expect((await shown(id)).status).toBe('deleted');
  });

  it('a block between the two ends it, and a viewer either of them blocked never sees it', async () => {
    const w = await world();
    const id = await asked(w);
    await post(w.ama, `/v1/duets/${id}/answer`, { yes: true });
    // The person in the first video blocks a viewer: the YuhDuet is not theirs, but it shows them.
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, now())', [w.ama.userId, w.lin.userId]);
    expect((await seen(w.lin)).map((v) => v.id)).not.toContain(id);
    expect((await get(w.lin, `/v1/videos/${id}/file`)).statusCode).toBe(404);
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, now())', [w.ama.userId, w.kofi.userId]);
    expect(await status(id)).toBe('gone');
    expect((await shown(id)).visibility).toBe('only-me');
    expect((await get(w.kofi, '/v1/duets')).json().duets).toEqual([]);
  });

  it('can be saved by others only where the first video can', async () => {
    const w = await world();
    const id = await asked(w);
    const saveable = async () => (await db.query<{ saveable: boolean }>('SELECT saveable FROM video_posts WHERE id = $1', [id]))[0]!.saveable;
    await post(w.kofi, `/v1/me/videos/${id}/settings`, { saveable: true });
    expect(await saveable()).toBe(false);
    await post(w.ama, `/v1/me/videos/${w.first}/settings`, { saveable: true });
    await post(w.kofi, `/v1/me/videos/${id}/settings`, { saveable: true });
    expect(await saveable()).toBe(true);
    await post(w.ama, `/v1/me/videos/${w.first}/settings`, { saveable: false });
    expect(await saveable()).toBe(false);
  });

  it('a new account’s first public YuhDuets are looked at by a person after the yes', async () => {
    const w = await world();
    const id = await asked(w);
    await db.query('UPDATE video_posts SET reviewed_by = NULL WHERE id = $1', [id]);
    await post(w.ama, `/v1/duets/${id}/answer`, { yes: true });
    expect(await shown(id)).toEqual({ status: 'review', visibility: 'everyone' });
  });

  it('keeps no more than three waiting for one creator', async () => {
    const w = await world();
    for (let i = 0; i < 3; i++) await asked(w);
    expect((await get(w.kofi, `/v1/videos/${w.first}/duet`)).json().error?.message ?? (await get(w.kofi, `/v1/videos/${w.first}/duet`)).body).toContain('waiting for this creator');
  });
});
