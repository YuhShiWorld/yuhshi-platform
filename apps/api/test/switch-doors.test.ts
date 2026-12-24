/** Where other services ask the switches themselves: YuhLetter, the card in the app and YuhHop (registers/switches.v1.json). */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { sendLetters } from '../src/modules/letter';
import { hopOpenSweep } from '../src/modules/now';
import { buildServer, type AppContext } from '../src/server';

let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let clock: Date;
beforeEach(async () => {
  clock = new Date('2026-12-05T10:00:00.000Z');
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  app = await buildServer({ ownerUserIds: [], db, providers: { email: mail, ageCheck: new TestAgeCheckProvider(), payments: new TestPaymentsProvider(), textMessages: new TestTextMessageProvider(), imageScan: new TestImageScanner() }, siteOrigin: 'https://yuhshi.com', now: () => clock, environment: 'test' });
});
afterEach(async () => {
  await app.close();
  await db.close();
});
const off = (feature: string, place: string) => db.query('INSERT INTO feature_switches (feature, place, is_on, changed_at) VALUES ($1, $2, false, $3)', [feature, place, clock.toISOString()]);
async function member(email: string, country: string) {
  await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email } });
  const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
  const r = (await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } })).json() as { userId: string; sessionToken: string };
  await db.query('UPDATE users SET country = $2, age_checked_at = $3 WHERE id = $1', [r.userId, country, clock.toISOString()]);
  return { id: r.userId, h: { authorization: `Bearer ${r.sessionToken}` } };
}
let n = 0;
async function post(title: string, topics: string[], feature: string | null) {
  const id = `bpo_${(n += 1)}`;
  const at = clock.toISOString();
  await db.query("INSERT INTO blog_posts (id, slug, status, author_id, author_name, updated_at, created_at, published_at, live_title, live_summary, live_words, live_in_short, live_topics, live_feature) VALUES ($1, $2, 'published', 'usr_a', 'YuhShi', $3, $3, $3, $4, 'A summary.', 'Words.', '{One line}', $5, $6)", [id, `post-${n}`, at, title, topics, feature]);
  return id;
}

describe('posts about something that isn’t open where the reader is', () => {
  it('are left out of their YuhLetter; Safety and everything else still go', async () => {
    const at = clock.toISOString();
    const [ng, gh] = [await member('ng@example.com', 'NG'), await member('gh@example.com', 'GH')];
    await off('yuhmarket', 'NG');
    const ids = [await post('YuhMarket opens', ['culture'], 'yuhmarket'), await post('Drums of the coast', ['culture'], null), await post('Safer buying', ['safety'], 'yuhmarket')];
    for (const [i, u] of [['ng@example.com', ng.id], ['gh@example.com', gh.id], ['reader@example.com', null]].entries())
      await db.query("INSERT INTO letter_subscribers (id, email, user_id, topics, lang, time_zone, day, hour, confirmed_at, asked_at, manage_key) VALUES ($1, $2, $3, '{culture}', 'en', 'UTC', 'monday', 8, $4, $4, $5)", [`lts_${i}`, u[0], u[1], at, `key-${i}`]);
    await db.query("INSERT INTO letter_issues (id, status, post_ids, made_by, submitted_by, approved_by, approved_at, created_at) VALUES ('lti_1', 'approved', $2, 'usr_a', 'usr_a', 'usr_b', $1, $1)", [at, ids]);
    for (const id of ids) await db.query("INSERT INTO blog_letter_queue (post_id, queued_at, issue_id) VALUES ($1, $2, 'lti_1')", [id, at]);
    clock = new Date('2026-12-07T08:05:00.000Z');
    await sendLetters({ db, now: () => clock, environment: 'test', siteOrigin: 'https://yuhshi.com', providers: { email: mail } } as unknown as AppContext);
    const text = (email: string) => mail.outbox.filter((m) => m.to === email).at(-1)!.text;
    expect(text('ng@example.com')).not.toContain('YuhMarket opens');
    expect(text('ng@example.com')).toContain('Drums of the coast');
    expect(text('ng@example.com')).toContain('Safer buying');
    expect(text('gh@example.com')).toContain('YuhMarket opens');
    expect(text('reader@example.com')).toContain('YuhMarket opens');
  });
  it('are not the card in the app', async () => {
    const [ng, gh] = [await member('ng@example.com', 'NG'), await member('gh@example.com', 'GH')];
    await off('yuhmarket', 'NG');
    await post('YuhMarket opens', ['product-news'], 'yuhmarket');
    const card = async (h: object) => (await app.inject({ url: '/v1/blog/card', headers: h as never })).json().post;
    expect(await card(ng.h)).toBeNull();
    expect((await card(gh.h)).title).toBe('YuhMarket opens');
  });
});

describe('YuhHop', () => {
  it('says it isn’t open, and hides choosing who you meet, where staff switched them off', async () => {
    const u = await member('ng@example.com', 'NG');
    const look = async () => (await app.inject({ url: '/v1/now', headers: u.h })).json();
    expect(await look()).toMatchObject({ open: true, genderMatching: { open: true } });
    await off('hop-gender', 'NG');
    expect(await look()).toMatchObject({ open: true, genderMatching: { open: false } });
    await off('yuhhop', 'NG');
    expect(await look()).toMatchObject({ open: false });
  });
  it('tells nobody on the waiting list that it has opened before it has', async () => {
    const [ng, gh] = [await member('ng@example.com', 'NG'), await member('gh@example.com', 'GH')];
    for (const u of [ng, gh]) await db.query('INSERT INTO now_waitlist (user_id, country, asked_at) VALUES ($1, $2, $3)', [u.id, 'NG', clock.toISOString()]);
    const run = (environment: string) => hopOpenSweep({ db, now: () => clock, environment } as unknown as AppContext);
    expect(await run('live')).toEqual({ told: 0 });
    await off('yuhhop', 'NG');
    expect(await run('test')).toEqual({ told: 1 });
    expect(await db.query('SELECT user_id FROM now_waitlist')).toEqual([{ user_id: ng.id }]);
  });
});
