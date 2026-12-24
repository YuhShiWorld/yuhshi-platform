/** Group YuhShi (registers/group-yuhshi.v1.json): only people who asked, clues together, answers after your guess. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { groupYuhshi as G } from '@yuhshi/registers/group-yuhshi';
import { encodeJpeg } from '@yuhshi/scan';
import { sweepGroups } from '../src/modules/groups';
import { buildServer, type AppContext } from '../src/server';
import { MemoryFileStore } from '@yuhshi/providers';

let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let clock: Date;
let files: MemoryFileStore;
type Who = { userId: string; name: string; h: { authorization: string } };
const ctx = () => ({ db, files, now: () => clock }) as unknown as AppContext;

beforeEach(async () => {
  clock = new Date('2027-01-10T10:00:00.000Z');
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  files = new MemoryFileStore();
  app = await buildServer({ db, files, providers: { email: mail, ageCheck: new TestAgeCheckProvider(), payments: new TestPaymentsProvider(), textMessages: new TestTextMessageProvider() }, siteOrigin: 'https://yuhshi.com', now: () => clock });
});
afterEach(async () => {
  await app.close();
  await db.close();
});
async function member(name: string, country: string, checked = true): Promise<Who> {
  await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email: `${name}@example.com` } });
  const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
  const r = (await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } })).json() as { userId: string; sessionToken: string };
  await db.query('UPDATE users SET country = $2, display_name = $3, age_checked_at = $4 WHERE id = $1', [r.userId, country, name, checked ? clock.toISOString() : null]);
  await db.query("UPDATE sessions SET expires_at = '2035-01-01'");
  return { userId: r.userId, name, h: { authorization: `Bearer ${r.sessionToken}` } };
}
const call = async (method: 'GET' | 'POST' | 'DELETE', u: Who, url: string, payload?: object) => {
  const r = await app.inject({ method, url, headers: u.h, ...(payload ? { payload } : {}) });
  return { status: r.statusCode, ...r.json() } as Record<string, any>;
};
const later = (minutes: number) => (clock = new Date(clock.getTime() + minutes * 60_000));
/** Three people in one round of a game. */
async function group(game: string) {
  const all = [await member('ama', 'NG'), await member('ana', 'BR'), await member('yuki', 'JP')];
  for (const u of all) await call('POST', u, '/v1/groups/join');
  later(G.waiting.fillMinutes);
  expect((await sweepGroups(ctx())).made).toBe(1);
  await db.query('UPDATE group_rounds SET game = $1', [game]);
  const id = (await call('GET', all[0]!, '/v1/groups')).groups[0].id as string;
  return { all, id };
}
const notices = async (u: Who) => (await db.query<{ subject: string }>("SELECT subject FROM notifications WHERE user_id = $1 AND kind = 'group-ready' ORDER BY at, id", [u.userId])).map((n) => n.subject.split(':')[1]);

describe('Group YuhShi', () => {
  it('puts together only people who asked, checked their age, and may meet', async () => {
    const teen = await member('new', 'KE', false);
    expect(await call('POST', teen, '/v1/groups/join')).toMatchObject({ status: 403, code: 'ageCheckNeeded' });
    const [ama, ana, yuki, tom] = [await member('ama', 'NG'), await member('ana', 'BR'), await member('yuki', 'JP'), await member('tom', 'GB')];
    for (const u of [ama, ana, yuki]) expect((await call('POST', u, '/v1/groups/join')).waitingSince).toBeTruthy();
    expect((await sweepGroups(ctx())).made).toBe(0);
    // A block between two of them, and one who changes their mind: not enough people left.
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [yuki.userId, ama.userId, clock.toISOString()]);
    later(G.waiting.fillMinutes);
    expect((await sweepGroups(ctx())).made).toBe(0);
    await call('POST', tom, '/v1/groups/join');
    expect((await sweepGroups(ctx())).made).toBe(1);
    const got = await call('GET', ama, '/v1/groups');
    expect(got.waitingSince).toBeNull();
    expect(got.groups[0].people.map((p: { displayName: string }) => p.displayName).sort()).toEqual(['ama', 'ana', 'tom']);
    expect((await call('GET', yuki, '/v1/groups')).groups).toEqual([]);
    expect(await call('POST', ama, '/v1/groups/join')).toMatchObject({ code: 'conflict' });
  });

  it('shows no clue until all are in, each answer after your own guess, and everyone’s guesses at the end', async () => {
    const { all: [ama, ana, yuki], id } = await group('taste-tell') as { all: [Who, Who, Who]; id: string };
    const clue = (u: Who, words: string, answer: string) => call('POST', u, `/v1/groups/${id}/clue`, { words, answer });
    expect(await clue(ama, 'Call me on +233 24 123 4567', 'Jollof rice')).toMatchObject({ code: 'invalid' });
    await clue(ama, 'Smoky red rice', 'Jollof rice');
    await clue(ana, 'Black beans and pork', 'Feijoada');
    let y = (await call('GET', yuki, '/v1/groups')).groups[0];
    expect(y).toMatchObject({ status: 'clues', clues: [] });
    expect(y.people.find((p: { userId: string }) => p.userId === ama.userId).ready).toBe(true);
    y = (await clue(yuki, 'Rice in seaweed', 'Onigiri')).groups[0];
    expect(y.status).toBe('guesses');
    expect(y.clues.find((c: { of: string }) => c.of === ama.userId)).toMatchObject({ words: 'Smoky red rice', answer: null, guess: null });
    const guess = async (u: Who, of: Who, g: string) => (await call('POST', u, `/v1/groups/${id}/guess`, { of: of.userId, guess: g })).groups?.[0];
    const tom = await member('tom', 'GB');
    expect(await call('POST', yuki, `/v1/groups/${id}/wing`, { of: ama.userId, kind: 'thanks', lang: 'sw' })).toMatchObject({ code: 'notFound' });
    y = await guess(yuki, ama, 'Paella');
    expect(y.clues.find((c: { of: string }) => c.of === ama.userId)).toMatchObject({ answer: 'Jollof rice', guess: 'Paella', guesses: [] });
    // The first guess stands.
    await guess(yuki, ama, 'Jollof rice');
    await guess(yuki, ana, 'Feijoada');
    for (const [a, b] of [[ama, ana], [ama, yuki], [ana, ama]] as const) await guess(a, b, 'Soup');
    const end = await guess(ana, yuki, 'Sushi');
    expect(end.status).toBe('done');
    expect(end.clues.find((c: { of: string }) => c.of === ama.userId).guesses).toEqual([{ by: yuki.userId, guess: 'Paella' }]);
    expect(await notices(ama)).toEqual(['clues', 'guesses', 'done']);
    expect(JSON.stringify(end)).not.toMatch(/score|right|points/);
    // Wings: one from each person on a clue they have guessed, seen only by whoever wrote it.
    const wing = (u: Who, of: Who, body: object) => call('POST', u, `/v1/groups/${id}/wing`, { of: of.userId, ...body });
    expect(await wing(yuki, ama, { kind: 'thanks', lang: 'xx' })).toMatchObject({ code: 'invalid' });
    expect(await wing(ama, ama, { kind: 'thanks', lang: 'sw' })).toMatchObject({ code: 'notFound' });
    expect(await wing(tom, ama, { kind: 'thanks', lang: 'sw' })).toMatchObject({ status: 404 });
    await wing(yuki, ama, { kind: 'thanks', lang: 'sw' });
    const given = { kind: 'beautiful', lang: 'pt', form: 0 };
    const onAma = async (u: Who) => (await call('GET', u, '/v1/groups')).groups[0].clues.find((c: { of: string }) => c.of === ama.userId);
    await wing(yuki, ama, given);
    expect(await onAma(yuki)).toMatchObject({ wing: given, wings: [] });
    expect(await onAma(ama)).toMatchObject({ wing: null, wings: [{ by: yuki.userId, wing: given }] });
    expect(await onAma(ana)).toMatchObject({ wing: null, wings: [] });
    expect(await notices(ama)).toEqual(['clues', 'guesses', 'done']);
    await wing(yuki, ama, { kind: null });
    expect((await onAma(ama)).wings).toEqual([]);
    await wing(ana, ama, given);
    // Gone after its days, and a new group can be asked for.
    expect((await call('POST', ama, '/v1/groups/join')).status).toBe(200);
    later(G.keepDays * 1440 + 1);
    expect((await sweepGroups(ctx())).removed).toBe(1);
    expect(await db.query('SELECT 1 FROM group_people')).toEqual([]);
  });

  it('goes on when the time is up, and ends gently when too few wrote', async () => {
    const { all: [ama, ana, yuki], id } = await group('two-truths') as { all: [Who, Who, Who]; id: string };
    const lines = '1. I have four sisters\n2. We share the first yam\n3. I swim every day';
    await call('POST', ama, `/v1/groups/${id}/clue`, { words: lines, answer: '2' });
    await call('POST', ana, `/v1/groups/${id}/clue`, { words: lines, answer: '2' });
    later(G.clueHours * 60);
    await sweepGroups(ctx());
    const y = (await call('GET', yuki, '/v1/groups')).groups[0];
    expect(y).toMatchObject({ status: 'guesses' });
    expect(y.clues[0].choices).toEqual(['1', '2', '3']);
    later(G.guessHours * 60);
    await sweepGroups(ctx());
    // Even without a guess, the answers show at the end.
    expect((await call('GET', yuki, '/v1/groups')).groups[0]).toMatchObject({ status: 'done', clues: [{ answer: '2', guess: null }, { answer: '2', guess: null }] });
    const other = await group2();
    later(G.clueHours * 60);
    await sweepGroups(ctx());
    expect((await call('GET', other, '/v1/groups')).groups[0].status).toBe('ended');
    async function group2() {
      const p = [await member('kofi', 'GH'), await member('sofia', 'MX'), await member('lea', 'FR')];
      for (const u of p) await call('POST', u, '/v1/groups/join');
      later(G.waiting.fillMinutes);
      await sweepGroups(ctx());
      return p[0]!;
    }
  });

  it('keeps a drawing to the group, takes it away with whoever leaves, and hides a blocked person at once', async () => {
    const { all: [ama, ana, yuki], id } = await group('draw-word') as { all: [Who, Who, Who]; id: string };
    const px = new Uint8Array(960 * 720 * 4).fill(200);
    const data = Buffer.from(await encodeJpeg({ width: 960, height: 720, data: px })).toString('base64');
    const photo = async (u: Who) => (await call('POST', u, `/v1/groups/${id}/photos`, { data })).id as string;
    const of = await photo(ama);
    expect(of).toBeTruthy();
    expect(await call('POST', ana, `/v1/groups/${id}/clue`, { photo: of, answer: 'sun' })).toMatchObject({ code: 'invalid' });
    await call('POST', ama, `/v1/groups/${id}/clue`, { photo: of, answer: 'sun' });
    const get = (u: Who) => app.inject({ method: 'GET', url: `/v1/groups/${id}/photos/${of}`, headers: u.h });
    expect((await get(ana)).statusCode).toBe(404);
    for (const u of [ana, yuki]) await call('POST', u, `/v1/groups/${id}/clue`, { photo: await photo(u), answer: 'boat' });
    await db.query("UPDATE profile_photos SET status = 'shown'");
    expect((await get(ana)).statusCode).toBe(200);
    const stranger = await member('sam', 'US');
    expect((await get(stranger)).statusCode).toBe(404);
    const reason = (await import('@yuhshi/registers')).safety.reasons[0]!.id;
    const after = await call('POST', ana, `/v1/groups/${id}/report`, { target: ama.userId, reason, alsoBlock: true });
    expect(after.groups[0].people.map((p: { userId: string }) => p.userId)).not.toContain(ama.userId);
    expect(after.groups[0].clues.map((c: { of: string }) => c.of)).not.toContain(ama.userId);
    expect((await get(ana)).statusCode).toBe(404);
    expect((await db.query<{ subject_kind: string; note: string }>('SELECT subject_kind, note FROM reports'))[0]).toMatchObject({ subject_kind: 'group', note: expect.stringContaining(of) });
    // Yuki leaves: the drawing and guesses go. A reported drawing stays for the safety team.
    await call('POST', yuki, `/v1/groups/${id}/leave`);
    await call('POST', ama, `/v1/groups/${id}/leave`);
    expect((await db.query<{ user_id: string }>('SELECT user_id FROM profile_photos WHERE file_key IS NOT NULL')).map((p) => p.user_id).sort()).toEqual([ama.userId, ana.userId].sort());
    expect((await call('GET', yuki, '/v1/groups')).groups).toEqual([]);
  });
});
