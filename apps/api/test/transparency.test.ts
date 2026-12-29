/** What YuhShi removed, twice a year (registers/transparency.v1.json): counted by the day, two people for the words, nobody for the figures. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { MemoryFileStore, TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { countSafetyDays } from '../src/modules/transparency';
import { buildServer, type AppContext } from '../src/server';

let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let clock: Date;
type Who = { id: string; token: string };
beforeEach(async () => {
  clock = new Date('2027-06-20T10:00:00.000Z');
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  app = await buildServer({ db, providers: { email: mail, ageCheck: new TestAgeCheckProvider(), payments: new TestPaymentsProvider(), textMessages: new TestTextMessageProvider(), imageScan: new TestImageScanner() }, siteOrigin: 'https://yuhshi.com', now: () => clock, files: new MemoryFileStore() } as unknown as Parameters<typeof buildServer>[0]);
});
afterEach(async () => {
  await app.close();
  await db.close();
});
async function staffer(name: string): Promise<Who> {
  await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email: `${name}@example.com` } });
  const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
  const r = (await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } })).json() as { userId: string; sessionToken: string };
  await db.query("INSERT INTO staff (user_id, roles, added_at) VALUES ($1, '{safety}', now())", [r.userId]);
  await db.query("UPDATE sessions SET method = 'passkey', expires_at = '2028-01-01' WHERE user_id = $1", [r.userId]);
  return { id: r.userId, token: r.sessionToken };
}
const call = (method: 'GET' | 'POST', url: string, w: Who | null, payload?: object) => app.inject({ method, url, ...(w ? { headers: { authorization: `Bearer ${w.token}` } } : {}), ...(payload ? { payload } : {}) });
const ctx = () => ({ db, now: () => clock }) as unknown as AppContext;
const BASE = '/internal/v1/transparency';
const item = async (w: Who) => (await call('GET', BASE, w)).json().items[0];
const act = async (w: Who, did: string, more: object = {}) => call('POST', `${BASE}/2027-1`, w, { did, at: (await item(w)).at, ...more });
const words = 'Most reports were about scams. We now hold back links in first messages from new accounts.';

/** Reports of June: scams all decided, one threat, one after the half-year. */
async function june(who: string) {
  const say = async (n: number, reason: string, at: string, outcome: string | null, hours: number) => {
    await db.query("INSERT INTO reports (id, reporter_id, subject_kind, reason, queue, status, created_at) VALUES ($1, $2, 'video', $3, 'standard', 'open', $4)", [`rep_${n}`, who, reason, at]);
    if (outcome) await db.query('INSERT INTO decisions (id, report_id, reviewer_id, outcome, rule, decided_at) VALUES ($1, $2, $3, $4, $5, $6)', [`dec_${n}`, `rep_${n}`, who, outcome, 'no-scams', new Date(Date.parse(at) + hours * 3600_000).toISOString()]);
  };
  for (let i = 0; i < 7; i++) await say(i, 'scam', '2027-06-10T08:00:00Z', 'content-removed', i < 6 ? 0.5 : 30);
  await say(20, 'threat', '2027-06-11T08:00:00Z', 'no-breach', 1);
  await say(21, 'scam', '2027-07-01T00:00:00Z', null, 0);
}

describe('the transparency report', () => {
  it('counts days that are over, once, and keeps the totals when what they came from is deleted', async () => {
    const amara = await staffer('amara');
    await june(amara.id);
    await countSafetyDays(ctx());
    expect((await item(amara)) ?? null).toBeNull();
    await db.query("DELETE FROM decisions WHERE id <> 'dec_6'");
    await db.query("DELETE FROM reports WHERE id NOT IN ('rep_6', 'rep_21')");
    clock = new Date('2027-07-01T00:30:00.000Z');
    await countSafetyDays(ctx());
    await countSafetyDays(ctx());
    const r = await item(amara);
    expect(r.half).toBe('2027-1');
    expect(r.figures.reports).toEqual({ scam: 7, threat: 1 });
    expect(r.figures.outcomes).toEqual({ 'content-removed': 7, 'no-breach': 1 });
    expect(r.figures.rules).toEqual({ 'no-scams': 7 });
    expect(r.figures.speed).toEqual({ '1h': 7, '72h': 1 });
  });

  it('shows only once a second person approved the words, and a correction says why', async () => {
    const [amara, kofi] = [await staffer('amara'), await staffer('kofi')];
    await june(amara.id);
    clock = new Date('2027-07-02T09:00:00.000Z');
    await countSafetyDays(ctx());
    expect((await call('GET', '/v1/public/transparency', null)).json()).toMatchObject({ items: [], next: { half: '2027-2', by: '2028-03-01' } });
    // Too early: what is missing is named, with its box.
    expect((await act(amara, 'send', { words: 'Short.' })).json()).toMatchObject({ code: 'invalid', field: 'words' });
    expect((await act(amara, 'send', { words })).statusCode).toBe(200);
    expect((await act(amara, 'approve')).json().code).toBe('forbidden');
    expect((await call('GET', '/v1/public/transparency/2027-1', null)).statusCode).toBe(404);
    expect((await act(kofi, 'approve')).statusCode).toBe(200);
    const { report } = (await call('GET', '/v1/public/transparency/2027-1', null)).json();
    expect(report).toMatchObject({ words, why: null, changedAt: null });
    // One threat is never said, and nothing of who is in what everyone reads.
    expect(report.tables.find((t: { id: string }) => t.id === 'reports')).toMatchObject({ lines: [{ n: null }, { n: null }] });
    expect(JSON.stringify(report)).not.toMatch(/usr_|rep_|dec_|amara|kofi/);
    // A correction: a reason first, and people keep reading the old words until it is approved.
    const better = `${words} Appeals are answered faster too.`;
    expect((await act(kofi, 'send', { words: better })).json()).toMatchObject({ code: 'invalid', field: 'why' });
    await act(kofi, 'send', { words: better, why: 'We added a line about appeals.' });
    expect((await call('GET', '/v1/public/transparency/2027-1', null)).json().report.words).toBe(words);
    clock = new Date('2027-08-02T09:00:00.000Z');
    expect((await act(amara, 'approve')).statusCode).toBe(200);
    expect((await call('GET', '/v1/public/transparency/2027-1', null)).json().report).toMatchObject({ words: better, why: 'We added a line about appeals.', changedAt: '2027-08-02T09:00:00.000Z' });
  });

  it('is for the safety role only, and an address that isn’t one is not found', async () => {
    expect((await call('GET', BASE, null)).statusCode).toBe(401);
    for (const x of ['2027-3', 'x', '2027-1']) expect((await call('GET', `/v1/public/transparency/${x}`, null)).statusCode).toBe(404);
  });
});
