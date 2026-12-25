/** Shops (registers/shops.v1.json; owner, 2026-12-24): one page with everything a person offers, in the app and on yuhshi.com. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { MemoryFileStore, TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { shopWordsProblem } from '@yuhshi/registers/shops';
import { OPEN_THINGS } from '@yuhshi/registers/yuhdev';
import { buildServer } from '../src/server';

let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let clock: Date;
type Who = { id: string; token: string; name: string };
beforeEach(async () => {
  clock = new Date('2026-12-24T10:00:00.000Z');
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  const translate = { detect: async () => 'fr', translate: async (x: string) => `[en] ${x}` };
  app = await buildServer({ db, providers: { email: mail, ageCheck: new TestAgeCheckProvider(), payments: new TestPaymentsProvider(), textMessages: new TestTextMessageProvider(), imageScan: new TestImageScanner(), translate }, siteOrigin: 'https://yuhshi.com', now: () => clock, files: new MemoryFileStore() } as unknown as Parameters<typeof buildServer>[0]);
});
afterEach(async () => {
  await app.close();
  await db.close();
});
const at = () => clock.toISOString();
const later = (minutes = 1) => void (clock = new Date(clock.getTime() + minutes * 60_000));
async function person(name: string, aged = true): Promise<Who> {
  await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email: `${name}@example.com` } });
  const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
  const r = (await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } })).json() as { userId: string; sessionToken: string };
  await db.query("UPDATE users SET display_name = $2, age_checked_at = $3, country = 'NG' WHERE id = $1", [r.userId, name, aged ? at() : null]);
  await db.query("INSERT INTO usernames (name, owner_id, status, claimed_at) VALUES ($1, $2, 'current', now())", [name, r.userId]);
  return { id: r.userId, token: r.sessionToken, name };
}
async function staffer(name: string): Promise<Who> {
  const s = await person(name);
  await db.query("INSERT INTO staff (user_id, roles, added_at) VALUES ($1, '{content}', now())", [s.id]);
  await db.query("UPDATE sessions SET method = 'passkey' WHERE user_id = $1", [s.id]);
  return s;
}
const call = (method: 'GET' | 'POST' | 'PUT', url: string, w: Who | null, payload?: object) => app.inject({ method, url, ...(w ? { headers: { authorization: `Bearer ${w.token}` } } : {}), ...(payload ? { payload } : {}) });
const get = async (w: Who | null, url: string) => (await call('GET', url, w)).json();
const WORDS = { name: 'Okafor Textiles', line: 'Tissus et motifs de Lagos', about: 'Je dessine des motifs à la main.' };
const save = (w: Who, over: object = {}) => call('PUT', '/v1/shops/mine', w, { ...WORDS, ...over });
async function decide(s: Who, did: string, more: object = {}) {
  const i = (await get(s, '/internal/v1/shops')).items[0];
  return call('POST', `/internal/v1/shops/${i.code}`, s, { did, at: i.at, ...more });
}
const told = async (w: Who) => (await db.query("SELECT 1 FROM notifications WHERE user_id = $1 AND kind = 'shop-answered'", [w.id])).length;
/** A shop whose words are approved. */
async function shop(w: Who, s: Who): Promise<string> {
  await save(w);
  expect((await decide(s, 'approve')).statusCode).toBe(200);
  return (await db.query<{ code: string }>('SELECT code FROM shops WHERE user_id = $1', [w.id]))[0]!.code;
}
/** One of each thing, on sale; `site`: which of them are on yuhshi.com. */
async function offers(w: Who, n: number, site = true) {
  const live = (title: string) => JSON.stringify({ title, name: title, line: 'x', about: 'x', category: 'design', languages: ['en'], pictures: [], files: [], prices: { free: true }, price: { free: true }, from_price: null, days: null, kind: 'mini-app', uses: [] });
  const c = (k: string) => `${k}${'abcdefgh'[n]}2345xy`;
  await db.query("INSERT INTO market_sellers (user_id, identity_at, payout_at, approved_at) VALUES ($1, $2, $2, $2)", [w.id, at()]);
  await db.query("INSERT INTO market_listings (id, owner_id, code, category, title, state, live, searchable, listed_at, created_at, updated_at) VALUES ($1, $2, $3, 'fonts', 'Item', 'listed', $4, $5, $6, $6, $6)", [newId('listing'), w.id, c('k'), live(`Item ${w.name}`).replace('"design"', '"fonts"'), site, at()]);
  await db.query("INSERT INTO store_developers (user_id, name, rules_at) VALUES ($1, $2, $3)", [w.id, w.name, at()]);
  await db.query("INSERT INTO store_apps (id, owner_id, code, kind, category, name, state, live, searchable, listed_at, created_at, updated_at) VALUES ($1, $2, $3, 'mini-app', 'tools', 'App', 'listed', $4, $5, $6, $6, $6)", [newId('app'), w.id, c('m'), live(`App ${w.name}`).replace('"design"', '"tools"'), site, at()]);
  await db.query("INSERT INTO work_services (id, owner_id, code, category, title, about, live, state, searchable, listed_at, created_at, updated_at) VALUES ($1, $2, $3, 'design', 'x', 'x', $4, 'listed', $5, $6, $6, $6)", [newId('workService'), w.id, c('p'), live(`Service ${w.name}`), site, at()]);
  await db.query("INSERT INTO learn_courses (id, code, teacher_id, title, subject, status, searchable, opened_at, created_at, updated_at) VALUES ($1, $2, $3, $4, 'language', 'open', $5, $6, $6, $6)", [newId('course'), c('r'), w.id, `Course ${w.name}`, site, at()]);
  const x = newId('experience');
  await db.query("INSERT INTO explore_experiences (id, host_id, title, kind, minutes, group_size, audience, created_at, updated_at) VALUES ($1, $2, $3, 'music', 60, 5, 'public', $4, $4)", [x, w.id, `Experience ${w.name}`, at()]);
  await db.query('INSERT INTO explore_sessions (id, experience_id, starts_at, created_at) VALUES ($1, $2, $3, $4)', [newId('exploreSession'), x, new Date(clock.getTime() + 86_400_000).toISOString(), at()]);
  await db.query("INSERT INTO yuh_events (id, host_id, title, topic, starts_at, minutes, audience, created_at, updated_at) VALUES ($1, $2, $3, 'music', $4, 60, 'public', $5, $5)", [newId('event'), w.id, `Event ${w.name}`, new Date(clock.getTime() + 86_400_000).toISOString(), at()]);
}

describe('the words of a shop', () => {
  it('are checked by a person before anyone sees them, and changed words again', async () => {
    const [ama, kofi, staff] = [await person('ama'), await person('kofi'), await staffer('esi')];
    expect(await get(ama, '/v1/shops/mine')).toMatchObject({ ageChecked: true, shop: null });
    expect((await save(ama)).json().shop).toMatchObject({ state: 'waiting', shown: false, onSite: false, link: null });
    // Until then it is there under her own name.
    expect((await get(kofi, `/v1/shops/${ama.id}`)).shop).toMatchObject({ name: null, line: null, mine: false, by: { username: 'ama', country: 'NG' } });
    expect((await decide(staff, 'approve')).json()).toMatchObject({ items: [], steps: [{ did: 'approve', by: 'esi' }] });
    expect(await told(ama)).toBe(1);
    expect((await get(kofi, `/v1/shops/${ama.id}`)).shop).toMatchObject(WORDS);
    // New words wait; the approved ones stay.
    later();
    expect((await save(ama, { line: 'New line' })).json().shop).toMatchObject({ state: 'waiting', shown: true });
    expect((await get(staff, '/internal/v1/shops')).items[0]).toMatchObject({ words: { line: 'New line' }, before: { line: WORDS.line } });
    expect((await get(kofi, `/v1/shops/${ama.id}`)).shop.line).toBe(WORDS.line);
    // Declined with a reason; the approved words again need nobody.
    expect((await decide(staff, 'decline')).statusCode).toBe(422);
    expect((await decide(staff, 'decline', { reason: 'unclear' })).statusCode).toBe(200);
    expect((await get(ama, '/v1/shops/mine')).shop).toMatchObject({ state: 'declined', reason: 'unclear', shown: true });
    later();
    expect((await save(ama)).json().shop).toMatchObject({ state: 'listed', reason: null });
    expect((await get(staff, '/internal/v1/shops')).items).toEqual([]);
  });
  it('never share contact details or use YuhShi’s name, and are for adults', async () => {
    const [ama, young] = [await person('ama'), await person('young', false)];
    expect((await save(young)).statusCode).toBe(403);
    for (const [over, field] of [[{ name: 'A' }, 'name'], [{ name: 'YuhShi Official' }, 'name'], [{ name: 'Yuh-Sh1 store' }, 'name'], [{ line: 'WhatsApp +234 803 555 0123' }, 'line'], [{ about: 'See https://example.com' }, 'about'], [{ name: 'x'.repeat(41) }, 'name'], [{ line: 'x'.repeat(81) }, 'line']] as const) {
      const r = await save(ama, over);
      expect([r.statusCode, r.json().field]).toEqual([422, field]);
    }
    expect(shopWordsProblem({ name: 'Yuhanna Shoes', line: '', about: '' })).toBeNull();
    expect(await db.query('SELECT 1 FROM shops')).toEqual([]);
  });
  it('are decided only as they were read, and never by their owner', async () => {
    const [ama, staff, other] = [await person('ama'), await staffer('esi'), await staffer('yaw')];
    await save(ama);
    const read = (await get(staff, '/internal/v1/shops')).items[0];
    later();
    await save(ama, { about: 'Changed since' });
    expect((await call('POST', `/internal/v1/shops/${read.code}`, staff, { did: 'approve', at: read.at })).statusCode).toBe(409);
    expect((await get(ama, `/v1/shops/${ama.id}`)).shop.name).toBeNull();
    await save(staff, { name: 'Esi’s own' });
    const own = (await get(staff, '/internal/v1/shops')).items.find((i: { owner: string }) => i.owner === 'esi');
    expect(own.canAct).toBe(false);
    expect((await call('POST', `/internal/v1/shops/${own.code}`, staff, { did: 'approve', at: own.at })).statusCode).toBe(403);
    expect((await call('POST', `/internal/v1/shops/${own.code}`, other, { did: 'approve', at: own.at })).statusCode).toBe(200);
    expect((await call('GET', '/internal/v1/shops', ama)).statusCode).toBe(404);
  });
  it('can be reported, stay when they are fine and are taken down everywhere when they are not', async () => {
    const [ama, kofi, staff] = [await person('ama'), await person('kofi'), await staffer('esi')];
    const code = await shop(ama, staff);
    await call('PUT', '/v1/shops/mine/on-site', ama, { on: true });
    expect((await call('POST', `/v1/shops/${ama.id}/report`, ama, { reason: 'scam' })).statusCode).toBe(422);
    expect((await call('POST', `/v1/shops/${ama.id}/report`, kofi, { reason: 'nothing' })).statusCode).toBe(422);
    const report = async () => {
      later();
      const reason = (await import('@yuhshi/registers')).safety.reasons[1]!.id;
      expect((await call('POST', `/v1/shops/${code}/report`, kofi, { reason })).statusCode).toBe(200);
      later();
    };
    await report();
    expect((await get(staff, '/internal/v1/shops')).items[0]).toMatchObject({ state: 'listed', onSite: true, reports: [{}] });
    expect((await decide(staff, 'approve')).json().items).toEqual([]);
    // She isn't told that someone reported words that were fine.
    expect(await told(ama)).toBe(1);
    await report();
    expect((await decide(staff, 'decline', { reason: 'misleading' })).json().steps[0]).toMatchObject({ did: 'take-down', reason: 'misleading' });
    expect(await told(ama)).toBe(2);
    expect((await get(kofi, `/v1/shops/${ama.id}`)).shop.name).toBeNull();
    expect(await get(null, `/v1/public/items/shop/${code}`)).toMatchObject({ private: true });
  });
  it('are read in the reader’s language, the name as written', async () => {
    const [ama, kofi, staff] = [await person('ama'), await person('kofi'), await staffer('esi')];
    const code = await shop(ama, staff);
    expect((await call('POST', `/v1/shops/${ama.id}/translate`, kofi, { to: 'en' })).json().said).toMatchObject([{ id: code, from: 'fr', texts: { line: `[en] ${WORDS.line}`, about: `[en] ${WORDS.about}` } }]);
    expect((await call('POST', `/v1/shops/${ama.id}/translate`, ama, { to: 'en' })).json().said).toEqual([]);
  });
});

describe('what is in a shop', () => {
  it('is only that person’s, from each service’s own list, and nothing across a block', async () => {
    const [ama, kofi, efua] = [await person('ama'), await person('kofi'), await person('efua')];
    await offers(ama, 0);
    await offers(kofi, 1);
    const lists = [[`/v1/market?seller=${ama.id}`, 'items'], [`/v1/store?seller=${ama.id}`, 'items'], [`/v1/work?seller=${ama.id}`, 'items'], [`/v1/learn/courses?by=${ama.id}`, 'courses'], [`/v1/explore/experiences?host=${ama.id}`, 'experiences'], [`/v1/events?host=${ama.id}`, 'events']] as const;
    // The owner sees the same shop as everyone.
    for (const who of [efua, ama])
      for (const [url, key] of lists) {
        const got = (await get(who, url))[key] as Array<{ title?: string; name?: string }>;
        expect([url, got.map((x) => x.title ?? x.name)]).toEqual([url, [expect.stringMatching(/ ama$/)]]);
      }
    // Without a person asked for, the lists are as before: a teacher and a host don't find their own among what to join.
    expect((await get(ama, '/v1/learn/courses')).courses.map((c: { title: string }) => c.title)).toEqual(['Course kofi']);
    expect((await get(ama, '/v1/explore/experiences')).experiences.map((c: { title: string }) => c.title)).toEqual(['Experience kofi']);
    expect((await get(efua, '/v1/work')).items).toHaveLength(2);
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, now())', [ama.id, efua.id]);
    expect((await call('GET', `/v1/shops/${ama.id}`, efua)).statusCode).toBe(404);
    for (const [url, key] of lists) expect([url, (await get(efua, url))[key]]).toEqual([url, []]);
  });
  it('has an empty page for someone who offers nothing, and none for nobody', async () => {
    const [ama, kofi] = [await person('ama'), await person('kofi')];
    expect((await call('GET', `/v1/shops/${ama.id}`, kofi)).statusCode).toBe(200);
    for (const id of ['usr_nobody', 'k7fq2m9x', '../me']) expect((await call('GET', `/v1/shops/${encodeURIComponent(id)}`, kofi)).statusCode).toBe(404);
    expect((await call('GET', `/v1/shops/${ama.id}`, null)).statusCode).toBe(401);
  });
});

describe('a shop on yuhshi.com', () => {
  it('is there only when its owner turns it on, after its words are approved, with only what is there itself', async () => {
    const [ama, kofi, staff] = [await person('ama'), await person('kofi'), await staffer('esi')];
    await offers(ama, 0);
    await offers(kofi, 1);
    expect((await call('PUT', '/v1/shops/mine/on-site', ama, { on: true })).statusCode).toBe(409);
    const code = await shop(ama, staff);
    const page = `/v1/public/items/shop/${code}`;
    const lists = [[`/v1/public/shop/market?shop=${code}`, 'items'], [`/v1/public/shop/app?shop=${code}`, 'items'], [`/v1/public/shop/work?shop=${code}`, 'items'], [`/v1/public/learn/courses?shop=${code}`, 'courses'], [`/v1/public/events?shop=${code}`, 'events']] as const;
    expect(await get(null, page)).toEqual({ ok: true, kind: 'shop', code, private: true, canonical: `/shop/${code}` });
    for (const [url, key] of lists) expect([url, (await get(null, url))[key]]).toEqual([url, []]);
    expect((await get(null, '/v1/public/shops')).shops).toEqual([]);
    const said = (await call('PUT', '/v1/shops/mine/on-site', ama, { on: true })).json();
    expect(said.shop).toMatchObject({ onSite: true, link: `https://yuhshi.com/shop/okafor-textiles-${code}` });
    const r = await call('GET', page, null);
    expect(r.json()).toMatchObject({ private: false, index: true, canonical: `/shop/okafor-textiles-${code}`, shop: { ...WORDS, by: { username: 'ama', country: 'NG' } } });
    // Never her id.
    expect(r.body).not.toContain(ama.id);
    for (const [url, key] of lists) expect([url, ((await get(null, url))[key] as Array<{ title: string }>).map((x) => x.title)]).toEqual([url, [expect.stringMatching(/ ama$/)]]);
    // An item says whose shop it is in; a code nobody has finds nothing, never everything.
    expect((await get(null, '/v1/public/items/market/ka2345xy')).thing.shop).toBe(`/shop/okafor-textiles-${code}`);
    expect((await get(null, '/v1/public/items/market/kb2345xy')).thing.shop).toBeNull();
    for (const bad of ['zzzz2222', 'x', '%27']) expect((await get(null, `/v1/public/shop/market?shop=${bad}`)).items).toEqual([]);
    // What isn't on yuhshi.com itself isn't in the shop there.
    await db.query('UPDATE market_listings SET searchable = false');
    expect((await get(null, lists[0][0])).items).toEqual([]);
    await call('PUT', '/v1/shops/mine/on-site', ama, { on: false });
    expect(await get(null, page)).toMatchObject({ private: true });
  });
  it('and YuhAPI says the same as yuhshi.com does, in the shapes it promises, and nothing more', async () => {
    const [ama, kofi, staff] = [await person('ama'), await person('kofi'), await staffer('esi')];
    await offers(ama, 0);
    await offers(kofi, 1, false);
    const code = await shop(ama, staff);
    await call('PUT', '/v1/shops/mine/on-site', ama, { on: true });
    const id = (await call('POST', '/v1/developers', ama, { what: 'A list of things to do.', rules: true })).json().accounts[0].id;
    const { key } = (await call('POST', `/v1/developers/${id}/keys`, ama, { name: 'Server' })).json();
    const api = async (url: string) => (await app.inject({ method: 'GET', url: `/v1/open${url}`, headers: { authorization: `Bearer ${key}` } })).json();
    const codes: Record<string, string> = { apps: 'ma2345xy', courses: 'ra2345xy', market: 'ka2345xy', shops: code, work: 'pa2345xy' };
    for (const t of OPEN_THINGS.filter((x) => x.id in codes)) {
      const { items } = await api(`/${t.id}`);
      expect([t.id, items.map((x: { code: string }) => x.code)]).toEqual([t.id, [codes[t.id]]]);
      expect([t.id, Object.keys(items[0]).sort()]).toEqual([t.id, Object.keys(t.fields).sort()]);
      const { item } = await api(`/${t.id}/${codes[t.id]}`);
      expect(item).toMatchObject(items[0]);
      expect([t.id, Object.keys(item).sort()]).toEqual([t.id, [...Object.keys(t.fields), 'about'].sort()]);
      expect(JSON.stringify(item)).not.toMatch(/usr_|displayName|picture/);
      // Kofi's are in YuhShi, not on yuhshi.com: a link to one doesn't open here.
      if (t.id !== 'shops') expect((await api(`/${t.id}/${codes[t.id]!.replace(/^(.)a/, '$1b')}`)).code).toBe('notFound');
    }
  });
});
