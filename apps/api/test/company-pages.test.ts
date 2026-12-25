/** Open roles and newsroom stories on yuhshi.com (registers/company-pages.v1.json): two people for every word, nothing before its time, 410 once taken down. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { MemoryFileStore, TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { buildServer } from '../src/server';

let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let clock: Date;
type Who = { id: string; token: string };
beforeEach(async () => {
  clock = new Date('2026-12-25T10:00:00.000Z');
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  app = await buildServer({ db, providers: { email: mail, ageCheck: new TestAgeCheckProvider(), payments: new TestPaymentsProvider(), textMessages: new TestTextMessageProvider(), imageScan: new TestImageScanner() }, siteOrigin: 'https://yuhshi.com', now: () => clock, files: new MemoryFileStore() } as unknown as Parameters<typeof buildServer>[0]);
});
afterEach(async () => {
  await app.close();
  await db.close();
});
async function staffer(name: string, roles = '{blog}'): Promise<Who> {
  await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email: `${name}@example.com` } });
  const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
  const r = (await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } })).json() as { userId: string; sessionToken: string };
  await db.query('INSERT INTO staff (user_id, roles, added_at) VALUES ($1, $2, now())', [r.userId, roles]);
  await db.query("UPDATE sessions SET method = 'passkey' WHERE user_id = $1", [r.userId]);
  return { id: r.userId, token: r.sessionToken };
}
const call = (method: 'GET' | 'POST' | 'PUT', url: string, w: Who | null, payload?: object) => app.inject({ method, url, ...(w ? { headers: { authorization: `Bearer ${w.token}` } } : {}), ...(payload ? { payload } : {}) });
const BASE = '/internal/v1/company-pages';
const item = async (w: Who, id: string) => ((await call('GET', BASE, w)).json().items as Array<{ id: string; at: string; state: string; mine: boolean }>).find((i) => i.id === id)!;
const act = async (w: Who, id: string, did: string, more: object = {}) => call('POST', `${BASE}/${id}/do`, w, { did, at: (await item(w, id)).at, ...more });
const put = async (w: Who, id: string, d: object) => call('PUT', `${BASE}/${id}`, w, { ...d, at: (await item(w, id)).at });
const pub = (path: string) => call('GET', `/v1/public/${path}`, null);
const slugs = async (word: string) => (await pub(word)).json().items.map((x: { slug: string }) => x.slug);
const ROLE = { title: 'Safety reviewer', summary: 'Read reports from people on YuhShi and decide, kindly and fairly, what happens next.', words: '## What you do\n\nYou read reports.\n\n- You decide\n- You explain', team: 'Safety', place: 'From home', countries: ['NG', 'GH', 'NG', 'x'], hours: 'part', pay: 'US$20 an hour', closes: '2026-12-31' };
const STORY = { title: 'YuhShi opens its newsroom', summary: 'News from YuhShi now has a place of its own, where every story is read by two people first.', words: 'From today, news shows here first.' };
async function made(w: Who, kind: 'role' | 'story', d: object) {
  const id = (await call('POST', BASE, w, { kind })).json().id as string;
  expect((await put(w, id, d)).statusCode).toBe(200);
  return id;
}
async function shown(a: Who, b: Who, kind: 'role' | 'story', d: object) {
  const id = await made(a, kind, d);
  expect((await act(a, id, 'send')).statusCode).toBe(200);
  expect((await act(b, id, 'approve')).statusCode).toBe(200);
  return id;
}

describe('careers and newsroom', () => {
  it('is for staff with the Blog role only', async () => {
    const other = await staffer('other', '{safety}');
    expect((await call('GET', BASE, other)).statusCode).toBe(404);
    expect((await call('GET', BASE, null)).statusCode).toBe(401);
  });

  it('needs a second person, who neither wrote nor sent it', async () => {
    const [a, b, c] = [await staffer('ama'), await staffer('ben'), await staffer('cam')];
    const id = await made(a, 'role', ROLE);
    // Ben changes a word, Cam sends it: none of the three can approve it.
    await put(b, id, { ...ROLE, team: 'Trust' });
    expect((await act(c, id, 'send')).statusCode).toBe(200);
    for (const w of [a, b, c]) expect((await act(w, id, 'approve')).statusCode).toBe(403);
    expect(await slugs('careers')).toEqual([]);
    const d = await staffer('dee');
    expect((await act(d, id, 'approve')).statusCode).toBe(200);
    const [role] = (await pub('careers')).json().items;
    expect(role).toMatchObject({ slug: 'safety-reviewer', team: 'Trust', countries: ['GH', 'NG'], hours: 'part', pay: 'US$20 an hour', closed: false });
    expect(JSON.stringify((await pub('careers/safety-reviewer')).json())).not.toContain(a.id);
  });

  it('says what is missing: a role always says what it pays', async () => {
    const a = await staffer('ama');
    const id = await made(a, 'role', { ...ROLE, pay: ' ' });
    const r = await act(a, id, 'send');
    expect(r.statusCode).toBe(422);
    expect(r.json().message).toContain('pays');
    await put(a, id, { ...ROLE, title: 'Safety Reviewer Wanted' });
    expect((await act(a, id, 'send')).json().message).toContain('sentence case');
  });

  it('closes a role once its last day has ended everywhere', async () => {
    const [a, b] = [await staffer('ama'), await staffer('ben')];
    await shown(a, b, 'role', ROLE);
    clock = new Date('2027-01-01T11:59:00Z');
    expect(await slugs('careers')).toEqual(['safety-reviewer']);
    clock = new Date('2027-01-01T12:00:00Z');
    expect(await slugs('careers')).toEqual([]);
    expect((await pub('careers/safety-reviewer')).json().item.closed).toBe(true);
  });

  it('keeps the approved words while a change waits, and says when it was updated', async () => {
    const [a, b] = [await staffer('ama'), await staffer('ben')];
    const id = await shown(a, b, 'story', STORY);
    clock = new Date('2026-12-27T10:00:00Z');
    await put(b, id, { ...STORY, words: 'New words.' });
    expect((await pub('newsroom/yuhshi-opens-its-newsroom')).json().item).toMatchObject({ words: STORY.words, changedAt: null });
    await act(b, id, 'send');
    expect((await act(b, id, 'approve')).statusCode).toBe(403);
    // Ama wrote the first words, not these, so she can read them now.
    expect((await act(a, id, 'approve')).statusCode).toBe(200);
    expect((await pub('newsroom/yuhshi-opens-its-newsroom')).json().item).toMatchObject({ words: 'New words.', shownAt: '2026-12-25T10:00:00.000Z', changedAt: '2026-12-27T10:00:00.000Z' });
  });

  it('holds a story until its time, as if it did not exist', async () => {
    const [a, b] = [await staffer('ama'), await staffer('ben')];
    await shown(a, b, 'story', { ...STORY, showAt: '2026-12-26T08:00:00Z' });
    expect(await slugs('newsroom')).toEqual([]);
    expect((await pub('newsroom/yuhshi-opens-its-newsroom')).statusCode).toBe(404);
    clock = new Date('2026-12-26T08:00:00Z');
    expect(await slugs('newsroom')).toEqual(['yuhshi-opens-its-newsroom']);
    expect((await pub('newsroom/yuhshi-opens-its-newsroom')).json().item).toMatchObject({ shownAt: '2026-12-26T08:00:00.000Z', changedAt: null });
  });

  it('takes a page down at once, and only an approval brings it back', async () => {
    const [a, b] = [await staffer('ama'), await staffer('ben')];
    const id = await shown(a, b, 'story', STORY);
    expect((await act(a, id, 'take-down', { note: 'Wrong date' })).statusCode).toBe(200);
    expect((await pub('newsroom/yuhshi-opens-its-newsroom')).statusCode).toBe(410);
    expect(await slugs('newsroom')).toEqual([]);
    expect((await act(a, id, 'delete')).statusCode).toBe(409);
    await act(a, id, 'send');
    expect((await act(b, id, 'approve')).statusCode).toBe(200);
    expect(await slugs('newsroom')).toEqual(['yuhshi-opens-its-newsroom']);
    expect((await call('GET', BASE, a)).json().steps.map((s: { did: string }) => s.did)).toEqual(['approve', 'send', 'take-down', 'approve', 'send']);
  });

  it('never approves words that changed after they were read, and needs a reason to send back', async () => {
    const [a, b] = [await staffer('ama'), await staffer('ben')];
    const id = await made(a, 'story', STORY);
    await act(a, id, 'send');
    const seen = (await item(b, id)).at;
    await put(a, id, { ...STORY, words: 'Something else.' });
    await act(a, id, 'send');
    expect((await call('POST', `${BASE}/${id}/do`, b, { did: 'approve', at: seen })).statusCode).toBe(409);
    expect((await act(b, id, 'return')).statusCode).toBe(422);
    expect((await act(b, id, 'return', { note: 'Say when' })).statusCode).toBe(200);
    expect((await item(a, id)).state).toBe('draft');
    expect((await act(a, id, 'delete')).statusCode).toBe(200);
  });

  it('gives two pages with one title two addresses, and keeps an address when the title changes', async () => {
    const [a, b] = [await staffer('ama'), await staffer('ben')];
    const first = await shown(a, b, 'story', STORY);
    await shown(a, b, 'story', STORY);
    expect((await slugs('newsroom')).sort()).toEqual(['yuhshi-opens-its-newsroom', 'yuhshi-opens-its-newsroom-2']);
    await put(a, first, { ...STORY, title: 'YuhShi has a newsroom now' });
    await act(a, first, 'send');
    await act(b, first, 'approve');
    expect((await pub('newsroom/yuhshi-opens-its-newsroom')).json().item.title).toBe('YuhShi has a newsroom now');
  });
});
