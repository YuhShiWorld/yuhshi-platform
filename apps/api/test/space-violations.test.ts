/** A YuhSpace's own count (registers/violations.v1.json spaces; owner, 2026-12-30). */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { AccountStatus, SpaceStatus } from '@yuhshi/contracts';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { buildServer, type AppContext } from '../src/server';
import { sweepViolations, undo, violate, type Violation } from '../src/violations';

let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let clock: Date;
const DAY = 86_400_000;
beforeEach(async () => {
  clock = new Date('2026-12-01T10:00:00.000Z');
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  app = await buildServer({ ownerUserIds: [], db, providers: { email: mail, ageCheck: new TestAgeCheckProvider(), payments: new TestPaymentsProvider(), textMessages: new TestTextMessageProvider() }, siteOrigin: 'https://yuhshi.com', now: () => clock });
});
afterEach(async () => {
  await app.close();
  await db.close();
});
const later = (days: number) => void (clock = new Date(clock.getTime() + days * DAY));
type Who = { id: string; h: { authorization: string } };
async function member(name: string): Promise<Who> {
  const email = `${name}@example.com`;
  await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email } });
  const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
  const r = (await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } })).json() as { userId: string; sessionToken: string };
  await db.query('UPDATE users SET country = $2, age_checked_at = $3, real_name = $4, display_name = $4 WHERE id = $1', [r.userId, 'GH', clock.toISOString(), name]);
  // These tests jump months ahead; being signed in isn't what they are about.
  await db.query("UPDATE sessions SET expires_at = '2031-01-01' WHERE user_id = $1", [r.userId]);
  return { id: r.userId, h: { authorization: `Bearer ${r.sessionToken}` } };
}
const status = async (w: Who) => (await app.inject({ url: '/v1/me/decisions', headers: w.h })).json() as AccountStatus;
const post = (w: Who, url: string, payload: object = {}) => app.inject({ method: 'POST', url, headers: w.h, payload });
const broke = (who: Who, by: Who, more: Partial<Violation> = {}) => db.transaction((tx) => violate(tx as unknown as Db, { userId: who.id, rule: 'no-harassment', what: 'space-post', subjectId: null, by: by.id, ...more }, clock));
const get = async <T,>(w: Who, url: string) => (await app.inject({ url, headers: w.h })).json() as T;
const told = async (w: Who) => (await db.query<{ kind: string }>('SELECT kind FROM notifications WHERE user_id = $1 ORDER BY at, id', [w.id])).map((x) => x.kind);

async function reviewer(w: Who): Promise<void> {
  await db.query("INSERT INTO staff (user_id, roles, added_at) VALUES ($1, '{safety}', $2)", [w.id, clock.toISOString()]);
  await db.query("UPDATE sessions SET method = 'passkey' WHERE user_id = $1", [w.id]);
}
let ama: Who, kofi: Who, eve: Who, staff: Who, second: Who, space: string;
beforeEach(async () => {
  [ama, kofi, eve, staff, second] = [await member('ama'), await member('kofi'), await member('eve'), await member('staff'), await member('second')];
  for (const s of [staff, second]) await reviewer(s);
  space = (await post(ama, '/v1/spaces', { name: 'Highlife nights', type: 'interest', access: 'open' })).json().space.id;
  await post(kofi, `/v1/spaces/${space}/join`);
});
const write = async (w: Who, body = 'Good evening') => (await post(w, `/v1/spaces/${space}/posts`, { body })).json().id as string;
/** Someone writes something in the YuhSpace and a person at YuhShi finds that it breaks a rule. */
async function breaks(w: Who, more: Partial<Violation> = {}): Promise<string> {
  later(1);
  const id = (await broke(w, staff, { subjectId: await write(w), ...more })).id;
  // The person's own limits are another test's: here only the YuhSpace's.
  await db.query('UPDATE decisions SET until = decided_at, more_until = decided_at WHERE target_id = $1', [w.id]);
  return id;
}
const how = () => get<SpaceStatus & { ok: boolean }>(ama, `/v1/spaces/${space}/status`);
const listed = async (w: Who) => (await get<{ spaces: { id: string }[] }>(w, '/v1/spaces')).spaces.some((s) => s.id === space);

describe('a YuhSpace’s own count', () => {
  it('goes from a warning to lists, joining and rooms, to posts read first, to a second person', async () => {
    const got: string[] = [];
    for (let i = 1; i <= 5; i++) {
      await breaks(ama);
      const s = await how();
      got.push(`${s.standing} ${s.off.map((o) => o.limit).join(',')} ${s.decisions[0]!.why}`);
    }
    expect(got).toEqual(['warned  runner', 'limited find runner', 'limited find,join,live runner', 'risk approve,find,join,live runner', 'paused approve,find,join,live,write runner']);
    expect((await told(ama)).filter((k) => k === 'space-violation')).toHaveLength(5);
    expect(await told(kofi)).toEqual([]);
  });
  it('switches off exactly what it says, and leaves members everything else', async () => {
    expect(await listed(eve)).toBe(true);
    for (let i = 0; i < 3; i++) await breaks(ama);
    expect(await listed(eve)).toBe(false);
    expect(await listed(kofi)).toBe(true);
    const no = (await post(eve, `/v1/spaces/${space}/join`)).json();
    expect(no).toMatchObject({ code: 'forbidden', field: 'space-limited' });
    expect(no.message).toMatch(/^Nobody new can join this space until 2026-12-\d\d\.$/);
    expect((await post(ama, `/v1/spaces/${space}/rooms`, { title: 'Friday' })).statusCode).toBe(403);
    expect((await post(kofi, `/v1/spaces/${space}/posts`, { body: 'Still here' })).json()).toMatchObject({ ok: true, waits: false });
    // Members see what is off, never why; others only that nobody can join.
    const seen = await get<{ space: { off: { limit: string }[]; warned?: boolean } }>(kofi, `/v1/spaces/${space}`);
    expect(seen.space.off.map((o) => o.limit)).toEqual(['find', 'join', 'live']);
    expect(seen.space).not.toHaveProperty('warned');
    expect((await get<{ space: { off: { limit: string }[] } }>(eve, `/v1/spaces/${space}`)).space.off.map((o) => o.limit)).toEqual(['join']);
    expect((await app.inject({ url: `/v1/spaces/${space}/status`, headers: kofi.h })).statusCode).toBe(404);
    later(15);
    await sweepViolations({ db, now: () => clock } as unknown as AppContext);
    expect(await listed(eve)).toBe(true);
    expect((await told(ama)).filter((k) => k === 'space-limit-over')).toHaveLength(1);
  });
  it('has a moderator read posts first, and only then shows them', async () => {
    for (let i = 0; i < 4; i++) await breaks(ama);
    await db.query("INSERT INTO yuh_space_members (space_id, user_id, role, joined_at) VALUES ($1, $2, 'member', $3)", [space, eve.id, clock.toISOString()]);
    const p = (await post(kofi, `/v1/spaces/${space}/posts`, { body: 'Who plays the guitar?' })).json();
    const d = (await post(kofi, `/v1/spaces/${space}/discussions`, { title: 'Guitars', body: 'Which one first?' })).json().id;
    expect(p.waits).toBe(true);
    const feed = async (w: Who) => (await get<{ posts: { id: string; waits: boolean }[] }>(w, `/v1/spaces/${space}/posts`)).posts.find((x) => x.id === p.id);
    expect(await feed(eve)).toBeUndefined();
    expect(await feed(kofi)).toMatchObject({ waits: true });
    expect((await app.inject({ url: `/v1/spaces/${space}/discussions/${d}`, headers: eve.h })).statusCode).toBe(404);
    expect((await get<{ waiting: { id: string }[] }>(ama, `/v1/spaces/${space}/moderation`)).waiting.map((x) => x.id)).toEqual([p.id, d]);
    expect((await post(kofi, `/v1/spaces/${space}/moderate`, { kind: 'post', itemId: p.id, action: 'approve' })).statusCode).toBe(403);
    for (const [kind, itemId] of [['post', p.id], ['discussion', d]]) expect((await post(ama, `/v1/spaces/${space}/moderate`, { kind, itemId, action: 'approve' })).json()).toEqual({ ok: true });
    expect(await feed(eve)).toMatchObject({ waits: false });
    expect((await app.inject({ url: `/v1/spaces/${space}/discussions/${d}`, headers: eve.h })).statusCode).toBe(200);
  });
  it('counts a member’s words only when they were left up after a report, or when many break rules', async () => {
    await breaks(kofi);
    expect((await how()).count).toBe(0);
    const left = await write(kofi, 'Buy now');
    expect((await post(eve, `/v1/spaces/${space}/report`, { kind: 'post', itemId: left, reason: 'spam' })).json().ok).toBe(true);
    later(2);
    await broke(kofi, staff, { subjectId: left, rule: 'no-spam' });
    await db.query('UPDATE decisions SET until = decided_at WHERE target_id = $1', [kofi.id]);
    expect((await how()).decisions.map((d) => [d.why, d.its])).toEqual([['left', 'Buy now']]);
    let last = '';
    for (let i = 0; i < 4; i++) last = await breaks(kofi);
    expect((await how()).decisions.map((d) => d.why)).toEqual(['many', 'left']);
    // One of the five was wrong: four are not many.
    await db.transaction((tx) => undo(tx as unknown as Db, last, second.id, clock));
    expect((await how())).toMatchObject({ count: 1 });
  });
  it('counts its own name for itself, never for its founder', async () => {
    const report = (await post(kofi, `/v1/spaces/${space}/report`, { kind: 'space', reason: 'hate' })).json().reportId;
    const brings = (await get<{ brings: Record<string, any> }>(staff, `/internal/v1/safety/reports/${report}/brings`)).brings['no-hate'];
    expect(brings).toMatchObject({ itself: true, space: { name: 'Highlife nights', why: 'itself', number: 1, outcome: 'limit', days: 30, limits: ['find', 'join'] } });
    expect((await post(staff, `/internal/v1/safety/reports/${report}/decide`, { outcome: 'violation', rule: 'no-hate' })).json().ok).toBe(true);
    expect(await how()).toMatchObject({ standing: 'limited', count: 1, off: [{ limit: 'find' }, { limit: 'join' }] });
    expect(await get<AccountStatus>(ama, '/v1/me/decisions')).toMatchObject({ standing: 'good', off: [], counts: {} });
    expect(await told(ama)).toEqual(['space-violation']);
  });
  it('closes only when a second person agrees, and an appeal opens it again', async () => {
    await breaks(ama, { rule: 'never-allowed' });
    const id = (await how()).decisions[0]!.id;
    expect(await how()).toMatchObject({ standing: 'paused', decisions: [{ closing: true }] });
    expect((await post(kofi, `/v1/spaces/${space}/posts`, { body: 'Hello?' })).json().message).toMatch(/^Writing is off/);
    expect((await get<{ items: unknown[] }>(staff, '/internal/v1/safety/spaces')).items).toEqual([]);
    expect((await post(staff, `/internal/v1/safety/spaces/${id}`, { close: true })).statusCode).toBe(403);
    expect((await get<{ items: object[] }>(second, '/internal/v1/safety/spaces')).items).toMatchObject([{ id, name: 'Highlife nights', ask: 'close', why: 'runner' }]);
    expect((await post(second, `/internal/v1/safety/spaces/${id}`, { close: true })).json()).toEqual({ ok: true });
    expect((await app.inject({ url: `/v1/spaces/${space}`, headers: kofi.h })).statusCode).toBe(404);
    // Members hear it once, only in YuhShi, without who or what; those who ran it have their own notice.
    const sweep = () => sweepViolations({ db, now: () => clock } as unknown as AppContext);
    await sweep();
    await sweep();
    expect(await told(kofi)).toEqual(['space-closed']);
    expect(await told(ama)).not.toContain('space-closed');
    const n = (await get<{ items: Array<{ kind: string; link: { thing: object }; person: unknown }> }>(kofi, '/v1/notifications')).items[0]!;
    expect(n).toMatchObject({ kind: 'space-closed', person: null, link: { thing: { name: 'Highlife nights' } } });
    expect(JSON.stringify(n)).not.toMatch(/never-allowed|ama/);
    expect((await db.query<{ push: unknown }>("SELECT push FROM notifications WHERE kind = 'space-closed'"))[0]!.push).toBe('none');
    // The founder still reads why, can't start again at once, and may appeal to a third person.
    await db.query('UPDATE decisions SET reversed_at = decided_at WHERE target_id = $1', [ama.id]);
    expect((await how()).standing).toBe('closed');
    expect((await post(ama, '/v1/spaces', { name: 'Highlife again', type: 'interest', access: 'open' })).json().message).toContain('30 days');
    expect((await post(ama, `/v1/spaces/${space}/status/${id}/appeal`, { note: 'It was a film scene.' })).json()).toEqual({ ok: true });
    expect((await post(ama, `/v1/spaces/${space}/status/${id}/appeal`)).statusCode).toBe(409);
    expect((await post(second, `/internal/v1/safety/spaces/${id}`, { appeal: 'overturned' })).statusCode).toBe(403);
    await reviewer(eve);
    expect((await get<{ items: object[] }>(eve, '/internal/v1/safety/spaces')).items).toMatchObject([{ id, ask: 'appeal', note: 'It was a film scene.' }]);
    expect((await post(eve, `/internal/v1/safety/spaces/${id}`, { appeal: 'overturned' })).json()).toEqual({ ok: true });
    expect(await how()).toMatchObject({ standing: 'good', count: 0, off: [], decisions: [{ reversed: true, appeal: { status: 'decided', outcome: 'overturned' } }] });
    expect((await app.inject({ url: `/v1/spaces/${space}`, headers: kofi.h })).statusCode).toBe(200);
    await sweep();
    await sweep();
    expect(await told(kofi)).toEqual(['space-closed', 'space-open-again']);
  });
  it('leaves a YuhSpace its owner deleted deleted, and tells nobody', async () => {
    await breaks(ama, { rule: 'never-allowed' });
    const id = (await how()).decisions[0]!.id;
    expect((await app.inject({ method: 'DELETE', url: `/v1/spaces/${space}`, headers: ama.h })).statusCode).toBe(200);
    later(1);
    await post(second, `/internal/v1/safety/spaces/${id}`, { close: true });
    await post(ama, `/v1/spaces/${space}/status/${id}/appeal`);
    await reviewer(eve);
    await post(eve, `/internal/v1/safety/spaces/${id}`, { appeal: 'overturned' });
    await sweepViolations({ db, now: () => clock } as unknown as AppContext);
    expect(await told(kofi)).toEqual([]);
    expect((await app.inject({ url: `/v1/spaces/${space}`, headers: kofi.h })).statusCode).toBe(404);
  });
  it('goes with the decision it came from', async () => {
    const d = await breaks(ama);
    expect((await how()).count).toBe(1);
    await db.transaction((tx) => undo(tx as unknown as Db, d, second.id, clock));
    expect(await how()).toMatchObject({ standing: 'good', count: 0 });
  });
});
