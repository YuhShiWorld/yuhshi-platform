/** Exhibitions (registers/exhibitions.v1.json): works hang only with their maker's yes, a person reads each one first, visitors keep the approved one, and a no takes a work down at once. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { MemoryFileStore, TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { encodePng } from '@yuhshi/scan';
import { buildServer } from '../src/server';

let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let scan: TestImageScanner;
let files: MemoryFileStore;
let clock: Date;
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
async function staffer(name: string): Promise<Who> {
  const s = await member(name);
  await db.query("INSERT INTO staff (user_id, roles, added_at) VALUES ($1, '{content}', $2)", [s.userId, clock.toISOString()]);
  await db.query("UPDATE sessions SET method = 'passkey' WHERE user_id = $1", [s.userId]);
  return s;
}

const about = 'Three makers on the paths their grandmothers walked, drawn, carved and woven.';
const mine = async (w: Who) => (await call(w, 'GET', '/v1/exhibitions/mine')).json();
const one = async (w: Who) => (await mine(w)).shows[0];
const save = async (w: Who, works: string[], over: object = {}, id = 'new') => call(w, 'PUT', `/v1/exhibitions/${id}`, { title: 'The way to the well', about, opens: '2026-12-01', closes: null, onSite: false, works: works.map((x) => ({ id: x, label: 'Seen from the hill.' })), at: id === 'new' ? null : (await one(w)).at, ...over });
const send = async (w: Who, more: object = {}) => { const x = await one(w); return call(w, 'POST', `/v1/exhibitions/${x.id}/send`, { at: x.at, ...more }); };
const decide = async (s: Who, did: string, more: object = {}) => { const x = (await call(s, 'GET', '/internal/v1/exhibitions')).json().items[0]; return call(s, 'POST', `/internal/v1/exhibitions/${x.id}`, { did, at: x.at, ...more }); };
const answer = (w: Who, id: string, piece: string, yes: boolean) => call(w, 'POST', `/v1/exhibitions/${id}/works/${piece}/answer`, { yes });
/** Ama's exhibition with two works of hers and one of Kofi's, who said yes; approved by Sena. */
async function open(over: object = {}) {
  const [ama, kofi, lena, sena] = [await member('ama'), await member('kofi'), await member('lena'), await staffer('sena')];
  await keepUp(ama, kofi);
  await call(kofi, 'PUT', '/v1/portfolios/mine', { audience: 'connected' });
  const works = [await piece(ama, { title: 'Clay path' }), await piece(ama, { title: 'Rope and shadow' }), await piece(kofi, { title: 'Carved gourd' })];
  const saved = await save(ama, works, over);
  expect(saved.statusCode, saved.body).toBe(200);
  const id = saved.json().saved as string;
  await answer(kofi, id, works[2]!, true);
  expect((await send(ama)).statusCode).toBe(200);
  expect((await decide(sena, 'approve')).statusCode).toBe(200);
  return { ama, kofi, lena, sena, works, id };
}
const visit = (w: Who, id: string) => call(w, 'GET', `/v1/exhibitions/${id}`);

describe('exhibitions', () => {
  it('asks each maker, says what is missing, and opens only once a person approved it', async () => {
    const [ama, kofi, lena, sena] = [await member('ama'), await member('kofi'), await member('lena'), await staffer('sena')];
    const works = [await piece(ama), await piece(ama, { title: 'Rope' }), await piece(kofi, { title: 'Carved gourd' })];
    // Kofi's portfolio isn't open to Ama: his work can't be asked for.
    expect((await save(ama, works)).json()).toMatchObject({ code: 'invalid', field: 'works' });
    await keepUp(ama, kofi);
    await call(kofi, 'PUT', '/v1/portfolios/mine', { audience: 'connected' });
    expect((await call(ama, 'GET', '/v1/exhibitions/works')).json().people).toMatchObject([{ username: 'kofi' }]);
    expect((await call(lena, 'GET', `/v1/exhibitions/works?from=${kofi.userId}`)).json().works).toEqual([]);
    const id = (await save(ama, works)).json().saved as string;
    expect((await send(ama)).json()).toMatchObject({ code: 'invalid', field: 'works' });
    expect((await mine(kofi)).asked).toMatchObject([{ id, work: 'Carved gourd', answer: 'waiting', by: { username: 'ama' } }]);
    expect(await db.query("SELECT 1 FROM notifications WHERE user_id = $1 AND kind = 'show-asked'", [kofi.userId])).toHaveLength(1);
    expect((await answer(lena, id, works[2]!, true)).statusCode).toBe(404);
    await answer(kofi, id, works[2]!, true);
    await send(ama);
    expect((await visit(lena, id)).statusCode).toBe(404);
    expect((await call(ama, 'GET', '/internal/v1/exhibitions')).statusCode).not.toBe(200);
    expect((await decide(sena, 'approve')).statusCode).toBe(200);
    const list = (await call(lena, 'GET', '/v1/exhibitions')).json();
    expect(list.open).toMatchObject([{ id, title: 'The way to the well', by: { username: 'ama' } }]);
    const x = (await visit(lena, id)).json().exhibition;
    expect(x.works.map((k: { title: string }) => k.title)).toEqual(['Labels for a honey maker', 'Rope', 'Carved gourd']);
    expect(x.works[2]).toMatchObject({ label: 'Seen from the hill.', by: { username: 'kofi' } });
    expect((await call(lena, 'GET', `/v1/exhibitions/${id}/pictures/${x.works[2].pictures[0].id}`)).statusCode).toBe(200);
  });

  it('takes a work down the moment its maker says no, without a word to the curator, and rests with too few', async () => {
    const { ama, kofi, lena, works, id } = await open();
    const pic = (await visit(lena, id)).json().exhibition.works[2].pictures[0].id;
    await answer(kofi, id, works[2]!, false);
    expect((await visit(lena, id)).statusCode).toBe(404);
    expect((await call(lena, 'GET', '/v1/exhibitions')).json().open).toEqual([]);
    expect((await call(lena, 'GET', `/v1/exhibitions/${id}/pictures/${pic}`)).statusCode).toBe(404);
    expect((await call(ama, 'GET', `/v1/exhibitions/${id}/pictures/${pic}`)).statusCode).toBe(404);
    expect((await one(ama)).now).toBe('few');
    expect(await db.query("SELECT 1 FROM notifications WHERE user_id = $1 AND kind = 'show-asked'", [ama.userId])).toHaveLength(0);
    // A no stays a no: saving again doesn't ask again.
    await save(ama, works, {}, id);
    expect((await mine(kofi)).asked).toEqual([]);
  });

  it('keeps showing the approved one while a change waits, and a refusal says why', async () => {
    const { ama, lena, sena, works, id } = await open();
    await save(ama, works, { title: 'Another name' }, id);
    await send(ama);
    expect((await visit(lena, id)).json().exhibition.title).toBe('The way to the well');
    expect((await decide(sena, 'return')).json()).toMatchObject({ code: 'invalid', field: 'reason' });
    await decide(sena, 'return', { reason: 'unclear', note: 'Say whose grandmothers.' });
    expect(await one(ama)).toMatchObject({ state: 'returned', reason: 'unclear', note: 'Say whose grandmothers.', now: 'open' });
    expect((await visit(lena, id)).json().exhibition.title).toBe('The way to the well');
    wait(60);
    await call(lena, 'POST', `/v1/exhibitions/${id}/report`, { reason: 'scam' });
    await decide(sena, 'take-down', { reason: 'not-theirs' });
    expect((await visit(lena, id)).statusCode).toBe(404);
  });

  it('is shut before its first day, after its last and across a block', async () => {
    const { lena, ama, kofi, id } = await open({ opens: '2026-12-03', closes: '2026-12-05' });
    expect((await visit(lena, id)).statusCode).toBe(404);
    expect((await call(lena, 'GET', '/v1/exhibitions')).json()).toMatchObject({ open: [], coming: [{ id, opens: '2026-12-03', cover: null }] });
    wait(2 * 86_400);
    expect((await visit(lena, id)).statusCode).toBe(200);
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [lena.userId, ama.userId, clock.toISOString()]);
    expect((await visit(lena, id)).statusCode).toBe(404);
    expect((await visit(kofi, id)).statusCode).toBe(200);
    wait(3 * 86_400);
    expect((await visit(kofi, id)).statusCode).toBe(404);
  });

  it('is on yuhshi.com only with the curator and every maker, and names nobody beyond a username', async () => {
    const { ama, kofi, sena, works, id } = await open();
    const page = () => call(null, 'GET', `/v1/public/exhibitions/${id}`);
    expect((await page()).statusCode).toBe(404);
    // Kofi said yes to YuhShi, not to yuhshi.com: he is asked again.
    await save(ama, works, { onSite: true }, id);
    expect((await mine(kofi)).asked).toMatchObject([{ answer: 'waiting', onSite: true }]);
    await answer(kofi, id, works[2]!, true);
    await send(ama);
    await decide(sena, 'approve');
    const r = await page();
    expect(r.statusCode).toBe(200);
    expect(r.json().exhibition.works[2].by).toEqual({ username: 'kofi' });
    expect(r.body).not.toMatch(/usr_|"GH"|Ghana|displayName/);
    expect((await call(null, 'GET', '/v1/public/exhibitions')).json().items).toMatchObject([{ id }]);
    expect((await call(null, 'GET', `/v1/public/exhibitions/${id}/pictures/${r.json().exhibition.works[0].pictures[0].id}`)).statusCode).toBe(200);
    await call(ama, 'DELETE', `/v1/exhibitions/${id}`);
    expect((await page()).statusCode).toBe(404);
  });
});
