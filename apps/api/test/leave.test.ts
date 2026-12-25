/** Delete my account and Download my data (registers/leave.v1.json; owner approved, 2026-12-23; build session M1). */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { MemoryFileStore, MemoryVault, TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { hashToken } from '../src/auth';
import { AWAY, barred, keysIn, leavingOwner, sweepLeaving } from '../src/leave/delete';
import { BARRED_WORDS } from '../src/leave/join';
import { findAccount } from '../src/modules/security';
import { gather, sweepDownloads, zip } from '../src/leave/download';
import { isPersonColumn, plans } from '../src/leave/tables';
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
const confirm = (w: Who) => db.query("UPDATE sessions SET confirmed_until = $2 WHERE user_id = $1", [w.id, new Date(clock.getTime() + 600_000).toISOString()]);
async function person(name: string): Promise<Who> {
  const w = await signIn(`${name}@example.com`);
  await db.query("UPDATE users SET display_name = $2, real_name = $2, country = 'CM', meet_visible = true, pronunciation_key = $3 WHERE id = $1", [w.id, name, `pronunciation/${w.id}/a`]);
  await db.query("INSERT INTO usernames (name, owner_id, status, claimed_at) VALUES ($1, $2, 'current', now())", [name, w.id]);
  await files.put(`pronunciation/${w.id}/a`, new Uint8Array([1]), 'audio/webm');
  return w;
}
const at = () => clock.toISOString();
const rows = <T = Record<string, unknown>>(sql: string, ...p: unknown[]) => db.query<T>(sql, p);
const count = async (table: string, where: string, ...p: unknown[]) => (await rows<{ n: number }>(`SELECT count(*)::int AS n FROM ${table} WHERE ${where}`, ...p))[0]!.n;
async function video(owner: string, status = 'posted') {
  const id = newId('video');
  const copies = { main: { key: `videos/${id}`, type: 'video/mp4' }, still: { key: `videos/${id}.still` } };
  for (const c of Object.values(copies)) await files.put(c.key, new Uint8Array([1, 2]), 'video/mp4');
  await db.query("INSERT INTO video_posts (id, owner_id, format, status, visibility, comments, hold_comments, open_to_requests, title, seconds, width, height, copies, created_at, posted_at) VALUES ($1, $2, 'yuhyarns', $3, 'everyone', 'everyone', false, false, 'Harvest day', 10, 720, 1280, $4, $5, $5)", [id, owner, status, JSON.stringify(copies), at()]);
  return id;
}
async function photo(owner: string, kind: string, status = 'shown') {
  const id = newId('photo');
  const key = status === 'escalated' ? `evidence/${owner}/${id}` : `photos/${owner}/${id}/`;
  for (const w of status === 'escalated' ? [''] : ['320.webp', '640.webp']) await files.put(`${key}${w}`, new Uint8Array([9]), 'image/webp');
  await db.query('INSERT INTO profile_photos (id, user_id, kind, status, file_key, bytes, created_at, sizes) VALUES ($1, $2, $3, $4, $5, 1, $6, $7)', [id, owner, kind, status, key, at(), status === 'escalated' ? null : '320,640']);
  return { id, key };
}
/** Two people who write to each other, with a video, comments both ways, photos and a payment. */
async function world() {
  const ama = await person('ama_test');
  const kofi = await person('kofi_test');
  const mine = await video(ama.id);
  const his = await video(kofi.id);
  const c = (id: string, v: string, u: string, parent: string | null = null) => db.query("INSERT INTO video_comments (id, video_id, user_id, words, status, at, edits, parent_id) VALUES ($1, $2, $3, 'Lovely', 'shown', $4, 0, $5)", [id, v, u, at(), parent]);
  const [c1, c2, c3] = [newId('comment'), newId('comment'), newId('comment')];
  await c(c1, his, ama.id);
  await c(c2, his, kofi.id, c1);
  await c(c3, mine, kofi.id);
  const chat = newId('chat');
  const [a, b] = [ama.id, kofi.id].sort();
  await db.query('INSERT INTO chats (id, a_id, b_id, created_at, last_at) VALUES ($1, $2, $3, $4, $4)', [chat, a, b, at()]);
  const sent = await photo(ama.id, 'chat');
  const face = await photo(ama.id, 'gallery');
  const m = (id: string, who: string, words: string, attachment: string | null = null) => db.query('INSERT INTO chat_messages (id, chat_id, sender_id, words, at, attachment_kind, attachment_id) VALUES ($1, $2, $3, $4, $5, $6, $7)', [id, chat, who, words, at(), attachment ? 'photo' : null, attachment]);
  await m(newId('chatMessage'), ama.id, 'See you Saturday', sent.id);
  await m(newId('chatMessage'), kofi.id, 'I will bring yams');
  await db.query('INSERT INTO keep_up (user_id, creator_id, at) VALUES ($1, $2, $3), ($2, $1, $3)', [ama.id, kofi.id, at()]);
  return { ama, kofi, mine, his, c1, c2, c3, chat, sent, face };
}
const leaveNow = async (w: Who) => {
  await confirm(w);
  return call('POST', '/v1/me/leaving', w.token, { lang: 'en' });
};
const later = (days: number) => (clock = new Date(clock.getTime() + days * DAY));

describe('every table is accounted for', () => {
  it('knows each table, and each column holding a person', async () => {
    const cols = await rows<{ t: string; c: string }>("SELECT c.table_name AS t, c.column_name AS c FROM information_schema.columns c JOIN information_schema.tables t ON t.table_name = c.table_name AND t.table_schema = c.table_schema WHERE c.table_schema = 'public' AND t.table_type = 'BASE TABLE'");
    const tables = [...new Set(cols.map((x) => x.t))];
    expect(tables.filter((t) => !plans[t])).toEqual([]);
    expect(Object.keys(plans).filter((t) => !tables.includes(t))).toEqual([]);
    const refs = new Set((await rows<{ t: string; c: string }>("SELECT k.conrelid::regclass::text AS t, a.attname AS c FROM pg_constraint k JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = k.conkey[1] WHERE k.contype = 'f' AND k.confrelid = 'users'::regclass")).map((r) => `${r.t}.${r.c}`));
    const missing = cols.filter((x) => (isPersonColumn(x.c) || refs.has(`${x.t}.${x.c}`)) && ![...(plans[x.t]!.who ?? []), ...(plans[x.t]!.others ?? [])].includes(x.c)).map((x) => `${x.t}.${x.c}`);
    expect(missing).toEqual([]);
    const wrong = Object.entries(plans).flatMap(([t, p]) => [...(p.who ?? []), ...(p.others ?? []), ...(p.files ?? []), ...(p.at ? [p.at] : [])].filter((c) => !cols.some((x) => x.t === t && x.c === c)).map((c) => `${t}.${c}`));
    expect(wrong).toEqual([]);
  });
  it('takes file names only from key fields, never from something a person wrote', () => {
    expect(keysIn({ main: { key: 'videos/a', type: 'video/mp4', name: 'photos/someone-else' }, title: 'photos/x' })).toEqual(['videos/a']);
  });
});

describe('leaving', () => {
  it('asks to confirm it is you, then hides everything at once and signs out', async () => {
    const { ama, kofi, mine, c1 } = await world();
    expect((await call('POST', '/v1/me/leaving', ama.token, {})).json().code).toBe('confirmNeeded');
    const r = await leaveNow(ama);
    expect(r.json().until).toBe(new Date(clock.getTime() + 30 * DAY).toISOString());
    expect((await call('GET', '/v1/me/leaving', ama.token)).statusCode).toBe(401);
    expect((await rows('SELECT owner_id, status FROM usernames WHERE name = $1', 'ama_test'))[0]).toEqual({ owner_id: AWAY, status: 'previous' });
    expect((await rows('SELECT visibility FROM video_posts WHERE id = $1', mine))[0]).toEqual({ visibility: 'only-me' });
    expect((await rows('SELECT status FROM video_comments WHERE id = $1', c1))[0]).toEqual({ status: 'waiting' });
    expect(await count('keep_up', 'user_id = $1 OR creator_id = $1', ama.id)).toBe(0);
    expect((await call('GET', `/v1/chat/with/${ama.id}`, kofi.token)).json()).toMatchObject({ canWrite: false, person: { displayName: null, username: null } });
    expect(mail.last()!.text).toContain('Dec 31, 2026');
    expect(await leavingOwner(db, 'ama_test')).toBe(ama.id);
    expect((await findAccount(ctx, '@ama_test'))?.user.id).toBe(ama.id);
    const sentBefore = mail.last();
    await app.inject({ method: 'POST', url: '/v1/auth/username/start', payload: { username: 'ama_test' } });
    expect(mail.last()).not.toBe(sentBefore);
    expect(mail.last()!.to).toBe(ama.email);
    // The name can't be taken by somebody else.
    expect(await count('usernames', "name = 'ama_test'")).toBe(1);
    expect((await call('GET', '/v1/me/leaving', kofi.token)).json().leaving).toBeNull();
  });
  it('brings everything back when the person signs in again', async () => {
    const { ama, mine, c1 } = await world();
    const before = await rows('SELECT * FROM users WHERE id = $1', ama.id);
    await leaveNow(ama);
    later(29);
    const again = await signIn(ama.email);
    expect(again.id).toBe(ama.id);
    expect((await call('POST', '/v1/me/leaving/back', again.token)).json().back).toBe(true);
    // Only the last day they were here has moved on (registers/control.v1.json).
    expect(await rows('SELECT * FROM users WHERE id = $1', ama.id)).toEqual(before.map((u) => ({ ...u, active_on: expect.anything() })));
    expect((await rows('SELECT owner_id, status FROM usernames WHERE name = $1', 'ama_test'))[0]).toEqual({ owner_id: ama.id, status: 'current' });
    expect((await rows('SELECT visibility FROM video_posts WHERE id = $1', mine))[0]).toEqual({ visibility: 'everyone' });
    expect((await rows('SELECT status FROM video_comments WHERE id = $1', c1))[0]).toEqual({ status: 'shown' });
    expect(await count('keep_up', 'user_id = $1 OR creator_id = $1', ama.id)).toBe(2);
    later(5);
    expect((await sweepLeaving(ctx)).deleted).toBe(0);
  });
  it('never deletes someone who signed in again, even if their app never said so', async () => {
    const { ama } = await world();
    await leaveNow(ama);
    later(10);
    await signIn(ama.email);
    later(25);
    expect((await sweepLeaving(ctx)).deleted).toBe(0);
    expect((await rows<{ display_name: string }>('SELECT display_name FROM users WHERE id = $1', ama.id))[0]!.display_name).toBe('ama_test');
  });
});

describe('deleting for good', () => {
  it('removes the person and their files, and leaves other people their side', async () => {
    const w = await world();
    await leaveNow(w.ama);
    later(29);
    expect((await sweepLeaving(ctx)).deleted).toBe(0);
    later(1);
    expect((await sweepLeaving(ctx)).deleted).toBe(1);
    const u = (await rows('SELECT * FROM users WHERE id = $1', w.ama.id))[0]!;
    for (const c of ['email', 'real_name', 'display_name', 'country', 'pronunciation_key', 'phone_hash']) expect(u[c]).toBeNull();
    expect(u.frozen_at).not.toBeNull();
    for (const [t, p] of Object.entries(plans)) if (p.what === 'delete') expect([t, await count(t, p.who!.map((c) => `${c} = $1`).join(' OR '), w.ama.id)]).toEqual([t, 0]);
    // Kofi keeps the conversation, the photo in it, and his own YuhComment under hers.
    expect((await rows('SELECT words FROM chat_messages WHERE chat_id = $1', w.chat)).length).toBe(2);
    expect(await files.has(`${w.sent.key}640.webp`)).toBe(true);
    expect((await rows('SELECT parent_id FROM video_comments WHERE id = $1', w.c2))).toEqual([{ parent_id: null }]);
    expect(await count('video_posts', 'id = $1', w.his)).toBe(1);
    for (const k of [`videos/${w.mine}`, `videos/${w.mine}.still`, `${w.face.key}320.webp`, `${w.face.key}640.webp`, `pronunciation/${w.ama.id}/a`]) expect([k, await files.has(k)]).toEqual([k, false]);
    expect(await files.has(`videos/${w.his}`)).toBe(true);
    expect(await count('account_files', 'true')).toBe(0);
    expect(mail.last()!.subject).toBe('Your YuhShi account is deleted');
    expect(mail.last()!.to).toBe(w.ama.email);
    // The address is free: it makes a new account, with nothing in it.
    expect((await signIn(w.ama.email)).id).not.toBe(w.ama.id);
  });
  it('in a YuhKin, a post someone else answered stays as removed, with their answer; the rest goes', async () => {
    const { ama, kofi } = await world();
    const at = clock.toISOString();
    await db.query("INSERT INTO kin_groups (id, interest, core, created_at, approved_at) VALUES ('kin_music', 'music', true, $1, $1) ON CONFLICT DO NOTHING", [at]);
    for (const id of ['kpo_a', 'kpo_b']) await db.query("INSERT INTO kin_posts (id, group_id, author_id, body, created_at) VALUES ($1, 'kin_music', $2, 'Hello', $3)", [id, ama.id, at]);
    for (const [id, on, by, to] of [['krp_1', 'kpo_a', ama.id, null], ['krp_2', 'kpo_a', kofi.id, 'krp_1'], ['krp_3', 'kpo_b', ama.id, null]]) await db.query("INSERT INTO kin_replies (id, post_id, author_id, to_id, body, created_at) VALUES ($1, $2, $3, $4, 'Yes', $5)", [id, on, by, to, at]);
    await leaveNow(ama);
    later(30);
    expect((await sweepLeaving(ctx)).deleted).toBe(1);
    expect(await rows('SELECT id, body, deleted_at IS NOT NULL AS gone FROM kin_posts')).toEqual([{ id: 'kpo_a', body: '', gone: true }]);
    expect(await rows('SELECT id, to_id FROM kin_replies')).toEqual([{ id: 'krp_2', to_id: null }]);
  });
  it('keeps payment records with a sealed name for ten full years, then deletes them', async () => {
    const { ama, kofi } = await world();
    await db.query("INSERT INTO gifts_given (id, send_id, gift_id, giver_id, recipient_id, place, place_id, paid_with, from_spending, from_cashable, received, status, created_at) VALUES ($1, 's1', 'rose', $2, $3, 'pub', 'p1', 'points', 10, 0, 5, 'given', $4)", ['gift_1', ama.id, kofi.id, at()]);
    await leaveNow(ama);
    await leaveNow(kofi);
    later(30);
    expect((await sweepLeaving(ctx)).deleted).toBe(2);
    const kept = (await rows<{ sealed: string }>('SELECT sealed FROM account_kept WHERE user_id = $1', ama.id))[0]!;
    expect(kept.sealed).not.toContain('ama');
    expect(JSON.parse((await unseal(ctx.vault, kept.sealed))!)).toEqual({ name: 'ama_test', email: ama.email, country: 'CM' });
    clock = new Date('2036-12-31T23:00:00Z');
    await sweepLeaving(ctx);
    expect(await count('gifts_given', 'true')).toBe(1);
    clock = new Date('2037-12-31T23:00:00Z');
    await sweepLeaving(ctx);
    expect(await count('gifts_given', 'true')).toBe(0);
    expect(await count('account_kept', 'true')).toBe(0);
  });
  it('keeps a ban for two years, and evidence with it', async () => {
    const { ama, kofi } = await world();
    const bad = await photo(ama.id, 'gallery', 'escalated');
    await db.query("INSERT INTO decisions (id, reviewer_id, target_id, outcome, rule, decided_at) VALUES ($1, $2, $3, 'removal', 'harm', $4)", [newId('decision'), kofi.id, ama.id, at()]);
    await leaveNow(ama);
    later(30);
    await sweepLeaving(ctx);
    expect(await barred(db, { email: 'AMA_TEST@example.com' }, clock)).toBe(true);
    expect(await barred(db, { email: kofi.email }, clock)).toBe(false);
    // Signing up again with the same address is refused, by its link and by its code; a new person is not.
    const said = async (email: string) => {
      const { codeId } = (await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email } })).json() as { codeId: string };
      const text = mail.last()!.text;
      return { codeId, token: text.match(/#token=([A-Za-z0-9_-]+)/)![1]!, code: text.match(/\b\d{3} ?\d{3}\b/)![0].replace(' ', '') };
    };
    const a = await said(ama.email);
    const byLink = await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token: a.token } });
    expect([byLink.statusCode, byLink.json().message]).toEqual([403, BARRED_WORDS]);
    const b = await said(ama.email);
    expect((await app.inject({ method: 'POST', url: '/v1/auth/code/finish', payload: { codeId: b.codeId, code: b.code } })).statusCode).toBe(403);
    expect(await count('users', 'email = $1', ama.email)).toBe(0);
    const c = await said('new_person@example.com');
    expect((await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token: c.token } })).statusCode).toBe(200);
    expect((await rows<{ hash: string }>('SELECT hash FROM account_bars'))[0]!.hash).not.toContain('ama');
    expect(await files.has(bad.key)).toBe(true);
    later(2 * 366 + 1);
    await sweepLeaving(ctx);
    await sweepLeaving(ctx);
    expect(await barred(db, { email: ama.email }, clock)).toBe(false);
    expect(await count('decisions', 'target_id = $1', ama.id)).toBe(0);
    expect(await files.has(bad.key)).toBe(false);
    expect(await count('usernames', "name = 'ama_test'")).toBe(0);
  });
  it('deletes small finished reports, and keeps serious ones', async () => {
    const { ama, kofi } = await world();
    const report = async (queue: string, status: string) => {
      const id = newId('report');
      await db.query("INSERT INTO reports (id, reporter_id, target_id, subject_kind, reason, queue, status, created_at) VALUES ($1, $2, $3, 'person', 'spam', $4, $5, $6)", [id, kofi.id, ama.id, queue, status, at()]);
      return id;
    };
    await report('standard', 'decided');
    const keep = [await report('urgent', 'decided'), await report('standard', 'open')].sort();
    await leaveNow(ama);
    later(30);
    await sweepLeaving(ctx);
    expect((await rows<{ id: string }>('SELECT id FROM reports ORDER BY id')).map((r) => r.id)).toEqual(keep);
  });
  it('passes a YuhSpace to whoever helps run it, and closes one with nobody else', async () => {
    const { ama, kofi } = await world();
    const space = async (withKofi: boolean) => {
      const id = newId('space');
      await db.query("INSERT INTO yuh_spaces (id, founder_id, name, type, access, created_at, updated_at) VALUES ($1, $2, 'Weavers', 'interest', 'open', $3, $3)", [id, ama.id, at()]);
      await db.query("INSERT INTO yuh_space_members (space_id, user_id, role, joined_at) VALUES ($1, $2, 'founder', $3)", [id, ama.id, at()]);
      if (withKofi) await db.query("INSERT INTO yuh_space_members (space_id, user_id, role, joined_at) VALUES ($1, $2, 'moderator', $3)", [id, kofi.id, at()]);
      return id;
    };
    const [a, b] = [await space(true), await space(false)];
    await leaveNow(ama);
    later(30);
    await sweepLeaving(ctx);
    expect((await rows('SELECT founder_id, deleted_at FROM yuh_spaces WHERE id = $1', a))[0]).toEqual({ founder_id: kofi.id, deleted_at: null });
    expect((await rows('SELECT role FROM yuh_space_members WHERE space_id = $1', a))).toEqual([{ role: 'founder' }]);
    expect((await rows<{ deleted_at: unknown }>('SELECT deleted_at FROM yuh_spaces WHERE id = $1', b))[0]!.deleted_at).not.toBeNull();
  });
  it('says what is ready to be paid and which gifts are unsent, before anything is deleted', async () => {
    const ama = await person('ama');
    const lose = async () => ((await call('GET', '/v1/me/leaving', ama.token)).json() as { lose: unknown }).lose;
    expect(await lose()).toEqual({ usdMinor: 0, gifts: 0, refundable: 0 });
    const order = async (kind: string) => {
      const id = newId('order');
      await rows("INSERT INTO pay_orders (id, user_id, kind, item_id, title, amount_minor, currency, status, environment, client_key, created_at) VALUES ($1, $2, $3, 'x', 'x', 500, 'USD', 'paid', 'test', $1, $4)", id, ama.id, kind, at());
      return id;
    };
    await rows("INSERT INTO pay_seller_credits (order_id, user_id, amount_minor, currency, status, at) VALUES ($1, $2, 4250, 'USD', 'ready', $3)", await order('listing'), ama.id, at());
    for (const days of [5, -5]) await rows("INSERT INTO gift_lots (order_id, user_id, gift_id, qty, left_qty, each_minor, at, back_until) VALUES ($1, $2, 'thanks', 5, $3, 100, $4, $5)", await order('gift'), ama.id, days > 0 ? 2 : 3, at(), new Date(clock.getTime() + days * DAY).toISOString());
    expect(await lose()).toEqual({ usdMinor: 4250, gifts: 5, refundable: 2 });
  });

  it('waits for what must be finished first', async () => {
    const { ama } = await world();
    await db.query("INSERT INTO staff (user_id, roles, added_at) VALUES ($1, '{blog}', now())", [ama.id]);
    const r = await leaveNow(ama);
    expect(r.statusCode).toBe(409);
    expect(r.json().field).toBe('staff');
    expect((await call('GET', '/v1/me/leaving', ama.token)).json().first).toEqual(['staff']);
  });
});

describe('download my data', () => {
  it('holds what YuhShi keeps, never secrets or who reported', async () => {
    const { ama, kofi } = await world();
    await db.query("UPDATE users SET password_hash = 'argon-secret', totp_sealed = 'totp-secret' WHERE id = $1", [ama.id]);
    await db.query("INSERT INTO reports (id, reporter_id, target_id, subject_kind, reason, queue, status, created_at) VALUES ($1, $2, $3, 'person', 'spam', 'standard', 'open', $4)", [newId('report'), kofi.id, ama.id, at()]);
    await db.query("INSERT INTO support_cases (id, number, user_id, topic, lang, details, urgent, state, created_at, updated_at) VALUES ('sup_1', 'YS-ABCDEF', $1, 'videos', 'en', '{}', false, 'open', now(), now())", [ama.id]);
    await db.query("INSERT INTO support_messages (id, case_id, staff_id, words, at) VALUES ('spm_1', 'sup_1', NULL, 'It stays at Checking', now()), ('spm_2', 'sup_1', $1, 'It is checked now', now())", [kofi.id]);
    const all = await gather(db, ama.id);
    expect(all.support_messages!.map((m) => m.written_by).sort()).toEqual(['YuhShi', 'you']);
    const text = JSON.stringify(all);
    for (const no of ['argon-secret', 'totp-secret', hashToken(ama.token), kofi.id, kofi.email]) expect(text).not.toContain(no);
    expect(all.reports).toBeUndefined();
    expect(text).toContain('See you Saturday');
    expect(text).toContain('I will bring yams');
    expect(text).toContain('@kofi_test');
    expect(all.users![0]!.email).toBe(ama.email);
  });
  it('is made once a day, handed out by a short link, and goes after a week', async () => {
    const { ama, kofi, mine } = await world();
    expect((await call('POST', '/v1/me/data', ama.token, {})).json().code).toBe('confirmNeeded');
    await confirm(ama);
    expect((await call('POST', '/v1/me/data', ama.token, { lang: 'en' })).statusCode).toBe(202);
    expect((await call('POST', '/v1/me/data', ama.token, {})).statusCode).toBe(409);
    expect((await sweepDownloads(ctx)).made).toBe(1);
    expect(mail.last()!.subject).toBe('Your YuhShi data is ready');
    const d = (await call('GET', '/v1/me/leaving', ama.token)).json().download;
    expect(d.status).toBe('ready');
    expect(d.parts.map((p: { kind: string }) => p.kind)).toEqual(['data', 'video']);
    expect(JSON.stringify(d)).not.toContain('account-downloads/');
    await confirm(kofi);
    expect((await call('POST', `/v1/me/data/${d.id}/link`, kofi.token, { part: 0 })).statusCode).toBe(404);
    const link = (await call('POST', `/v1/me/data/${d.id}/link`, ama.token, { part: 0 })).json().path;
    const got = await call('GET', link);
    expect(got.statusCode).toBe(200);
    expect(got.headers['content-disposition']).toContain('YuhShi-1.zip');
    expect(got.rawPayload.subarray(0, 4).toString('latin1')).toBe('PK\x03\x04');
    expect(got.rawPayload.includes('your-data.html')).toBe(true);
    clock = new Date(clock.getTime() + 11 * 60_000);
    expect((await call('GET', link)).statusCode).toBe(404);
    later(8);
    expect((await sweepDownloads(ctx)).removed).toBe(1);
    expect(await files.has(`account-downloads/${d.id}/1.zip`)).toBe(false);
    expect(await files.has(`videos/${mine}`)).toBe(true);
  });
  it('writes a zip other programs open', async () => {
    const { execFileSync } = await import('node:child_process');
    const { mkdtempSync, writeFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const { tmpdir } = await import('node:os');
    const f = join(mkdtempSync(join(tmpdir(), 'zip-')), 'a.zip');
    writeFileSync(f, zip([{ name: 'صورة.txt', bytes: Buffer.from('مرحبا') }, { name: 'b/c.txt', bytes: Buffer.from('hello') }], clock));
    const out = execFileSync('python3', ['-I', '-c', "import sys,zipfile;z=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None;print('|'.join(z.namelist()));print(z.read('b/c.txt').decode())", f], { env: { ...process.env, PYTHONIOENCODING: 'utf-8' } }).toString();
    expect(out.trim().split('\n')).toEqual(['صورة.txt|b/c.txt', 'hello']);
  });
  it('takes the person’s apps and services with them, and leaves the other person their work', async () => {
    const { ama, kofi } = await world();
    const t = at();
    const app1 = 'app_leave1', app2 = 'app_leave2';
    await db.query("INSERT INTO store_developers (user_id, name, rules_at) VALUES ($1, 'Ama Apps', $2)", [ama.id, t]);
    for (const [n, id] of [app1, app2].entries()) await db.query("INSERT INTO store_apps (id, owner_id, code, kind, category, name, code_key, live, state, created_at, updated_at) VALUES ($1, $2, $3, 'mini-app', 'tools', 'Turns', $4, $5, 'listed', $6, $6)", [id, ama.id, `leave${n}`, `store/${id}/a`, JSON.stringify({ name: 'Turns', code_key: `store/${id}/a` }), t]);
    await db.query("INSERT INTO store_installs (user_id, app_id, added_at, opened_at) VALUES ($1, $2, $3, $3)", [kofi.id, app2, t]);
    await db.query("INSERT INTO work_services (id, owner_id, code, category, title, about, live, state, created_at, updated_at) VALUES ('wsv_l', $1, 'leavew', 'design', 'Logos', 'Three ideas', '{}', 'listed', $2, $2)", [ama.id, t]);
    await db.query("INSERT INTO work_jobs (id, service_id, buyer_id, seller_id, title, category, brief, state, moved_at, created_at) VALUES ('wjb_l', 'wsv_l', $1, $2, 'Logos', 'design', 'A loaf', 'quoted', $3, $3)", [kofi.id, ama.id, t]);
    for (const [id, brief] of [['fil_draft', false], ['fil_kept', true]] as const) {
      await files.put(`work/wjb_l/${id}`, new Uint8Array([1]), 'application/pdf');
      await db.query("INSERT INTO work_files (id, job_id, owner_id, with_brief, name, ext, bytes, storage_key, created_at) VALUES ($1, 'wjb_l', $2, $3, 'a.pdf', 'pdf', 1, $4, $5)", [id, ama.id, brief, `work/wjb_l/${id}`, t]);
    }
    await leaveNow(ama);
    expect((await rows('SELECT paused_reason FROM store_developers WHERE user_id = $1', ama.id))[0]).toEqual({ paused_reason: 'leaving' });
    later(31);
    await sweepLeaving(ctx);
    expect(await rows('SELECT id, off_reason, code_key FROM store_apps')).toEqual([{ id: app2, off_reason: 'Its developer has left YuhShi.', code_key: null }]);
    expect(await rows('SELECT title, about, state FROM work_services')).toEqual([{ title: '', about: '', state: 'removed' }]);
    expect(await rows('SELECT state, closed_why, brief FROM work_jobs')).toEqual([{ state: 'closed', closed_why: 'by-seller', brief: 'A loaf' }]);
    expect(await rows('SELECT id FROM work_files')).toEqual([{ id: 'fil_kept' }]);
    await sweepLeaving(ctx);
    expect([await files.has('work/wjb_l/fil_draft'), await files.has('work/wjb_l/fil_kept')]).toEqual([false, true]);
  });
});
