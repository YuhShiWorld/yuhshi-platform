/** YuhCheck: links, someone's own files, their own things waiting or stopped, and the safety team's list of sites (registers/yuhcheck.v1.json). */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { MemoryFileStore, MemoryVault, TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider, vaultName } from '@yuhshi/providers';
import { yuhcheck } from '@yuhshi/registers/yuhcheck';
import { TEST_VIRUS, TestFileScanner } from '../src/market/file-scan';
import { sweepYuhcheck } from '../src/modules/yuhcheck';
import { buildServer, type AppContext } from '../src/server';

let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let vault: MemoryVault;
let clock: Date;
let pages: Record<string, { status: number; location?: string }>;
let read: string[];
let asked: string[];
let harmful: string[];
let down: boolean;
let providers: AppContext['providers'];
beforeEach(async () => {
  clock = new Date('2026-12-24T10:00:00.000Z');
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  vault = new MemoryVault();
  [pages, read, asked, harmful, down] = [{}, [], [], [], false];
  providers = { email: mail, ageCheck: new TestAgeCheckProvider(), payments: new TestPaymentsProvider(), textMessages: new TestTextMessageProvider(), imageScan: new TestImageScanner() } as never;
  app = await buildServer({
    db, providers, vault, siteOrigin: 'https://yuhshi.com', now: () => clock, files: new MemoryFileStore(),
    pageFetch: async (url) => {
      read.push(url);
      const p = pages[url] ?? { status: 200 };
      return { status: p.status, type: 'text/html', location: p.location ?? null, bytes: new Uint8Array() } as never;
    },
    fetch: (async (url: string) => {
      const uri = new URL(url).searchParams.get('uri')!;
      asked.push(uri);
      return { ok: !down, status: down ? 500 : 200, json: async () => (harmful.includes(uri) ? { threat: { threatTypes: ['MALWARE'] } } : {}) };
    }) as never,
  });
});
afterEach(async () => {
  await app.close();
  await db.close();
});

type T = { userId: string; sessionToken: string };
const auth = (w: T) => ({ authorization: `Bearer ${w.sessionToken}` });
const get = (w: T, url: string) => app.inject({ method: 'GET', url, headers: auth(w) });
const send = (w: T, url: string, payload: object = {}) => app.inject({ method: 'POST', url, headers: auth(w), payload });
async function member(name: string): Promise<T> {
  await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email: `${name}@example.com` } });
  return (await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token: mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]! } })).json() as T;
}
async function staffer(name: string): Promise<T> {
  const s = await member(name);
  await db.query("INSERT INTO staff (user_id, roles, added_at) VALUES ($1, '{safety}', now())", [s.userId]);
  await db.query("UPDATE sessions SET method = 'passkey' WHERE user_id = $1", [s.userId]);
  return s;
}
const link = async (w: T, url: string) => (await send(w, '/v1/yuhcheck/links', { url })).json();
const connect = () => vault.put(vaultName('google-web-risk', 'test', 'apiKey'), 'k');

describe('links', () => {
  it('YuhShi’s own addresses are never asked about, and others start as unknown', async () => {
    const ama = await member('ama');
    expect(await link(ama, 'yuhshi.com/blog')).toMatchObject({ ours: true, check: null });
    expect(await link(ama, 'https://app.yuhshi.com/')).toMatchObject({ ours: true });
    expect(await link(ama, 'https://www.example.com/a?b=1')).toMatchObject({ url: 'https://www.example.com/a?b=1', check: { result: 'unknown', host: 'example.com', because: null, notes: [] } });
    for (const bad of ['', 'hello', 'javascript:alert(1)', 'data:text/html,x', 'mailto:a@example.com', 'file:///etc/passwd']) expect((await send(ama, '/v1/yuhcheck/links', { url: bad })).statusCode, bad).toBe(422);
    expect((await app.inject({ method: 'POST', url: '/v1/yuhcheck/links', payload: { url: 'example.com' } })).statusCode).toBe(401);
  });
  it('blocks what an address gives away by itself, without reading it', async () => {
    const ama = await member('ama');
    const why = async (u: string) => (await link(ama, u)).check;
    expect(await why('https://yuhshi-login.com/a')).toMatchObject({ result: 'blocked', because: 'look-alike' });
    expect(await why('https://yuhsh1.net')).toMatchObject({ because: 'look-alike' });
    expect(await why('https://уuhshi.com')).toMatchObject({ because: 'look-alike' });
    expect(await why('https://yuhshi.com@evil.example/')).toMatchObject({ because: 'hidden-parts' });
    expect(await why('http://192.168.1.10/a')).toMatchObject({ because: 'number-address' });
    expect(await why('http://[::1]/')).toMatchObject({ because: 'number-address' });
    expect(await why('https://bit.ly/x')).toMatchObject({ because: 'hides-where' });
    expect(await why('https://wa.me/123')).toMatchObject({ because: 'people-meet' });
    expect(read).toEqual([]);
  });
  it('says what to look at closely, and never says checked for it', async () => {
    await connect();
    const ama = await member('ama');
    expect((await link(ama, 'http://example.com')).check).toMatchObject({ result: 'checked', notes: ['not-private'] });
    expect((await link(ama, 'https://yuushi.com')).check).toMatchObject({ result: 'unknown', notes: ['nearly-ours'] });
    expect((await link(ama, 'https://gооgle.com')).check).toMatchObject({ result: 'unknown', notes: ['other-letters'] });
  });
  it('follows an address to its end and checks that too', async () => {
    const ama = await member('ama');
    pages['https://news.example/a'] = { status: 302, location: 'https://shop.example/b' };
    expect((await link(ama, 'https://news.example/a')).check).toMatchObject({ result: 'unknown', notes: ['goes-on'], to: 'shop.example' });
    pages['https://news.example/c'] = { status: 301, location: 'https://bit.ly/x' };
    expect((await link(ama, 'https://news.example/c')).check).toMatchObject({ result: 'blocked', because: 'hides-where', to: 'bit.ly' });
  });
  it('Google Web Risk hears only the address without its question part, once a day, and its word blocks', async () => {
    await connect();
    harmful = ['https://bad.example/x'];
    const ama = await member('ama');
    expect((await link(ama, 'https://good.example/p?token=secret#me')).check.result).toBe('checked');
    expect(asked).toEqual(['https://good.example/p']);
    await link(ama, 'https://good.example/p?token=secret');
    expect(asked).toHaveLength(1);
    expect((await link(ama, 'https://bad.example/x')).check).toMatchObject({ result: 'blocked', because: 'known-harmful' });
    // Not answering is never taken for a yes.
    down = true;
    expect((await link(ama, 'https://other.example/')).check.result).toBe('unknown');
    // Nothing kept says who asked or which address it was.
    const kept = JSON.stringify(await db.query('SELECT * FROM check_links'));
    expect(kept).not.toContain('good.example');
    expect(kept).not.toContain(ama.userId);
    clock = new Date(clock.getTime() + 25 * 3_600_000);
    await sweepYuhcheck({ db, now: () => clock } as unknown as AppContext);
    expect(await db.query('SELECT 1 FROM check_links')).toEqual([]);
  });
  it('holds back someone asking about many links at once', async () => {
    const ama = await member('ama');
    for (let i = 0; i < yuhcheck.links.perMinute; i++) await link(ama, 'https://bit.ly/x');
    expect((await send(ama, '/v1/yuhcheck/links', { url: 'https://bit.ly/x' })).statusCode).toBe(429);
  });
});

describe('the safety team’s sites', () => {
  it('one person blocks at once; trusting or undoing needs a second', async () => {
    const [ama, kwame, esi] = [await member('ama'), await staffer('kwame'), await staffer('esi')];
    await link(ama, 'https://www.trick.example/a');
    expect((await send(ama, '/v1/yuhcheck/sites/report', { url: 'https://www.trick.example/a?id=9' })).json()).toMatchObject({ ok: true });
    expect((await get(ama, '/internal/v1/yuhcheck')).statusCode).toBe(404);
    const desk = (await get(kwame, '/internal/v1/yuhcheck')).json();
    expect(desk.reported).toMatchObject([{ host: 'trick.example', people: 1, urls: ['https://www.trick.example/a'] }]);
    expect(JSON.stringify(desk)).not.toContain(ama.userId);
    const does = (w: T, d: string, site = 'trick.example', why = 'Asks for passwords') => send(w, '/internal/v1/yuhcheck/sites', { site, does: d, why });
    expect((await does(kwame, 'block', 'trick.example', '')).statusCode).toBe(422);
    expect((await does(kwame, 'block', 'yuhshi.com')).statusCode).toBe(422);
    await does(kwame, 'block');
    // From that moment, also what was asked before, and every part of the site.
    expect((await link(ama, 'https://www.trick.example/a')).check).toMatchObject({ result: 'blocked', because: 'reported' });
    expect((await link(ama, 'https://pay.trick.example')).check.result).toBe('blocked');
    expect((await get(ama, `/v1/link-previews?url=${encodeURIComponent('https://trick.example/a')}`)).json().preview).toBeNull();
    expect((await get(kwame, '/internal/v1/yuhcheck')).json().reported).toEqual([]);
    await does(kwame, 'ask-off');
    expect((await does(kwame, 'agree')).statusCode).toBe(403);
    expect((await link(ama, 'https://trick.example')).check.result).toBe('blocked');
    expect((await does(esi, 'agree')).statusCode).toBe(200);
    expect((await link(ama, 'https://trick.example')).check.result).toBe('unknown');
    await does(esi, 'ask-trust', 'library.example', 'A public library');
    expect((await link(ama, 'https://library.example')).check.result).toBe('unknown');
    await does(kwame, 'agree', 'library.example');
    expect((await link(ama, 'https://library.example')).check.result).toBe('checked');
    expect((await db.query<{ did: string }>('SELECT did FROM check_site_steps ORDER BY id')).map((s) => s.did)).toEqual(['blocked', 'ask-off', 'taken off', 'ask-trust', 'trusted']);
  });
});

describe('someone’s own files and things', () => {
  const put = (w: T, body: Buffer) => app.inject({ method: 'POST', url: '/v1/yuhcheck/files?ext=pdf', headers: { ...auth(w), 'content-type': 'application/octet-stream' }, payload: body });
  it('says so while the virus check isn’t connected', async () => {
    const ama = await member('ama');
    expect((await put(ama, Buffer.from('x'))).json()).toMatchObject({ ok: false, code: 'notOpenYet' });
    const all = (await get(ama, '/v1/yuhcheck')).json();
    expect(all).toMatchObject({ mine: [], running: { files: false, links: false, age: false, pictures: true, 'check-ins': true } });
    expect(Object.keys(all.running).sort()).toEqual(yuhcheck.checks.map((c) => c.id).sort());
  });
  it('checks a file, forgets it, and tells nobody else', async () => {
    (providers as { fileScan?: unknown }).fileScan = new TestFileScanner();
    const [ama, kofi] = [await member('ama'), await member('kofi')];
    const bad = (await put(ama, Buffer.from(`a${TEST_VIRUS}`))).json();
    expect(bad.state).toBe('waiting');
    expect((await get(ama, `/v1/yuhcheck/files/${bad.id}`)).json().state).toBe('harmful');
    expect((await get(kofi, `/v1/yuhcheck/files/${bad.id}`)).statusCode).toBe(404);
    const good = (await put(ama, Buffer.from('hello'))).json();
    expect((await get(ama, `/v1/yuhcheck/files/${good.id}`)).json().state).toBe('clean');
    for (let i = 2; i < yuhcheck.own.perDay; i++) await put(ama, Buffer.from('x'));
    expect((await put(ama, Buffer.from('x'))).statusCode).toBe(429);
    clock = new Date(clock.getTime() + 25 * 3_600_000);
    await sweepYuhcheck({ db, now: () => clock } as unknown as AppContext);
    expect(await db.query('SELECT 1 FROM check_files')).toEqual([]);
  });
  it('shows someone only their own things that wait or were stopped', async () => {
    const [ama, kofi] = [await member('ama'), await member('kofi')];
    const post = (id: string, who: T, status: string) => db.query("INSERT INTO video_posts (id, owner_id, format, status, visibility, comments, title, seconds, width, height, copies, created_at) VALUES ($1, $2, 'glints', $3, 'everyone', 'everyone', $1, 10, 720, 1280, '{}', $4)", [id, who.userId, status, clock.toISOString()]);
    await post('v1', ama, 'checking');
    await post('v2', ama, 'removed');
    await post('v3', ama, 'posted');
    await post('v4', kofi, 'checking');
    expect((await get(ama, '/v1/yuhcheck')).json().mine).toEqual([{ kind: 'video', id: 'v2', name: 'v2', state: 'stopped' }, { kind: 'video', id: 'v1', name: 'v1', state: 'waiting' }]);
  });
});
