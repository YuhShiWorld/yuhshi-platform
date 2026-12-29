/** Asking the room and watch parties (registers/live-moments.v1.json): answers to the host alone, never a number, one clock. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { liveMoments as L } from '@yuhshi/registers/live-moments';
import { newId } from '@yuhshi/contracts';
import { sweepLiveMoments } from '../src/modules/live-moments';
import { sweepRoomReactions } from '../src/room-reactions';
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

const now = () => clock.toISOString();
async function pub(host: Who, watching: Who[]) {
  const id = newId('pub');
  await db.query("INSERT INTO pub_streams (id, host_id, audience, except_ids, invited_ids, country, keep_replay, started_at, counted_at) VALUES ($1, $2, 'public', '{}', '{}', 'GH', false, $3, $3)", [id, host.userId, now()]);
  for (const u of [host, ...watching]) await db.query('INSERT INTO pub_people (stream_id, user_id, joined_at, seen_at, on_screen) VALUES ($1, $2, $3, $3, false)', [id, u.userId, now()]);
  return `/v1/live/pub/${id}/moments`;
}
async function event(host: Who, watching: Who[]) {
  const id = newId('yuhEvent');
  await db.query("INSERT INTO yuh_events (id, host_id, title, topic, starts_at, minutes, audience, created_at, updated_at, started_at) VALUES ($1, $2, 'Film night', 'music', $3, 60, 'public', $3, $3, $3)", [id, host.userId, now()]);
  for (const u of [host, ...watching]) await db.query('INSERT INTO yuh_event_people (event_id, user_id, joined_at, attended, on_stage) VALUES ($1, $2, $3, true, false)', [id, u.userId, now()]);
  return { id, at: `/v1/live/event/${id}/moments` };
}
async function spaceRoom(host: Who, inside: Who[]) {
  const [space, id] = [newId('space'), newId('spaceRoom')];
  await db.query("INSERT INTO yuh_spaces (id, name, type, access, founder_id, created_at, updated_at) VALUES ($1, 'Weavers', 'hobby', 'open', $2, $3, $3)", [space, host.userId, now()]);
  await db.query("INSERT INTO yuh_space_rooms (id, space_id, title, opened_by, opened_at) VALUES ($1, $2, 'Evening chat', $3, $4)", [id, space, host.userId, now()]);
  for (const u of [host, ...inside]) await db.query('INSERT INTO yuh_space_room_people (room_id, user_id, joined_at, seen_at, on_stage) VALUES ($1, $2, $3, $3, false)', [id, u.userId, now()]);
  return `/v1/live/space/${id}/moments`;
}
async function video(owner: Who, over: Record<string, unknown> = {}) {
  const id = newId('video');
  const row = { id, owner_id: owner.userId, format: 'glints', status: 'posted', visibility: 'everyone', title: 'Kente from thread to cloth', seconds: 60, width: 1280, height: 720, copies: JSON.stringify({ main: { key: 'video/secret', type: 'video/mp4', bytes: 9_000_000, width: 1280, height: 720 } }), comments: 'everyone', created_at: now(), posted_at: now(), ...over };
  await db.query(`INSERT INTO video_posts (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map((_, i) => `$${i + 1}`).join(', ')})`, Object.values(row));
  return id;
}
const block = (a: Who, b: Who) => db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [a.userId, b.userId, now()]);

describe('asking the room', () => {
  it('runs a poll that ends in words, never numbers, for the host too', async () => {
    const [host, ...them] = [await member('kofi', 'GH'), await member('ama', 'NG'), await member('ana', 'BR'), await member('yuki', 'JP'), await member('tom', 'GB'), await member('lea', 'FR')] as [Who, ...Who[]];
    const at = await pub(host, them);
    expect(await call('POST', them[0]!, `${at}/ask`, { kind: 'poll', words: 'Rice or bread?', options: ['Rice', 'Bread'] })).toMatchObject({ status: 403 });
    expect(await call('POST', host, `${at}/ask`, { kind: 'poll', words: 'Rice or bread?', options: ['Rice'] })).toMatchObject({ code: 'invalid', field: 'options' });
    expect(await call('POST', host, `${at}/ask`, { kind: 'poll', words: 'Rice or bread?', options: ['Rice', 'rice'] })).toMatchObject({ code: 'invalid' });
    expect(await call('POST', host, `${at}/ask`, { kind: 'poll', words: 'Call +233 24 123 4567', options: ['Yes', 'No'] })).toMatchObject({ code: 'invalid' });
    const ask = (await call('POST', host, `${at}/ask`, { kind: 'poll', words: 'Rice or bread?', options: ['Rice', 'Bread'] })).ask;
    expect(await call('POST', host, `${at}/answer`, { ask: ask.id, choice: 0 })).toMatchObject({ status: 403 });
    expect(await call('POST', them[0]!, `${at}/answer`, { ask: ask.id, choice: 7 })).toMatchObject({ code: 'invalid' });
    for (const [i, u] of them.slice(0, 4).entries()) expect((await call('POST', u, `${at}/answer`, { ask: ask.id, choice: i % 2 })).ask.mine.choice).toBe(i % 2);
    expect((await call('GET', host, at)).ask.ready).toBe(false);
    expect(await call('POST', host, `${at}/outcome`)).toMatchObject({ code: 'conflict' });
    await call('POST', them[4]!, `${at}/answer`, { ask: ask.id, choice: 1 });
    // Changing your mind counts once.
    await call('POST', them[4]!, `${at}/answer`, { ask: ask.id, choice: 0 });
    const seen = await call('GET', host, at);
    expect(seen.ask).toMatchObject({ ready: true, outcome: null, answers: [] });
    expect((await call('POST', host, `${at}/outcome`)).ask.outcome).toEqual({ kind: 'most', option: 0 });
    const guest = await call('GET', them[0]!, at);
    expect(guest.ask).toMatchObject({ outcome: { kind: 'most', option: 0 }, answers: null, ready: null });
    expect(await call('POST', them[0]!, `${at}/answer`, { ask: ask.id, choice: 1 })).toMatchObject({ code: 'conflict' });
    expect((await call('POST', host, `${at}/away`)).ask).toBeNull();
  });

  it('keeps questions between a person and the host until the host shows one; changing it takes it off', async () => {
    const [kofi, ama, ana, yuki] = [await member('kofi', 'GH'), await member('ama', 'NG'), await member('ana', 'BR'), await member('yuki', 'JP')];
    const at = await pub(kofi, [ama, ana, yuki]);
    const ask = (await call('POST', kofi, `${at}/ask`, { kind: 'question' })).ask;
    expect(await call('POST', ama, `${at}/answer`, { ask: ask.id, words: 'Write me at ama@example.com' })).toMatchObject({ code: 'invalid' });
    await call('POST', ama, `${at}/answer`, { ask: ask.id, words: 'How long does one cloth take?' });
    expect((await call('GET', ana, at)).ask).toMatchObject({ shown: null, answers: null, mine: null });
    const got = (await call('GET', kofi, at)).ask.answers;
    expect(got).toMatchObject([{ words: 'How long does one cloth take?', by: { name: 'ama', country: 'NG' } }]);
    expect(await call('POST', ama, `${at}/show`, { answer: got[0].id })).toMatchObject({ status: 403 });
    await call('POST', kofi, `${at}/show`, { answer: got[0].id });
    await block(yuki, ama);
    expect((await call('GET', ana, at)).ask.shown).toMatchObject({ words: 'How long does one cloth take?', by: { name: 'ama' } });
    expect((await call('GET', yuki, at)).ask.shown).toBeNull();
    // A report keeps the words; the reporter can block at the same time.
    expect(await call('POST', ana, `${at}/report`, { answer: got[0].id, reason: 'harassment', alsoBlock: true })).toMatchObject({ status: 200, ask: { shown: null } });
    expect(await db.query('SELECT target_id, subject_kind, note FROM reports')).toEqual([{ target_id: ama.userId, subject_kind: 'pub', note: 'Asked in the room: How long does one cloth take?' }]);
    await call('POST', ama, `${at}/answer`, { ask: ask.id, words: 'Something else' });
    expect((await call('GET', kofi, at)).ask).toMatchObject({ shown: null, answers: [{ words: 'Something else' }] });
    // Someone taken out goes with their words, and can no longer look in.
    await db.query('UPDATE pub_people SET removed_at = $2 WHERE user_id = $1', [ama.userId, now()]);
    expect((await call('GET', kofi, at)).ask.answers).toEqual([]);
    expect(await call('GET', ama, at)).toMatchObject({ status: 404 });
  });

  it('teaches the room a word with its language and meaning, and forgets it all a day later', async () => {
    const [kofi, ama] = [await member('kofi', 'GH'), await member('ama', 'NG')];
    const { id, at } = await event(kofi, [ama]);
    const ask = (await call('POST', kofi, `${at}/ask`, { kind: 'word' })).ask;
    expect(await call('POST', ama, `${at}/answer`, { ask: ask.id, words: 'Ẹ káàbọ̀', meaning: 'Welcome' })).toMatchObject({ code: 'invalid', field: 'lang' });
    await call('POST', ama, `${at}/answer`, { ask: ask.id, words: 'Ẹ káàbọ̀', meaning: 'Welcome', lang: 'yo' });
    const a = (await call('GET', kofi, at)).ask.answers[0];
    expect((await call('POST', kofi, `${at}/show`, { answer: a.id })).ask.shown).toMatchObject({ words: 'Ẹ káàbọ̀'.normalize('NFC'), meaning: 'Welcome', lang: 'yo' });
    await db.query('UPDATE yuh_events SET ended_at = $2 WHERE id = $1', [id, now()]);
    expect(await call('GET', ama, at)).toMatchObject({ status: 404 });
    expect((await sweepLiveMoments(ctx())).removed).toBe(0);
    later(L.keepHours * 60 + 1);
    expect((await sweepLiveMoments(ctx())).removed).toBe(1);
    expect(await db.query('SELECT 1 FROM room_answers')).toEqual([]);
  });
  it('asks a YuhSpace room too, led by whoever opened it, and forgets it a day after the room closes', async () => {
    const [kofi, ama, yuki] = [await member('kofi', 'GH'), await member('ama', 'NG'), await member('yuki', 'JP')];
    const at = await spaceRoom(kofi, [ama]);
    expect(await call('GET', yuki, at)).toMatchObject({ status: 404 });
    expect(await call('POST', ama, `${at}/ask`, { kind: 'question' })).toMatchObject({ status: 403 });
    const ask = (await call('POST', kofi, `${at}/ask`, { kind: 'question' })).ask;
    await call('POST', ama, `${at}/answer`, { ask: ask.id, words: 'Which thread first?' });
    const [said] = (await call('GET', kofi, at)).ask.answers;
    await call('POST', kofi, `${at}/show`, { answer: said.id });
    expect((await call('GET', ama, at)).ask.shown).toMatchObject({ words: 'Which thread first?' });
    expect(await call('POST', kofi, `${at.replace('/moments', '')}/party`, { video: 'vid_1' })).not.toMatchObject({ status: 200 });
    await db.query('UPDATE yuh_space_rooms SET closed_at = $1', [now()]);
    expect(await call('GET', ama, at)).toMatchObject({ status: 404 });
    expect((await sweepLiveMoments(ctx())).removed).toBe(0);
    later(25 * 60);
    expect((await sweepLiveMoments(ctx())).removed).toBe(1);
  });

  it('is only for people in the room', async () => {
    const [kofi, ama, out] = [await member('kofi', 'GH'), await member('ama', 'NG'), await member('out', 'KE')];
    const at = await pub(kofi, [ama]);
    expect(await call('GET', out, at)).toMatchObject({ status: 404 });
    expect(await call('GET', ama, at.replace('/pub/', '/space/'))).toMatchObject({ status: 404 });
  });
});

describe('watch parties', () => {
  it('plays one video for everyone by the server’s clock, moved only by the host', async () => {
    const [kofi, ama, ana] = [await member('kofi', 'GH'), await member('ama', 'NG'), await member('ana', 'BR')];
    const { at } = await event(kofi, [ama, ana]);
    const id = await video(kofi);
    expect(await call('POST', ama, `${at}/party`, { video: id })).toMatchObject({ status: 403 });
    expect((await call('POST', kofi, `${at}/party`, { video: id })).party).toMatchObject({ id, playing: true, at: 0, seconds: 60, wide: true, may: true });
    clock = new Date(clock.getTime() + 12_000);
    const seen = await call('GET', ama, at);
    expect(seen.party.at).toBeCloseTo(12);
    expect(seen.party.copies).toEqual({ main: { bytes: 9_000_000, height: 720 }, small: null });
    // Where the file is kept never leaves the server.
    expect(JSON.stringify(seen)).not.toContain('secret');
    expect((await call('POST', kofi, `${at}/party`, { playing: false })).party).toMatchObject({ playing: false, at: 12 });
    clock = new Date(clock.getTime() + 30_000);
    expect((await call('POST', kofi, `${at}/party`, { playing: true })).party.at).toBe(12);
    expect((await call('POST', kofi, `${at}/party`, { at: 9_999 })).party.at).toBe(60);
    // Taken down, it leaves the room by itself.
    await db.query("UPDATE video_posts SET status = 'removed' WHERE id = $1", [id]);
    expect((await call('GET', ama, at)).party).toBeNull();
    expect((await call('DELETE', kofi, `${at}/party`)).party).toBeNull();
  });
  it('plays only videos posted to Everyone, never in a YuhPub, and never shows one to someone its creator blocked', async () => {
    const [kofi, ama, maker] = [await member('kofi', 'GH'), await member('ama', 'NG'), await member('maker', 'KE')];
    const { at } = await event(kofi, [ama]);
    for (const over of [{ visibility: 'connected' }, { format: 'lessons' }, { format: 'yarns' }]) expect(await call('POST', kofi, `${at}/party`, { video: await video(kofi, over) })).toMatchObject({ status: 404 });
    const theirs = await video(maker);
    expect((await call('GET', kofi, `${at}/party/choices`)).videos).toEqual([]);
    await db.query("INSERT INTO saved_lists (id, owner_id, kind, created_at, updated_at) VALUES ('lst_1', $1, 'later', $2, $2)", [kofi.userId, now()]);
    await db.query("INSERT INTO saved_list_items (list_id, video_id, at) VALUES ('lst_1', $1, $2)", [theirs, now()]);
    expect((await call('GET', kofi, `${at}/party/choices`)).videos).toMatchObject([{ id: theirs, by: 'maker' }]);
    await call('POST', kofi, `${at}/party`, { video: theirs });
    await block(maker, ama);
    expect((await call('GET', ama, at)).party.may).toBe(false);
    expect((await call('GET', kofi, at)).party.may).toBe(true);
    const live = await pub(kofi, [ama]);
    expect(await call('POST', kofi, `${live}/party`, { video: theirs })).toMatchObject({ code: 'invalid' });
  });
});

describe('a game YuhAssist hosts', () => {
  it('asks only when the host says so, keeps the answer until it is shown, and never says who was right', async () => {
    const [host, ama, ana] = [await member('kofi', 'GH'), await member('ama', 'NG'), await member('ana', 'BR')];
    const at = await pub(host, [ama, ana]);
    expect((await call('POST', ama, `${at}/ask`, { kind: 'game', game: 'guess' })).status).toBe(403);
    expect((await call('POST', host, `${at}/ask`, { kind: 'game', game: 'bingo' })).status).toBe(422);
    const started = await call('POST', host, `${at}/ask`, { kind: 'game', game: 'guess' });
    expect(started.ask).toMatchObject({ kind: 'game', words: null, outcome: null, ready: true, game: { game: 'guess', more: true } });
    expect(started.ask.game.clues).toHaveLength(1);
    for (const u of [host, ama]) expect(JSON.stringify(await call('GET', u, at))).not.toMatch(/"answer":|"used"|"out"/);
    const kept = (await db.query<{ game: { answer: number } }>('SELECT game FROM room_asks'))[0]!.game.answer;
    expect((await call('POST', ama, `${at}/clue`)).status).toBe(403);
    const clued = await call('POST', host, `${at}/clue`);
    expect(clued.ask.game.clues).toHaveLength(2);
    const id = started.ask.id;
    expect((await call('POST', ama, `${at}/answer`, { ask: id, choice: kept })).ask.mine.choice).toBe(kept);
    await call('POST', ana, `${at}/answer`, { ask: id, choice: (kept + 1) % 4 });
    const hostSees = await call('GET', host, at);
    expect(hostSees.ask.answers).toEqual([]);
    expect(hostSees.ask.mine).toBeNull();
    const shown = await call('POST', host, `${at}/outcome`);
    expect(shown.ask.outcome).toEqual({ kind: 'answer', option: kept });
    expect(JSON.stringify(shown)).not.toContain(ama.userId);
    expect((await call('POST', ana, `${at}/answer`, { ask: id, choice: kept })).status).toBe(409);
    expect((await call('POST', host, `${at}/clue`)).status).toBe(409);
    expect((await call('GET', ana, at)).ask).toMatchObject({ mine: { choice: (kept + 1) % 4 }, outcome: { option: kept } });
  });
  it('This or that ends in words from enough answers, and a live never gets the same one twice', async () => {
    const people = [await member('kofi', 'GH'), await member('ama', 'NG'), await member('ana', 'BR'), await member('yuki', 'JP'), await member('tom', 'GB'), await member('lea', 'FR')];
    const [host, ...them] = people as [Who, ...Who[]];
    const { at } = await event(host, them);
    const first = await call('POST', host, `${at}/ask`, { kind: 'game', game: 'choice' });
    expect(first.ask).toMatchObject({ options: ['a', 'b'], ready: false });
    expect((await call('POST', host, `${at}/outcome`)).status).toBe(409);
    for (const u of them) await call('POST', u, `${at}/answer`, { ask: first.ask.id, choice: 1 });
    expect((await call('POST', host, `${at}/outcome`)).ask.outcome).toEqual({ kind: 'most', option: 1 });
    const seen = [first.ask.game.about];
    for (let i = 1; i < L.games.pairs.length; i++) {
      later(1);
      if (i === 5) await call('POST', host, `${at}/ask`, { kind: 'poll', words: 'Tea?', options: ['Yes', 'No'] });
      seen.push((await call('POST', host, `${at}/ask`, { kind: 'game', game: 'choice' })).ask.game.about);
    }
    expect(new Set(seen).size).toBe(L.games.pairs.length);
  });
});

describe('reactions in rooms', () => {
  it('goes to everyone in the room for a few seconds, listeners too, never the newest twice or across a block', async () => {
    const [host, ama, ana, tom] = [await member('kofi', 'GH'), await member('ama', 'NG'), await member('ana', 'BR'), await member('tom', 'GB')] as [Who, Who, Who, Who];
    const { id, at } = await event(host, [ama, ana]);
    const room = `/v1/live/event/${id}`;
    expect((await call('POST', tom, `${room}/react`, { react: 'wave' })).status).toBe(404);
    expect((await call('POST', ama, `${room}/react`, { react: 'heart' })).status).toBe(422);
    expect((await call('POST', ama, `${room}/react`, { react: 'wave' })).status).toBe(200);
    // Again within a moment: the first one stays.
    await call('POST', ama, `${room}/react`, { react: 'idea' });
    expect((await call('GET', host, at)).reactions).toMatchObject({ on: true, list: [{ userId: ama.userId, name: 'ama', country: 'NG', id: 'wave' }] });
    expect((await call('GET', ama, at)).reactions.list).toEqual([]);
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [ana.userId, ama.userId, now()]);
    expect((await call('GET', ana, at)).reactions.list).toEqual([]);
    later(1);
    expect((await call('GET', host, at)).reactions.list).toEqual([]);
    await sweepRoomReactions(ctx());
    expect(await db.query('SELECT 1 FROM room_reactions')).toHaveLength(0);
  });
  it('only the host turns them off for everyone, and nothing sent before stays', async () => {
    const [host, ama] = [await member('kofi', 'GH'), await member('ama', 'NG')] as [Who, Who];
    const at = await spaceRoom(host, [ama]);
    const room = at.replace('/moments', '');
    await call('POST', ama, `${room}/react`, { react: 'clapping' });
    expect((await call('POST', ama, `${room}/reactions`, { on: false })).status).toBe(403);
    expect((await call('POST', host, `${room}/reactions`, { on: false })).on).toBe(false);
    expect(await db.query('SELECT 1 FROM room_reactions')).toHaveLength(0);
    expect((await call('POST', ama, `${room}/react`, { react: 'wave' })).status).toBe(409);
    expect((await call('GET', ama, at)).reactions).toEqual({ on: false, list: [] });
    expect((await call('POST', host, `${room}/reactions`, { on: true })).on).toBe(true);
    expect((await call('POST', ama, `${room}/react`, { react: 'wave' })).status).toBe(200);
  });
  it('leaves a YuhPub to its own chat, and shows nothing of someone the host took out', async () => {
    const [host, ama, ana] = [await member('kofi', 'GH'), await member('ama', 'NG'), await member('ana', 'BR')] as [Who, Who, Who];
    const live = await pub(host, [ama]);
    expect((await call('GET', host, live)).reactions).toBeNull();
    expect((await call('POST', ama, `${live.replace('/moments', '')}/react`, { react: 'wave' })).status).toBe(404);
    const { id, at } = await event(host, [ama, ana]);
    await call('POST', ama, `/v1/live/event/${id}/react`, { react: 'wave' });
    await db.query('UPDATE yuh_event_people SET removed_at = $2 WHERE user_id = $1', [ama.userId, now()]);
    expect((await call('GET', ana, at)).reactions.list).toEqual([]);
  });
});
