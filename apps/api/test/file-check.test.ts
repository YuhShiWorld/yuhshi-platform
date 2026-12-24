/** The virus check on files sold, handed over or run as mini apps (registers/market.v1.json files.virusCheck). */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { MemoryFileStore, MemoryVault, TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { store as S } from '@yuhshi/registers/store';
import { encodePng } from '@yuhshi/scan';
import { fileScanner } from '../src/market/file-check';
import { sweepFileChecks } from '../src/market/file-check-sweep';
import { metadefender, metadefenderAnswer, TEST_VIRUS, TestFileScanner } from '../src/market/file-scan';
import { fulfilStage } from '../src/modules/work';
import { buildServer, type AppContext } from '../src/server';

let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let files: MemoryFileStore;
let scan: TestFileScanner;
let clock: Date;
const providers: AppContext['providers'] = {} as never;
beforeEach(async () => {
  clock = new Date('2026-12-24T10:00:00.000Z');
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  files = new MemoryFileStore();
  scan = new TestFileScanner();
  // The one object the server and the job both read, so a service can be connected in the middle of a test.
  Object.assign(providers, { email: mail, ageCheck: new TestAgeCheckProvider(), payments: new TestPaymentsProvider(), textMessages: new TestTextMessageProvider(), imageScan: new TestImageScanner(), fileScan: scan });
  app = await buildServer({ db, providers, siteOrigin: 'https://yuhshi.com', now: () => clock, files });
});
afterEach(async () => {
  await app.close();
  await db.close();
});

type T = { userId: string; sessionToken: string };
const auth = (w: T) => ({ authorization: `Bearer ${w.sessionToken}` });
const get = (w: T, url: string) => app.inject({ method: 'GET', url, headers: auth(w) });
const send = (w: T, url: string, payload: Record<string, unknown> = {}, method: 'POST' | 'PUT' | 'DELETE' = 'POST') => app.inject({ method, url, headers: auth(w), payload });
const ctx = () => ({ db, now: () => clock, files, providers, vault: new MemoryVault(), environment: 'test' }) as unknown as AppContext;
/** A minute passes and the job runs. */
const minute = async (n = 1) => {
  for (let i = 0; i < n; i += 1) {
    clock = new Date(clock.getTime() + 60_000);
    await sweepFileChecks(ctx());
  }
};
async function member(name: string): Promise<T> {
  await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email: `${name}@example.com` } });
  const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
  const who = (await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } })).json() as T;
  await send(who, '/v1/me/names', { realName: `${name} Real`, displayName: name });
  await send(who, '/v1/usernames', { username: name });
  await db.query('UPDATE users SET age_checked_at = $2 WHERE id = $1', [who.userId, clock.toISOString()]);
  return who;
}
async function staffer(name: string): Promise<T> {
  const s = await member(name);
  await db.query("INSERT INTO staff (user_id, roles, added_at) VALUES ($1, '{content,safety}', now())", [s.userId]);
  await db.query("UPDATE sessions SET method = 'passkey' WHERE user_id = $1", [s.userId]);
  return s;
}
const CLEAN = Buffer.from('%PDF-1.7\n1 0 obj <<>> endobj\n%%EOF');
const BAD = Buffer.from(`%PDF-1.7\n${TEST_VIRUS}\n%%EOF`);
async function picture(): Promise<string> {
  const data = new Uint8Array(700 * 700 * 4).fill(180);
  return Buffer.from(await encodePng({ data, width: 700, height: 700 })).toString('base64');
}
let sets = 0;
async function addFile(who: T, base: string, bytes: Buffer, name: string) {
  const set = `set-check-${++sets}`;
  await app.inject({ method: 'POST', url: `${base}/pieces?set=${set}&n=0`, headers: { ...auth(who), 'content-type': 'application/x-yuhshi-piece' }, payload: bytes });
  return send(who, `${base}/files`, { set, count: 1, name });
}
async function ebook(who: T, bytes: Buffer): Promise<string> {
  await send(who, '/v1/market/selling/rules');
  const id = (await send(who, '/v1/market/listings', { category: 'ebooks', title: 'Lagos nights', about: 'A novella about one night market and three friends.', languages: ['en'], prices: { free: true } })).json().listing.id as string;
  expect((await addFile(who, `/v1/market/listings/${id}`, bytes, 'Lagos nights.pdf')).json()).toMatchObject({ ok: true });
  expect((await send(who, `/v1/market/listings/${id}/pictures`, { data: await picture() })).json()).toMatchObject({ ok: true });
  return id;
}
const mine = async (who: T, id: string) => (await get(who, '/v1/market/selling')).json().listings.find((l: { id: string }) => l.id === id);
const kinds = async (who: T) => (await db.query<{ kind: string }>('SELECT kind FROM notifications WHERE user_id = $1 ORDER BY at, id', [who.userId])).map((n) => n.kind);

describe('The virus check: YuhMarket', () => {
  it('holds approval until every file is checked, and refuses a harmful one everywhere, staff included', async () => {
    const [ama, staff] = [await member('ama.mensah'), await staffer('staff.one')];
    const good = await ebook(ama, CLEAN);
    const bad = await ebook(ama, BAD);
    for (const id of [good, bad]) expect((await send(ama, `/v1/market/listings/${id}/send`)).json().listing.files[0].check).toBe('checking');
    expect((await send(staff, `/internal/v1/market/listings/${good}`, { approve: true })).json().message).toMatch(/still being checked for viruses/);
    await minute(2);
    expect((await mine(ama, good)).files[0].check).toBe('clean');
    expect((await send(staff, `/internal/v1/market/listings/${good}`, { approve: true })).statusCode).toBe(200);
    const stopped = await mine(ama, bad);
    expect(stopped).toMatchObject({ state: 'declined', files: [{ check: 'harmful' }] });
    expect(stopped.reason).toContain('Lagos nights.pdf');
    expect(await kinds(ama)).toContain('market-answered');
    const file = stopped.files[0].id;
    expect((await get(ama, `/v1/market/library/${bad}/files/${file}`)).statusCode).toBe(403);
    expect((await get(staff, `/internal/v1/market/listings/${bad}/file/${file}`)).statusCode).toBe(403);
    expect((await send(ama, `/v1/market/listings/${bad}/send`)).json()).toMatchObject({ field: 'files' });
    // Taken out and a clean one added: it can be sent again, and nothing of the old one is left.
    await send(ama, `/v1/market/listings/${bad}/files/${file}`, {}, 'DELETE');
    await addFile(ama, `/v1/market/listings/${bad}`, CLEAN, 'Lagos nights.pdf');
    expect((await send(ama, `/v1/market/listings/${bad}/send`)).json().listing.state).toBe('waiting');
    await minute(2);
    expect(await db.query("SELECT 1 FROM shop_file_checks WHERE state = 'harmful'")).toHaveLength(0);
  });

  it('says plainly that nothing is checked without a service, and checks what is already on sale once one is connected', async () => {
    delete providers.fileScan;
    const [ama, kofi, staff] = [await member('ama.mensah'), await member('kofi.boateng'), await staffer('staff.one')];
    const id = await ebook(ama, BAD);
    await send(ama, `/v1/market/listings/${id}/send`);
    await minute();
    expect((await get(staff, '/internal/v1/market/listings')).json().items[0].files[0].check).toBe('none');
    expect((await send(staff, `/internal/v1/market/listings/${id}`, { approve: true })).statusCode).toBe(200);
    await send(kofi, `/v1/market/items/${id}/get`);
    const file = (await get(kofi, '/v1/market/library')).json().items[0].files[0];
    expect(file.check).toBe('none');
    expect((await get(kofi, `/v1/market/library/${id}/files/${file.id}`)).statusCode).toBe(200);
    providers.fileScan = scan;
    await minute(2);
    expect((await get(kofi, '/v1/market')).json().items).toEqual([]);
    expect((await get(kofi, '/v1/market/library')).json().items[0].files[0].check).toBe('harmful');
    expect((await get(kofi, `/v1/market/library/${id}/files/${file.id}`)).statusCode).toBe(403);
    expect(await mine(ama, id)).toMatchObject({ state: 'declined', takenDown: true });
    expect(await kinds(kofi)).toContain('market-harmful');
  });

  it('tries a service that is down again and again, says so after a day, and still checks when it is back', async () => {
    const ama = await member('ama.mensah');
    const id = await ebook(ama, BAD);
    scan.down = true;
    await minute(3);
    expect((await mine(ama, id)).files[0].check).toBe('checking');
    clock = new Date(clock.getTime() + 25 * 3_600_000);
    await minute();
    expect((await mine(ama, id)).files[0].check).toBe('unsure');
    scan.down = false;
    clock = new Date(clock.getTime() + 2 * 3_600_000);
    await minute(2);
    expect((await mine(ama, id)).files[0].check).toBe('harmful');
    // One larger than the service takes is said to be unchecked, and is never sent.
    scan.limit = 10;
    const sent = scan.sent;
    const large = await ebook(ama, CLEAN);
    await minute(2);
    expect((await mine(ama, large)).files[0].check).toBe('unsure');
    expect(scan.sent).toBe(sent);
  });
});

describe('The virus check: YuhShi’s own server', () => {
  it('answers at once, checks a clean file again a month later, and keeps it clean while the server is away', async () => {
    let answer = 'clean';
    let away = false;
    let asked = 0;
    providers.fileScan = {
      id: 'clamav', againDays: 30, maxBytes: async () => 1e9, answer: async () => { throw new Error('never asked'); },
      send: async () => {
        asked += 1;
        if (away) throw new Error('away');
        return { answer: answer as 'clean' };
      },
    };
    const ama = await member('ama.mensah');
    const id = await ebook(ama, CLEAN);
    await minute();
    expect((await mine(ama, id)).files[0].check).toBe('clean');
    await minute(3);
    expect(asked).toBe(1);
    clock = new Date(clock.getTime() + 31 * 86_400_000);
    await db.query("UPDATE sessions SET expires_at = $1", [new Date(clock.getTime() + 86_400_000).toISOString()]);
    away = true;
    await minute();
    expect((await db.query('SELECT state FROM shop_file_checks'))).toEqual([{ state: 'clean' }]);
    away = false;
    answer = 'harmful';
    await minute(3);
    expect((await db.query('SELECT state FROM shop_file_checks'))).toEqual([{ state: 'harmful' }]);
    expect(asked).toBe(3);
    await minute(3);
    expect(asked).toBe(3);
  });
});

describe('The virus check: YuhWork and YuhStore', () => {
  it('a delivery waits for its check before anyone opens it, and a harmful one is stopped and told to both', async () => {
    const [ama, kofi, staff] = [await member('ama.designs'), await member('kofi.bakes'), await staffer('staff.one')];
    await send(ama, '/v1/work/offers/rules');
    await db.query('INSERT INTO market_sellers (user_id, identity_at, payout_at, approved_at) VALUES ($1, $2, $2, $2)', [ama.userId, clock.toISOString()]);
    const service = (await send(ama, '/v1/work/offers', { category: 'design', title: 'Logos with a story', about: 'I draw a logo from the meaning of your name, with three first ideas to choose from.', languages: ['en'], from: 4000, days: 7 })).json().service.id;
    await send(ama, `/v1/work/offers/${service}/send`);
    await send(staff, `/internal/v1/work/services/${service}`, { approve: true });
    const job = (await send(kofi, `/v1/work/services/${service}/ask`, { brief: 'A logo for my bakery in Kigali, warm colours, for a sign and paper bags.', wantedDays: 14, budget: 15000 })).json().jobId;
    const stage = (await send(ama, `/v1/work/jobs/${job}/quote`, { stages: [{ title: 'First ideas', what: 'Three sketches', amount: 5000, days: 4, revisions: 1 }] })).json().job.stages[0].id;
    await fulfilStage(ctx(), { userId: kofi.userId, stageId: stage, amount: 5000, currency: 'USD', paymentRef: 'pay-1' });
    await addFile(ama, `/v1/work/jobs/${job}`, CLEAN, 'Ideas.pdf');
    await addFile(ama, `/v1/work/jobs/${job}`, BAD, 'More ideas.pdf');
    expect((await send(ama, `/v1/work/stages/${stage}/deliver`, { words: 'Three ideas, each on its own page.' })).statusCode).toBe(200);
    const given = async () => (await get(kofi, `/v1/work/jobs/${job}`)).json().job;
    const [good, bad] = (await given()).stages[0].deliveries[0].files as { id: string; name: string }[];
    const open = async (f: { id: string }) => (await get(kofi, `/v1/work/jobs/${job}/files/${f.id}`)).statusCode;
    expect([await open(good!), await open(bad!)]).toEqual([409, 409]);
    await minute(2);
    expect([await open(good!), await open(bad!)]).toEqual([200, 403]);
    const seen = await given();
    expect(seen.stages[0].deliveries[0].files.map((f: { check: string }) => f.check)).toEqual(['clean', 'harmful']);
    expect(seen.notes.filter((n: { event: string }) => n.event === 'file-stopped')).toMatchObject([{ by: null, words: 'More ideas.pdf' }]);
    expect((await kinds(kofi)).at(-1)).toBe('work-moved');
    // A harmful file still beside the work can't be handed over.
    await addFile(ama, `/v1/work/jobs/${job}`, BAD, 'Again.pdf');
    await minute(2);
    await send(kofi, `/v1/work/stages/${stage}/changes`, { words: 'Please send the second file again.' });
    expect((await send(ama, `/v1/work/stages/${stage}/deliver`, { words: 'Here it is.' })).json()).toMatchObject({ field: 'files' });
  });

  it('a harmful mini app goes off for everyone at once', async () => {
    const [ama, kofi, staff] = [await member('ama.codes'), await member('kofi.boateng'), await staffer('staff.one')];
    await send(ama, '/v1/store/making/rules', { name: 'LinguaWorks' });
    const page = (inside: string) => `<!doctype html><title>Phrase game</title><main>Play</main><!-- ${inside} -->`;
    const id = (await send(ama, '/v1/store/making/apps', { kind: 'mini-app', category: 'learning', name: 'PhraseQuest', line: 'A phrase game to play with your Phrasebook', about: 'Match phrases with their meaning, alone or with a friend beside you.', uses: ['languages'], keeps: 'Your game progress', languages: ['en'], lite: true, offline: 'partly', price: { free: true } })).json().app.id;
    await send(ama, `/v1/store/making/apps/${id}/pictures`, { data: await picture(), as: 'icon' });
    const code = (inside: string) => send(ama, `/v1/store/making/apps/${id}/code`, { page: page(inside) });
    await code(TEST_VIRUS);
    await send(ama, `/v1/store/making/apps/${id}/send`);
    const yes = () => send(staff, `/internal/v1/store/apps/${id}`, { approve: true, checks: S.checks });
    expect((await yes()).json().message).toMatch(/still being checked/);
    await minute(2);
    expect((await send(ama, `/v1/store/making/apps/${id}/send`)).json()).toMatchObject({ field: 'code' });
    expect((await get(staff, `/internal/v1/store/apps/${id}/code`)).statusCode).toBe(403);
    await code('clean');
    await send(ama, `/v1/store/making/apps/${id}/send`);
    await minute(2);
    expect((await yes()).json()).toEqual({ ok: true });
    await send(kofi, `/v1/store/apps/${id}/get`);
    // The service learns of a virus it did not know: the file running now is found when it is checked again.
    const key = (await db.query<{ code_key: string }>('SELECT code_key FROM store_apps WHERE id = $1', [id]))[0]!.code_key;
    await files.put(key, new TextEncoder().encode(page(TEST_VIRUS)), 'text/plain');
    await db.query('DELETE FROM shop_file_checks WHERE storage_key = $1', [key]);
    await minute(2);
    expect((await db.query<{ off_reason: string }>('SELECT off_reason FROM store_apps WHERE id = $1', [id]))[0]!.off_reason).toMatch(/virus check/);
    expect(await kinds(ama)).toContain('app-answered');
  });
});

describe('MetaDefender Cloud, as its own pages describe it', () => {
  const answered = (code: number, progress = 100) => metadefenderAnswer({ scan_results: { scan_all_result_i: code, progress_percentage: progress } });
  it('reads its results the careful way', () => {
    expect([answered(0), answered(1), answered(2), answered(12), answered(9)]).toEqual(['clean', 'harmful', 'harmful', 'unsure', 'unsure']);
    // Nothing found yet is not "clean"; a find counts before the rest have finished.
    expect([answered(0, 60), answered(1, 60), answered(255), metadefenderAnswer({}), metadefenderAnswer(null)]).toEqual(['waiting', 'harmful', 'waiting', 'waiting', 'waiting']);
    expect(() => answered(253)).toThrow();
  });

  it('sends files only in private mode, without their name, and nothing at all from an account that has none', async () => {
    const calls: { url: string; headers: Record<string, string>; body?: unknown }[] = [];
    const service = (paid: number) => metadefender({ apiKey: 'k-1', fetch: async (url, init) => {
      calls.push({ url, headers: init?.headers ?? {}, body: init?.body });
      return { ok: true, status: 200, json: async () => (url.endsWith('/apikey/') ? { paid_user: paid, max_upload_file_size: 140 } : { data_id: 'ref 1' }) };
    } });
    const dir = mkdtempSync(join(tmpdir(), 'yuhshi-test-'));
    try {
      const path = join(dir, 'in');
      writeFileSync(path, CLEAN);
      await expect(service(0).send(path, 'pdf')).rejects.toThrow(/private/);
      expect(calls.map((c) => c.url)).toEqual(['https://api.metadefender.com/v4/apikey/']);
      calls.length = 0;
      expect(await service(1).send(path, 'pdf')).toEqual({ ref: 'ref 1' });
      const up = calls[1]!;
      expect(up).toMatchObject({ url: 'https://api.metadefender.com/v4/file', headers: { samplesharing: '0', privateprocessing: '1', apikey: 'k-1' } });
      const sent = (up.body as FormData).get('file') as File;
      expect([sent.name, sent.size]).toEqual(['file.pdf', CLEAN.length]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('is used once its key is in the vault, and not while staff have it switched off', async () => {
    delete providers.fileScan;
    const vault = { get: async (name: string) => (name.includes('metadefender') ? 'k-1' : undefined) };
    const c = { ...ctx(), vault, fetch: async () => ({}) } as unknown as AppContext;
    expect(await fileScanner(ctx())).toBeNull();
    expect((await fileScanner(c))?.id).toBe('metadefender');
    await db.query("INSERT INTO feature_switches (feature, place, is_on, changed_at) VALUES ('partner:metadefender', '*', false, now())");
    expect(await fileScanner(c)).toBeNull();
    // YuhShi's own server is used wherever its address and secret are kept, and MetaDefender only where the owner added its key.
    const own: Record<string, string> = { 'scan/test/url': 'https://scan.staging.yuhshi.com', 'scan/test/secret': 's' };
    expect((await fileScanner({ ...c, vault: { get: async (n: string) => own[n] } } as unknown as AppContext))?.id).toBe('clamav');
    expect(await fileScanner({ ...c, vault: { get: async (n: string) => (n === 'scan/test/url' ? 'https://x' : undefined) } } as unknown as AppContext)).toBeNull();
  });
});
