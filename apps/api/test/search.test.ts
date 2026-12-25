/** Search for people and videos (build session M1): the one search rule, never across a block, only what you may watch. */
import { findMatches } from '@yuhshi/registers/find';
import { readWaiting, resetSearchMemory, searchTerms } from '../src/modules/search';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { MemoryFileStore, MemoryVault, TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { hashToken } from '../src/auth';
import { buildServer, type AppContext } from '../src/server';
import { unseal } from '../src/seal';

const DAY = 86_400_000;
const START = '2026-12-01T10:00:00.000Z';
let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let files: MemoryFileStore;
let clock = new Date(START);
let ctx: AppContext;

beforeEach(async () => {
  clock = new Date(START);
  resetSearchMemory();
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  files = new MemoryFileStore();
  const options = { db, providers: { email: mail, ageCheck: new TestAgeCheckProvider(), payments: new TestPaymentsProvider(), textMessages: new TestTextMessageProvider(), imageScan: new TestImageScanner() }, siteOrigin: 'https://yuhshi.com', now: () => clock, files };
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
async function person(username: string, name: string, more: { checked?: boolean; script?: string } = {}): Promise<Who> {
  const w = await signIn(`${username}@example.com`);
  await db.query('UPDATE users SET display_name = $2, real_name = $3, country = $4, age_checked_at = $5, display_name_script = $6 WHERE id = $1', [w.id, name, 'Zebulon Hidden', 'CM', more.checked === false ? null : clock.toISOString(), more.script ?? null]);
  await db.query("INSERT INTO usernames (name, owner_id, status, claimed_at) VALUES ($1, $2, 'current', now())", [username, w.id]);
  return w;
}
async function video(owner: string, title: string | null, more: { visibility?: string; status?: string; format?: string; topic?: string; tags?: string[]; except?: string[] } = {}) {
  const id = newId('video');
  clock = new Date(clock.getTime() + 1000);
  await db.query("INSERT INTO video_posts (id, owner_id, format, status, visibility, comments, hold_comments, open_to_requests, title, seconds, width, height, copies, created_at, posted_at, topic, hashtags, except_ids) VALUES ($1, $2, $3, $4, $5, 'everyone', false, false, $6, 10, 720, 1280, '{}', $7, $7, $8, $9, $10)", [id, owner, more.format ?? 'glints', more.status ?? 'posted', more.visibility ?? 'everyone', title, clock.toISOString(), more.topic ?? null, more.tags ?? [], more.except ?? []]);
  return id;
}
const find = async (w: Who, words: string) => (await call('POST', '/v1/search', w.token, { words })).json() as { ok: boolean; code?: string; people: { userId: string; displayName: string; username: string; keepingUp: boolean }[]; videos: { id: string; title: string | null }[]; more: { people: boolean; videos: boolean } };
const names = async (w: Who, words: string) => (await find(w, words)).people.map((p) => p.displayName);
const block = (a: Who, b: Who) => db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [a.id, b.id, clock.toISOString()]);
const keepUp = (a: Who, b: Who) => db.query('INSERT INTO keep_up (user_id, creator_id, at) VALUES ($1, $2, $3)', [a.id, b.id, clock.toISOString()]);

describe('people', () => {
  it('finds by the start of a word of the name or username, first names first, the people you keep up with before others', async () => {
    const me = await person('me.test', 'Lucía Torres');
    await person('kwame.b', 'Kwame Boateng');
    const kofi = await person('kofi.kwame', 'Kofi Mensah');
    const last = await person('other', 'Yaw Kwame');
    const zuri = await person('zuri', 'Kwame Zuri', { script: 'كوامي' });
    expect(await names(me, 'kwa')).toEqual(['Kwame Boateng', 'Kwame Zuri', 'Yaw Kwame', 'Kofi Mensah']);
    await keepUp(me, zuri);
    expect(await names(me, 'KWÁME')).toEqual(['Kwame Zuri', 'Kwame Boateng', 'Yaw Kwame', 'Kofi Mensah']);
    expect(await names(me, 'كوا')).toEqual(['Kwame Zuri']);
    expect(await names(me, 'wame')).toEqual([]);
    expect(await names(me, 'k')).toEqual([]);
    expect(await names(me, 'luc')).toEqual([]);
    expect((await find(me, '@kofi.kwame')).people[0]!.userId).toBe(kofi.id);
    // A changed name is found at once, and the one before is not.
    await db.query("UPDATE users SET display_name = 'Efua Sarpong' WHERE id = $1", [last.id]);
    expect(await names(me, 'efua')).toEqual(['Efua Sarpong']);
    expect(await names(me, 'yaw')).toEqual([]);
  });
  it('never finds anyone blocked either way, and never says so', async () => {
    const [ama, ben, cleo] = [await person('ama', 'Ama Owusu'), await person('ben', 'Ben Ama'), await person('cleo', 'Cleo')];
    await video(ama.id, 'Ama cooks');
    await block(ama, ben);
    for (const words of ['ama', '@ama', 'ama cooks']) expect(await find(ben, words)).toMatchObject({ ok: true, people: [], videos: [], more: { people: false } });
    expect(await names(ama, 'ben')).toEqual([]);
    expect((await find(cleo, 'ama')).people).toHaveLength(2);
  });
  it('never finds by a real name, and someone not age-checked only by the whole @username', async () => {
    const me = await person('me.test', 'Lucía');
    const fresh = await person('new.one', 'Kwame New', { checked: false });
    expect(await names(me, 'zebulon')).toEqual([]);
    expect(await names(me, 'kwame')).toEqual([]);
    expect((await find(me, '@new.one')).people.map((p) => p.userId)).toEqual([fresh.id]);
  });
  it('leaves out someone who switched off being found by name, except for the whole @username', async () => {
    const [me, ama] = [await person('me.test', 'Lucía'), await person('ama.o', 'Ama Owusu')];
    expect((await call('GET', '/v1/me/findable', ama.token)).json().on).toBe(true);
    expect((await call('POST', '/v1/me/findable', ama.token, {})).statusCode).toBe(422);
    expect((await call('POST', '/v1/me/findable', ama.token, { on: false })).json().on).toBe(false);
    for (const words of ['ama', 'owusu', 'ama.']) expect(await names(me, words)).toEqual([]);
    expect(await names(me, '@ama.o')).toEqual(['Ama Owusu']);
    await call('POST', '/v1/me/findable', ama.token, { on: true });
    expect(await names(me, 'ama')).toEqual(['Ama Owusu']);
  });
  it('forgets someone who is leaving', async () => {
    const [me, ama] = [await person('me.test', 'Lucía'), await person('ama', 'Ama Owusu')];
    await video(ama.id, 'Ama cooks');
    expect(await names(me, 'ama')).toEqual(['Ama Owusu']);
    await db.query('UPDATE sessions SET confirmed_until = $2 WHERE user_id = $1', [ama.id, new Date(clock.getTime() + 600_000).toISOString()]);
    expect((await call('POST', '/v1/me/leaving', ama.token, { lang: 'en' })).statusCode).toBe(200);
    for (const words of ['ama', '@ama']) expect(await find(me, words)).toMatchObject({ people: [], videos: [] });
    await readWaiting(db, 100);
    expect((await db.query("SELECT 1 FROM search_terms WHERE id = $1", [ama.id])).length).toBe(0);
  });
});

describe('videos', () => {
  it('finds by title, translated title, YuhTopic and hashtag, titles first and the newest first', async () => {
    const [me, ama] = [await person('me.test', 'Lucía'), await person('ama', 'Ama')];
    const tag = await video(ama.id, 'Sunday soup', { tags: ['harvest'], topic: 'Street food' });
    const old = await video(ama.id, 'Harvest in Bafoussam');
    const fresh = await video(ama.id, 'Harvest songs');
    const word = await video(ama.id, 'Our harvest');
    const ids = async (q: string) => (await find(me, q)).videos.map((v) => v.id);
    expect(await ids('harv')).toEqual([fresh, old, word, tag]);
    expect(await ids('#harvest')).toEqual([fresh, old, word, tag]);
    expect(await ids('food')).toEqual([tag]);
    await db.query("INSERT INTO video_translations (video_id, lang, title, updated_at) VALUES ($1, 'fr', 'La récolte', now())", [old]);
    expect(await ids('recolte')).toEqual([old]);
    await db.query("UPDATE video_posts SET status = 'removed' WHERE id = $1", [fresh]);
    expect(await ids('harv')).toEqual([old, word, tag]);
  });
  it('finds only what this person may watch, and never a YuhYarn or your own', async () => {
    const [me, ama] = [await person('me.test', 'Lucía'), await person('ama', 'Ama')];
    await video(ama.id, 'Harvest private', { visibility: 'only-me' });
    await video(ama.id, 'Harvest checking', { status: 'checking' });
    await video(ama.id, 'Harvest without you', { except: [me.id] });
    await video(ama.id, 'Harvest today', { format: 'yarns' });
    await video(me.id, 'Harvest mine');
    const close = await video(ama.id, 'Harvest for keep ups', { visibility: 'connected' });
    expect((await find(me, 'harvest')).videos).toEqual([]);
    await keepUp(me, ama);
    expect((await find(me, 'harvest')).videos).toEqual([]);
    await keepUp(ama, me);
    expect((await find(me, 'harvest')).videos.map((v) => v.id)).toEqual([close]);
  });
});

describe('the door', () => {
  it('needs signing in, slows down someone reading out every name, and compares words as the one rule does', async () => {
    expect((await call('POST', '/v1/search', undefined, { words: 'ama' })).statusCode).toBe(401);
    const me = await person('me.test', 'Lucía');
    for (let i = 0; i < 90; i++) await find(me, 'zz');
    expect(await find(me, 'zz')).toMatchObject({ ok: false, code: 'rateLimited' });
    clock = new Date(clock.getTime() + 61_000);
    expect((await find(me, 'zz')).ok).toBe(true);
    for (const name of ["Côte d'Ivoire", 'ama_b.mensah', 'Søren  Ærø', '山田 太郎', 'Zoë-Marie'])
      for (const term of searchTerms([name])) expect(findMatches([name], term, { name: (n) => n })).toEqual([name]);
  });
});

describe('everything else', () => {
  it('finds what each service offers by the start of a word, only what the person may see, never across a block, never once it is gone', async () => {
    const [me, kofi] = [await person('me.test', 'Lucía'), await person('kofi', 'Kofi Mensah')];
    const at = clock.toISOString();
    const later = new Date(clock.getTime() + 86_400_000).toISOString();
    await db.query("INSERT INTO yuh_events (id, host_id, title, topic, place, starts_at, minutes, audience, created_at, updated_at) VALUES ('yev_1', $1, 'Kente weaving live', 'crafts', 'GH', $2, 60, 'public', $3, $3), ('yev_2', $1, 'Kente for friends', 'crafts', 'GH', $2, 60, 'keep-ups', $3, $3)", [kofi.id, later, at]);
    await db.query("INSERT INTO yuh_spaces (id, founder_id, name, type, access, created_at, updated_at) VALUES ('spc_1', $1, 'Kente makers', 'culture', 'open', $2, $2), ('spc_2', $1, 'Kente family', 'culture', 'invitation', $2, $2)", [kofi.id, at]);
    await db.query("INSERT INTO learn_courses (id, code, teacher_id, title, subject, status, created_at, updated_at) VALUES ('crs_1', 'kentecrs', $1, 'Weave your first kente', 'crafts', 'open', $2, $2), ('crs_2', 'draftcrs', $1, 'Kente, unfinished', 'crafts', 'draft', $2, $2)", [kofi.id, at]);
    const got = async (words: string) => ((await find(me, words)) as unknown as { things: Array<{ kind: string; name: string; by: string | null }> }).things.map((t) => `${t.kind}: ${t.name}`);
    expect(await got('kent')).toEqual(['course: Weave your first kente', 'event: Kente weaving live', 'space: Kente makers']);
    expect(await got('ente')).toEqual([]);
    await db.query("UPDATE yuh_events SET cancelled_at = $1 WHERE id = 'yev_1'", [at]);
    await db.query("UPDATE yuh_spaces SET name = 'Weavers of Bonwire' WHERE id = 'spc_1'");
    expect(await got('kent')).toEqual(['course: Weave your first kente']);
    expect(await got('bonw')).toEqual(['space: Weavers of Bonwire']);
    await block(kofi, me);
    expect([...(await got('kent')), ...(await got('bonw'))]).toEqual([]);
  });
});
