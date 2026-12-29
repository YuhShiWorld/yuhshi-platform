/** Keep up with more than people: YuhKin, YuhSpace, YuhShi Courses, shops, YuhTopics, places and YuhBlog topics (Keep up settings, section 1; build session M1). */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { MemoryFileStore, MemoryVault, TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import type { KeepUpSetting } from '@yuhshi/registers/keepup';
import { applyThing, push, stoppedThing, thingKinds, thingPreset, THINGS, thingStart, type ThingTarget } from '@yuhshi/registers/push';
import { sendRoundUps, tellKeepUps } from '../src/modules/keep-up-news';
import { noteThings, sweepThings } from '../src/modules/keep-up-things';
import { line } from '../src/modules/push';
import { buildServer, type AppContext } from '../src/server';

let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let clock: Date;
let ctx: AppContext;
type Who = { id: string; token: string };
beforeEach(async () => {
  clock = new Date('2026-12-01T10:00:00.000Z');
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  const options = { db, providers: { email: mail, ageCheck: new TestAgeCheckProvider(), payments: new TestPaymentsProvider(), textMessages: new TestTextMessageProvider(), imageScan: new TestImageScanner() }, siteOrigin: 'https://yuhshi.com', now: () => clock, files: new MemoryFileStore() };
  app = await buildServer(options);
  ctx = { ...options, vault: new MemoryVault() } as unknown as AppContext;
});
afterEach(async () => {
  await app.close();
  await db.close();
});
const at = (minutes = 0) => new Date(clock.getTime() + minutes * 60_000).toISOString();
const later = (minutes: number) => (clock = new Date(clock.getTime() + minutes * 60_000));
const get = async (w: Who, url: string) => (await app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${w.token}` } })).json();
async function person(name: string): Promise<Who> {
  await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email: `${name}@example.com` } });
  const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
  const r = (await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } })).json() as { userId: string; sessionToken: string };
  await db.query("UPDATE users SET display_name = $2, age_checked_at = $3, country = 'CM', push_zone = 'UTC' WHERE id = $1", [r.userId, name, at()]);
  await db.query("INSERT INTO usernames (name, owner_id, status, claimed_at) VALUES ($1, $2, 'current', now())", [name.toLowerCase(), r.userId]);
  return { id: r.userId, token: r.sessionToken };
}
const set = (w: Who, target: ThingTarget, id: string, s: KeepUpSetting = thingStart(target)) => db.query('INSERT INTO keep_up_settings (user_id, target_kind, target_id, setting, updated_at) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (user_id, target_kind, target_id) DO UPDATE SET setting = $4, updated_at = $5', [w.id, target, id, JSON.stringify(s), at()]);
const video = async (w: Who, topic: string | null, o: { tags?: string[]; format?: string; except?: string[] } = {}) => {
  const id = newId('video');
  await db.query("INSERT INTO video_posts (id, owner_id, format, status, visibility, comments, hold_comments, open_to_requests, title, seconds, width, height, copies, created_at, posted_at, except_ids, topic, hashtags, country) VALUES ($1, $2, $3, 'posted', 'everyone', 'everyone', false, false, 'Harvest', 10, 720, 1280, '{}', $4, $4, $5, $6, $7, 'CM')", [id, w.id, o.format ?? 'glints', at(), o.except ?? [], topic, o.tags ?? []]);
  return id;
};
const notes = async (w: Who) => db.query<{ id: string; kind: string; link: { news?: string[][]; thing?: { name: string | null; interest?: string }; live?: string }; why: object }>('SELECT id, kind, link, why FROM notifications WHERE user_id = $1 ORDER BY at, id', [w.id]);
const space = async (w: Who, members: Who[]) => {
  await db.query("INSERT INTO yuh_spaces (id, founder_id, name, type, access, created_at, updated_at) VALUES ('spc_1', $1, 'Weavers of Bonwire', 'community', 'open', $2, $2)", [w.id, at()]);
  for (const [m, role] of [[w, 'founder'], ...members.map((x) => [x, 'member'])] as [Who, string][]) await db.query("INSERT INTO yuh_space_members (space_id, user_id, role, joined_at) VALUES ('spc_1', $1, $2, $3)", [m.id, role, at()]);
};
const course = async (w: Who, learners: Who[]) => {
  await db.query("INSERT INTO learn_courses (id, code, teacher_id, title, subject, status, opened_at, created_at, updated_at) VALUES ('crs_1', 'crs1', $1, 'First strokes', 'language', 'open', $2, $2, $2)", [w.id, at()]);
  for (const m of learners) await db.query("INSERT INTO learn_enrolments (course_id, user_id, at) VALUES ('crs_1', $1, $2)", [m.id, at()]);
};
const kin = async (members: Who[]) => {
  await db.query("INSERT INTO kin_groups (id, interest, core, created_at, approved_at) VALUES ('kin_music', 'music', true, $1, $1) ON CONFLICT DO NOTHING", [at()]);
  for (const m of members) await db.query("INSERT INTO kin_members (group_id, user_id, joined_at) VALUES ('kin_music', $1, $2)", [m.id, at()]);
};
const roundUp = async (w: Who, when = '2026-12-01T18:01:00.000Z') => {
  clock = new Date(when);
  await sendRoundUps(ctx);
  const n = (await notes(w)).filter((x) => x.kind === 'keep-up-round-up').at(-1);
  return n ? ((await get(w, `/v1/me/keep-up-news/${n.id}`)).things as { target: string; id: string; name: string | null; interest?: string; kinds: string[] }[]) : null;
};

describe('the ready choices', () => {
  it('are only those that mean something for each, and only kinds that can tell something today', () => {
    for (const t of THINGS) {
      expect(thingKinds(t).length, t).toBeGreaterThan(0);
      const start = thingStart(t);
      expect(thingPreset(t, start), t).toBe(t === 'space' || t === 'course' || t === 'kin' ? 'essentials' : 'daily');
      for (const p of push.things.of[t].presets.filter((x) => x !== 'choice')) expect(thingPreset(t, applyThing(t, p as never, start)), `${t} ${p}`).toBe(p);
      // A choice made for many at once leaves alone what it means nothing for.
      expect(applyThing(t, 'videos', start)).toEqual(start);
    }
    // A YuhTopic never comes right away, whatever is sent.
    expect(Object.values(applyThing('topic', 'daily', { ...thingStart('topic'), kinds: { 'round-up': 'now' } }).kinds)).not.toContain('now');
  });
});

describe('news from more than people', () => {
  it('a YuhKin and a YuhSpace: one line each with the kinds, never your own, never across a block, never a count', async () => {
    const [ama, kofi, lin] = [await person('Ama'), await person('Kofi'), await person('Lin')];
    await kin([ama, kofi, lin]);
    await space(kofi, [ama, lin]);
    later(5);
    const say = (w: Who) => db.query("INSERT INTO kin_posts (id, group_id, author_id, body, created_at) VALUES ($1, 'kin_music', $2, 'Hello', $3)", [newId('kinPost'), w.id, at()]);
    await say(kofi);
    await say(kofi);
    await db.query("INSERT INTO yuh_events (id, host_id, title, topic, starts_at, minutes, audience, created_at, updated_at) VALUES ('yev_1', $1, 'Drums', 'music', $2, 60, 'public', $3, $3)", [kofi.id, at(60 * 48), at()]);
    await db.query("INSERT INTO yuh_space_posts (id, space_id, author_id, body, created_at) VALUES ('p1', 'spc_1', $1, 'Meeting on Friday', $2), ('p2', 'spc_1', $3, 'Hi', $2)", [kofi.id, at(), lin.id]);
    expect(await roundUp(ama)).toEqual([
      { target: 'kin', id: 'kin_music', name: null, interest: 'music', kinds: ['posts', 'events'] },
      { target: 'space', id: 'spc_1', name: 'Weavers of Bonwire', kinds: ['announcements', 'posts'] },
    ]);
    // Kofi hears only what others wrote.
    const n = (await notes(kofi)).find((x) => x.kind === 'keep-up-round-up')!;
    expect(n.link.news).toEqual([['space', 'spc_1', 'posts']]);
    clock = new Date('2026-12-02T10:00:00.000Z');
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [kofi.id, ama.id, at()]);
    await say(kofi);
    expect((await notes(ama)).length).toBe(1);
    await roundUp(ama, '2026-12-02T18:01:00.000Z');
    expect((await notes(ama)).length).toBe(1);
  });
  it('in a YuhKin: an announcement for everyone, answers only for whoever was answered, and only once', async () => {
    const [ama, kofi, lin] = [await person('Ama'), await person('Kofi'), await person('Lin')];
    await kin([ama, kofi, lin]);
    // Ama wants everything once a day; Lin is as at the start, so answers reach her at once and not again here.
    await set(ama, 'kin', 'kin_music', applyThing('kin', 'daily', thingStart('kin')));
    later(5);
    const say = (id: string, w: Who) => db.query("INSERT INTO kin_posts (id, group_id, author_id, body, created_at) VALUES ($1, 'kin_music', $2, 'Hello', $3)", [id, w.id, at()]);
    await say('kpo_a', ama);
    await say('kpo_l', lin);
    later(5);
    for (const [i, on] of ['kpo_a', 'kpo_l'].entries()) await db.query("INSERT INTO kin_replies (id, post_id, author_id, body, created_at) VALUES ($1, $2, $3, 'Yes', $4)", [`krp_${i}`, on, kofi.id, at()]);
    await db.query("INSERT INTO kin_announcements (id, group_id, body, days, made_by, made_at, decided_by, decided_at, approved, until_at) VALUES ('kan_1', 'kin_music', 'News', 7, $1, $3, $2, $3, true, $4)", [kofi.id, lin.id, at(), at(60 * 24 * 7)]);
    expect(await tellKeepUps(ctx)).toEqual({ told: 0 });
    expect((await roundUp(ama))?.[0]?.kinds.sort()).toEqual(['announcements', 'posts', 'replies']);
    const n = (await notes(lin)).find((x) => x.kind === 'keep-up-round-up')!;
    expect(n.link.news!.flatMap((x) => x.slice(2)).sort()).toEqual(['announcements', 'posts']);
    expect((await notes(kofi)).find((x) => x.kind === 'keep-up-round-up')!.link.news!.flatMap((x) => x.slice(2)).sort()).toEqual(['announcements', 'posts']);
  });
  it('a live room in a YuhSpace comes right away, once an hour; a post waits; Nothing and quiet hours hold', async () => {
    const [ama, kofi, lin] = [await person('Ama'), await person('Kofi'), await person('Lin')];
    await space(kofi, [ama, lin]);
    await set(lin, 'space', 'spc_1', applyThing('space', 'nothing', thingStart('space')));
    await tellKeepUps(ctx);
    later(1);
    const room = (id: string) => db.query("INSERT INTO yuh_space_rooms (id, space_id, title, opened_by, opened_at) VALUES ($1, 'spc_1', 'Evening chat', $2, $3)", [id, kofi.id, at()]);
    await room('r1');
    await db.query("INSERT INTO yuh_space_discussions (id, space_id, author_id, title, body, created_at, last_at) VALUES ('d1', 'spc_1', $1, 'Dyes', 'Which?', $2, $2)", [kofi.id, at()]);
    later(1);
    expect(await tellKeepUps(ctx)).toEqual({ told: 1 });
    const [n] = await notes(ama);
    expect(n).toMatchObject({ kind: 'keep-up-thing', link: { live: 'yes', thing: { name: 'Weavers of Bonwire' } }, why: { because: 'thing', what: 'live' } });
    expect(line('en', n as never, null, true)).toBe('A live room is open in Weavers of Bonwire');
    expect(line('en', n as never, null, false)).toBe('Something new in YuhShi');
    await room('r2');
    later(1);
    expect(await tellKeepUps(ctx)).toEqual({ told: 0 });
    later(90);
    await db.query('UPDATE users SET push_prefs = $2 WHERE id = $1', [ama.id, JSON.stringify({ quiet: { from: 11, to: 13 } })]);
    await tellKeepUps(ctx);
    await room('r3');
    later(1);
    expect(await tellKeepUps(ctx)).toEqual({ told: 0 });
    expect(await notes(lin)).toHaveLength(0);
    expect(await roundUp(ama)).toEqual([{ target: 'space', id: 'spc_1', name: 'Weavers of Bonwire', kinds: ['posts', 'live'] }]);
  });
  it('a YuhShi Course: a new lesson once, never when lessons are only moved, and when it closes', async () => {
    const [ama, kofi] = [await person('Ama'), await person('Kofi')];
    await course(kofi, [ama]);
    const v = await video(kofi, null, { format: 'lessons' });
    later(1);
    const put = async () => {
      await db.query("UPDATE learn_courses SET updated_at = $1 WHERE id = 'crs_1'", [at()]);
      await db.query("DELETE FROM learn_course_lessons WHERE course_id = 'crs_1'");
      await db.query("INSERT INTO learn_course_lessons (course_id, lesson_id, position) VALUES ('crs_1', $1, 0)", [v]);
      await noteThings(ctx);
    };
    await noteThings(ctx);
    await put();
    expect(await roundUp(ama)).toEqual([{ target: 'course', id: 'crs_1', name: 'First strokes', kinds: ['lessons'] }]);
    clock = new Date('2026-12-02T10:00:00.000Z');
    await put();
    await roundUp(ama, '2026-12-02T18:01:00.000Z');
    expect((await notes(ama)).filter((x) => x.kind === 'keep-up-round-up')).toHaveLength(1);
    clock = new Date('2026-12-03T10:00:00.000Z');
    await db.query("UPDATE learn_courses SET status = 'closed', updated_at = $1 WHERE id = 'crs_1'", [at()]);
    await noteThings(ctx);
    expect((await roundUp(ama, '2026-12-03T18:01:00.000Z'))![0]!.kinds).toEqual(['changes']);
  });
  it('a shop: new items for whoever keeps up, a lower price only for what they saved, a higher one never', async () => {
    const [ama, kofi, lin] = [await person('Ama'), await person('Kofi'), await person('Lin')];
    for (const w of [ama, lin]) await set(w, 'shop', kofi.id);
    const list = (id: string) => db.query("INSERT INTO market_listings (id, owner_id, code, category, title, state, live, listed_at, created_at, updated_at) VALUES ($1, $2, $1, 'art', 'Basket', 'listed', '{\"title\":\"Basket\",\"prices\":{\"personal\":900}}', $3, $3, $3)", [id, kofi.id, at()]);
    await list('lst_1');
    expect((await roundUp(ama))![0]).toEqual({ target: 'shop', id: kofi.id, name: '@kofi', item: 'lst_1', kinds: ['listings'] });
    clock = new Date('2026-12-02T10:00:00.000Z');
    await db.query("INSERT INTO saved_lists (id, owner_id, kind, name, visibility, created_at, updated_at) VALUES ('svl_1', $1, 'own', 'Later', 'private', $2, $2)", [ama.id, at()]);
    await db.query("INSERT INTO market_list_items (list_id, listing_id, at) VALUES ('svl_1', 'lst_1', $1)", [at()]);
    await noteThings(ctx);
    const price = async (c: number) => { await db.query("UPDATE market_listings SET live = jsonb_set(live, '{prices,personal}', to_jsonb($1::int)), updated_at = $2 WHERE id = 'lst_1'", [c, at()]); await noteThings(ctx); };
    await price(1200);
    await roundUp(ama, '2026-12-02T18:01:00.000Z');
    expect(await notes(ama)).toHaveLength(1);
    clock = new Date('2026-12-03T10:00:00.000Z');
    await price(500);
    expect((await roundUp(ama, '2026-12-03T18:01:00.000Z'))![0]!.kinds).toEqual(['price-drops']);
    expect(await notes(lin)).toHaveLength(1);
  });
  it('a YuhTopic, a place and a YuhBlog topic; stopping works like any other change and the row goes', async () => {
    const [ama, kofi] = [await person('Ama'), await person('Kofi')];
    await db.query("INSERT INTO blog_topics (id, name, created_by, created_at) VALUES ('safety', 'Safety', $1, $2) ON CONFLICT DO NOTHING", [kofi.id, at()]);
    await set(ama, 'topic', 'street food', { ...thingStart('topic'), level: 'everything' });
    await set(ama, 'place', 'CM');
    await set(ama, 'blog-topic', 'safety');
    await tellKeepUps(ctx);
    later(1);
    await video(kofi, null, { tags: ['streetfood'] });
    await video(kofi, 'Morning rituals');
    await video(kofi, 'Street food', { except: [ama.id] });
    await db.query("INSERT INTO blog_posts (id, slug, status, author_id, author_name, live_title, live_topics, countries, publish_at, published_at, updated_at, created_at) VALUES ('blg_1', 'a', 'published', $1, 'Kofi', 'Stay safe', '{safety}', '{CM}', $2, $2, $2, $2)", [kofi.id, at()]);
    later(1);
    // Never right away for a YuhTopic, even with Everything.
    expect(await tellKeepUps(ctx)).toEqual({ told: 0 });
    expect((await get(ama, '/v1/me/keep-up-things')).things.map((t: { target: string; name: string | null }) => [t.target, t.name])).toEqual([['blog-topic', 'Safety'], ['place', null], ['topic', 'Street food']]);
    const got = (await roundUp(ama))!;
    expect(Object.fromEntries(got.map((t) => [t.target, t.kinds]))).toEqual({ topic: ['round-up'], place: ['daily', 'blog-posts'], 'blog-topic': ['posts'] });
    await set(ama, 'topic', 'street food', stoppedThing('topic'));
    expect((await get(ama, '/v1/me/keep-up-things')).things).toHaveLength(2);
    later(60 * 25);
    expect(await sweepThings(ctx)).toEqual({ gone: 1 });
  });
  it('a culture day of a place is in the round-up a few days before it, once', async () => {
    const ama = await person('Ama');
    await set(ama, 'place', 'GH');
    // Farmers' Day in Ghana is on 4 December 2026: told on the 1st.
    clock = new Date('2026-12-01T10:00:00.000Z');
    expect((await roundUp(ama, '2026-12-01T18:01:00.000Z'))![0]).toMatchObject({ target: 'place', kinds: ['culture-days'] });
    const before = (await notes(ama)).length;
    clock = new Date('2026-12-02T18:01:00.000Z');
    await sendRoundUps(ctx);
    expect(await notes(ama)).toHaveLength(before);
  });
  it('In YuhLetter: its line is in Sunday’s email and nowhere else', async () => {
    const [ama, kofi] = [await person('Ama'), await person('Kofi')];
    await kin([ama, kofi]);
    await set(ama, 'kin', 'kin_music', { ...thingStart('kin'), where: ['letter'] });
    clock = new Date('2026-12-03T10:00:00.000Z');
    await db.query("INSERT INTO kin_posts (id, group_id, author_id, body, created_at) VALUES ('kp', 'kin_music', $1, 'Hello', $2)", [kofi.id, at()]);
    expect(await roundUp(ama, '2026-12-03T18:01:00.000Z')).toBeNull();
    clock = new Date('2026-12-06T18:01:00.000Z');
    await sendRoundUps(ctx);
    const got = mail.outbox.filter((m) => m.subject === 'This week from your keep ups');
    expect(got).toHaveLength(1);
    expect(got[0]!.text).toContain('Music: New posts');
    expect(await notes(ama)).toHaveLength(0);
  });
});
