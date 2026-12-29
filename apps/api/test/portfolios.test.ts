/** Portfolios (registers/portfolios.v1.json): made piece by piece, seen only by whom the owner chose, checked, reported, on yuhshi.com only when switched on, and gone with the account. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { MemoryFileStore, TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider, type ImageLabel } from '@yuhshi/providers';
import { encodePng } from '@yuhshi/scan';
import { sweepPortfolioPictures } from '../src/portfolios';
import { buildServer, type AppContext } from '../src/server';

let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let scan: TestImageScanner;
let files: MemoryFileStore;
let clock: Date;
const ctx = () => ({ db, files, now: () => clock, providers: { imageScan: scan }, environment: 'test' }) as unknown as AppContext;
const wait = (seconds: number) => void (clock = new Date(clock.getTime() + seconds * 1000));
beforeEach(async () => {
  clock = new Date('2026-12-01T10:00:00.000Z');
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

type Who = { userId: string; name: string; h: { authorization: string } };
async function member(name: string): Promise<Who> {
  await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email: `${name}@example.com` } });
  const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
  const r = (await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } })).json() as { userId: string; sessionToken: string };
  await db.query("UPDATE users SET display_name = $2, country = 'GH', languages = '{en}', email_confirmed_at = $3, phone_confirmed_at = $3, age_checked_at = $3, created_at = '2026-10-01' WHERE id = $1", [r.userId, name, clock.toISOString()]);
  await db.query("DELETE FROM usernames WHERE owner_id = $1", [r.userId]);
  await db.query("INSERT INTO usernames (name, owner_id, status, claimed_at) VALUES ($1, $2, 'current', $3)", [name, r.userId, clock.toISOString()]);
  return { userId: r.userId, name, h: { authorization: `Bearer ${r.sessionToken}` } };
}
const call = (w: Who | null, method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: object) => app.inject({ method, url, headers: w?.h ?? {}, ...(payload ? { payload } : method === 'POST' || method === 'PUT' ? { payload: {} } : {}) });
const picture = async () => Buffer.from(await encodePng({ width: 640, height: 480, data: new Uint8Array(640 * 480 * 4).fill(255) } as never)).toString('base64');
const keepUp = async (a: Who, b: Who) => {
  for (const [x, y] of [[a, b], [b, a]] as const) await db.query('INSERT INTO keep_up (user_id, creator_id, at) VALUES ($1, $2, $3)', [x.userId, y.userId, clock.toISOString()]);
};
async function piece(w: Who, over: object = {}, withPicture = true): Promise<string> {
  const r = await call(w, 'POST', '/v1/portfolios/pieces', { title: 'Labels for a honey maker', about: 'Drawn by hand.', part: 'All the drawings', year: 2025, ...over });
  expect(r.statusCode, r.body).toBe(200);
  const id = r.json().added as string;
  if (withPicture) expect((await call(w, 'POST', `/v1/portfolios/pieces/${id}/pictures`, { data: await picture() })).statusCode).toBe(200);
  return id;
}
const see = (w: Who, of: Who) => call(w, 'GET', `/v1/portfolios/${of.userId}`);
async function video(w: Who, id: string, over: { visibility?: string; except?: string[] } = {}) {
  await db.query("INSERT INTO video_posts (id, owner_id, format, status, visibility, comments, title, seconds, width, height, copies, created_at, posted_at, except_ids) VALUES ($1, $2, 'glints', 'posted', $3, 'everyone', 'Weaving in Lagos', 20, 1080, 1920, '{}', $4, $4, $5)", [id, w.userId, over.visibility ?? 'everyone', clock.toISOString(), over.except ?? []]);
}
async function staffer(name: string): Promise<Who> {
  const s = await member(name);
  await db.query("INSERT INTO staff (user_id, roles, added_at) VALUES ($1, '{content}', $2)", [s.userId, clock.toISOString()]);
  await db.query("UPDATE sessions SET method = 'passkey' WHERE user_id = $1", [s.userId]);
  return s;
}

describe('portfolios', () => {
  it('nobody but its owner sees it until they say who may, and a block closes it with the same words', async () => {
    const [ama, kofi, lena] = [await member('ama'), await member('kofi'), await member('lena')];
    await piece(ama);
    expect((await see(ama, ama)).json().portfolio).toMatchObject({ mine: true, pieces: [{ title: 'Labels for a honey maker', year: 2025 }] });
    expect((await see(kofi, ama)).statusCode).toBe(404);
    await call(ama, 'PUT', '/v1/portfolios/mine', { audience: 'connected' });
    expect((await see(kofi, ama)).statusCode).toBe(404);
    await keepUp(ama, kofi);
    expect((await see(kofi, ama)).statusCode).toBe(200);
    expect((await see(lena, ama)).statusCode).toBe(404);
    expect((await call(lena, 'GET', `/v1/portfolios/${ama.userId}/here`)).json().here).toBe(false);
    await call(ama, 'PUT', '/v1/portfolios/mine', { audience: 'everyone', line: 'Labels people read', kinds: ['design'] });
    const p = (await see(lena, ama)).json().portfolio;
    expect(p).toMatchObject({ line: 'Labels people read', kinds: ['design'] });
    const url = `/v1/portfolios/${ama.userId}/pictures/${p.pieces[0].pictures[0].id}`;
    expect((await call(lena, 'GET', url)).headers['content-type']).toBe('image/webp');
    const none = (await see(lena, kofi)).json();
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [ama.userId, lena.userId, clock.toISOString()]);
    expect((await see(lena, ama)).json()).toEqual(none);
    expect((await call(lena, 'GET', url)).statusCode).toBe(404);
    expect((await call(lena, 'GET', `/v1/portfolios/${ama.userId}/here`)).json().here).toBe(false);
  });

  it('shows something from YuhShi only while everyone can open it, and never to someone it is hidden from', async () => {
    const [ama, kofi, lena] = [await member('ama'), await member('kofi'), await member('lena')];
    await video(ama, 'vid_1', { except: [kofi.userId] });
    await video(ama, 'vid_2', { visibility: 'only-me' });
    await video(kofi, 'vid_3');
    expect((await call(ama, 'GET', '/v1/portfolios/things')).json().things).toEqual([{ kind: 'video', id: 'vid_1', title: 'Weaving in Lagos' }]);
    for (const id of ['vid_2', 'vid_3', 'vid_9']) expect((await call(ama, 'POST', '/v1/portfolios/pieces', { thing: { kind: 'video', id } })).statusCode).toBe(422);
    const made = await call(ama, 'POST', '/v1/portfolios/pieces', { thing: { kind: 'video', id: 'vid_1' } });
    expect(made.json().pieces).toMatchObject([{ title: 'Weaving in Lagos', shown: true }]);
    expect((await call(ama, 'POST', '/v1/portfolios/pieces', { thing: { kind: 'video', id: 'vid_1' } })).statusCode).toBe(409);
    await call(ama, 'PUT', '/v1/portfolios/mine', { audience: 'everyone', onSite: true });
    expect((await see(lena, ama)).json().portfolio.pieces).toHaveLength(1);
    expect((await see(kofi, ama)).json().portfolio.pieces).toEqual([]);
    // Someone is left out, so it isn't for all of the internet either.
    expect((await call(null, 'GET', '/v1/public/people/ama/portfolio')).json().portfolio.pieces).toEqual([]);
    await db.query("UPDATE video_posts SET visibility = 'only-me' WHERE id = 'vid_1'");
    expect((await see(lena, ama)).json().portfolio.pieces).toEqual([]);
    expect((await call(ama, 'GET', '/v1/portfolios/mine')).json().pieces[0]).toMatchObject({ shown: false, thing: { open: false } });
  });

  it('refuses contact details, wrong years and too much, and keeps the order its owner gives', async () => {
    const ama = await member('ama');
    const bad = async (over: object) => (await call(ama, 'POST', '/v1/portfolios/pieces', { title: 'A poster', ...over })).json().field;
    expect(await bad({ title: ' ' })).toBe('title');
    expect(await bad({ year: 2027 })).toBe('year');
    expect(await bad({ about: 'Write to me at ama@example.com' })).toBe('about');
    const [a, b, c] = [await piece(ama, { title: 'First' }), await piece(ama, { title: 'Second' }), await piece(ama, { title: 'Third' })];
    const titles = async () => (await see(ama, ama)).json().portfolio.pieces.map((p: { title: string }) => p.title);
    expect(await titles()).toEqual(['Third', 'Second', 'First']);
    expect((await call(ama, 'PUT', '/v1/portfolios/order', { ids: [a, c] })).statusCode).toBe(409);
    await call(ama, 'PUT', '/v1/portfolios/order', { ids: [a, c, b] });
    expect(await titles()).toEqual(['First', 'Third', 'Second']);
    await piece(ama, { title: 'Fourth' });
    expect(await titles()).toEqual(['Fourth', 'First', 'Third', 'Second']);
    const kofi = await member('kofi');
    expect((await call(kofi, 'PUT', `/v1/portfolios/pieces/${a}`, { title: 'Mine now' })).statusCode).toBe(404);
    expect((await call(kofi, 'DELETE', `/v1/portfolios/pieces/${a}`)).statusCode).toBe(200);
    expect(await titles()).toHaveLength(4);
    await db.query('UPDATE users SET age_checked_at = NULL WHERE id = $1', [kofi.userId]);
    expect((await call(kofi, 'POST', '/v1/portfolios/pieces', { title: 'A poster' })).statusCode).toBe(403);
  });

  it('a picture shows only after the check, a doubtful one after a person, and its files go with it', async () => {
    const [ama, kofi, staff] = [await member('ama'), await member('kofi'), await staffer('staff')];
    await call(ama, 'PUT', '/v1/portfolios/mine', { audience: 'everyone' });
    const id = await piece(ama, {}, false);
    const add = async () => call(ama, 'POST', `/v1/portfolios/pieces/${id}/pictures`, { data: await picture() });
    const shown = async () => (await see(kofi, ama)).json().portfolio.pieces.length;
    scan.set('down');
    expect((await add()).json().pieces[0].pictures).toMatchObject([{ shown: false }]);
    expect(await shown()).toBe(0);
    await sweepPortfolioPictures(ctx());
    expect(await shown()).toBe(1);
    scan.set(['violence'] satisfies ImageLabel[]);
    const waiting = (await add()).json().pieces[0].pictures[1].id;
    expect((await call(kofi, 'GET', `/v1/portfolios/${ama.userId}/pictures/${waiting}`)).statusCode).toBe(404);
    expect((await call(ama, 'GET', '/internal/v1/portfolios')).statusCode).toBe(404);
    expect((await call(staff, 'GET', '/internal/v1/portfolios')).json().pictures).toMatchObject([{ id: waiting, owner: 'ama' }]);
    expect((await call(staff, 'GET', `/internal/v1/portfolios/pictures/${waiting}`)).statusCode).toBe(200);
    expect((await call(staff, 'POST', `/internal/v1/portfolios/pictures/${waiting}`, { did: 'refuse' })).json().pictures).toEqual([]);
    expect((await call(ama, 'GET', '/v1/portfolios/mine')).json().pieces[0].pictures).toHaveLength(1);
    await call(ama, 'DELETE', `/v1/portfolios/pieces/${id}`);
    expect([...(files as unknown as { files: Map<string, unknown> }).files.keys()].filter((k) => k.startsWith('portfolios/'))).toEqual([]);
  });

  it('a reported piece is looked at by a person; taken down it shows to nobody, and comes back changed', async () => {
    const [ama, kofi, staff] = [await member('ama'), await member('kofi'), await staffer('staff')];
    await call(ama, 'PUT', '/v1/portfolios/mine', { audience: 'everyone' });
    const id = await piece(ama);
    expect((await call(ama, 'POST', `/v1/portfolios/${ama.userId}/report`, { reason: 'scam', piece: id })).statusCode).toBe(422);
    const report = () => call(kofi, 'POST', `/v1/portfolios/${ama.userId}/report`, { reason: 'scam', piece: id, note: 'I drew this one.' });
    expect((await report()).statusCode).toBe(200);
    const desk = async () => (await call(staff, 'GET', '/internal/v1/portfolios')).json().reported;
    const [r] = await desk();
    expect(r).toMatchObject({ id, owner: 'ama', piece: { title: 'Labels for a honey maker' }, reports: [{ note: 'I drew this one.' }] });
    wait(5);
    await call(staff, 'POST', `/internal/v1/portfolios/${id}`, { did: 'keep', at: r.at });
    expect(await desk()).toEqual([]);
    wait(5);
    await report();
    expect((await call(staff, 'POST', `/internal/v1/portfolios/${id}`, { did: 'take-down', at: r.at })).json().field).toBe('reason');
    await call(staff, 'POST', `/internal/v1/portfolios/${id}`, { did: 'take-down', reason: 'not-theirs', at: r.at });
    expect((await see(kofi, ama)).json().portfolio.pieces).toEqual([]);
    expect((await call(ama, 'GET', '/v1/portfolios/mine')).json().pieces[0]).toMatchObject({ off: 'not-theirs', shown: false });
    expect((await db.query("SELECT 1 FROM notifications WHERE user_id = $1 AND kind = 'portfolio-answered'", [ama.userId]))).toHaveLength(1);
    await call(ama, 'PUT', `/v1/portfolios/pieces/${id}`, { year: 2024 });
    expect((await see(kofi, ama)).json().portfolio.pieces).toEqual([]);
    await call(ama, 'PUT', `/v1/portfolios/pieces/${id}`, { part: 'The lettering; Yaw drew the bees' });
    expect((await see(kofi, ama)).json().portfolio.pieces).toHaveLength(1);
  });

  it('is on yuhshi.com only while its owner has it there, without the country, and never in search', async () => {
    const ama = await member('ama');
    await piece(ama);
    const page = () => call(null, 'GET', '/v1/public/people/ama/portfolio');
    expect((await call(ama, 'PUT', '/v1/portfolios/mine', { onSite: true })).statusCode).toBe(409);
    expect((await page()).statusCode).toBe(404);
    const on = await call(ama, 'PUT', '/v1/portfolios/mine', { audience: 'everyone', onSite: true });
    expect(on.json().portfolio.link).toBe('https://yuhshi.com/@ama/portfolio');
    const body = (await page()).json();
    expect(body).toMatchObject({ index: false, portfolio: { username: 'ama', pieces: [{ title: 'Labels for a honey maker' }] } });
    // The country as a value of its own: a random id can hold the same two letters.
    expect(JSON.stringify(body)).not.toMatch(/"GH"|Ghana|"country"|usr_/);
    const pic = `/v1/public/people/ama/portfolio/pictures/${body.portfolio.pieces[0].pictures[0].id}`;
    expect((await call(null, 'GET', pic)).statusCode).toBe(200);
    await call(ama, 'PUT', '/v1/portfolios/mine', { audience: 'connected' });
    expect((await page()).statusCode).toBe(404);
    expect((await call(null, 'GET', pic)).statusCode).toBe(404);
    // Everyone again: it doesn't go back on the internet by itself.
    await call(ama, 'PUT', '/v1/portfolios/mine', { audience: 'everyone' });
    expect((await page()).statusCode).toBe(404);
  });
});
