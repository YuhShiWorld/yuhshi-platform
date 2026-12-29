/** Ready answers on a message alert, and when to be reminded (NOTICE 120 and 121; registers/push.v1.json actions). */
import { createDecipheriv, createECDH, createHmac } from 'node:crypto';
import { newKeepUp } from '@yuhshi/registers/keepup';
import { notify } from '../src/modules/notifications';
import { sendAlerts } from '../src/modules/push';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { MemoryFileStore, MemoryVault, TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { sendAnswers } from '../src/modules/chat';
import { sendReminders } from '../src/modules/notice-actions';
import { ANSWERS, pushPrefs, remindChoices } from '@yuhshi/registers/push';
import { buildServer, type AppContext } from '../src/server';

const START = '2026-12-01T10:00:00.000Z';
let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let files: MemoryFileStore;
let clock = new Date(START);
let ctx: AppContext;
let calls: { url: string; headers: Record<string, string>; body: Buffer }[] = [];
let answer = 201;

beforeEach(async () => {
  clock = new Date(START);
  calls = [];
  answer = 201;
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  files = new MemoryFileStore();
  const options = { db, providers: { email: mail, ageCheck: new TestAgeCheckProvider(), payments: new TestPaymentsProvider(), textMessages: new TestTextMessageProvider(), imageScan: new TestImageScanner() }, siteOrigin: 'https://yuhshi.com', now: () => clock, httpFetch: async (url: string, init?: RequestInit) => { calls.push({ url, headers: init?.headers as Record<string, string>, body: Buffer.from(init?.body as Uint8Array) }); return new Response(null, { status: answer }); }, files };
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

async function person(username: string, name: string): Promise<Who> {
  const w = await signIn(`${username}@example.com`);
  await db.query('UPDATE users SET display_name = $2, age_checked_at = $3 WHERE id = $1', [w.id, name, clock.toISOString()]);
  await db.query("INSERT INTO usernames (name, owner_id, status, claimed_at) VALUES ($1, $2, 'current', now())", [username, w.id]);
  return w;
}
/** A browser: its own keys, and what it reads when an alert arrives. */
function browser(name: string) {
  const e = createECDH('prime256v1');
  e.generateKeys();
  const auth = Buffer.alloc(16, name);
  const address = `https://updates.push.services.mozilla.com/wpush/v2/${name}`;
  const h = (k: Buffer, d: Buffer) => createHmac('sha256', k).update(d).digest();
  return {
    address,
    body: { kind: 'web', address, p256dh: e.getPublicKey('base64url'), auth: auth.toString('base64url'), lang: 'en' },
    read(b: Buffer) {
      const salt = b.subarray(0, 16);
      const from = b.subarray(21, 86);
      const prk = h(salt, h(h(auth, e.computeSecret(from)), Buffer.concat([Buffer.from('WebPush: info\0'), e.getPublicKey(), from, Buffer.from([1])])));
      const d = createDecipheriv('aes-128-gcm', h(prk, Buffer.from('Content-Encoding: aes128gcm\0\x01')).subarray(0, 16), h(prk, Buffer.from('Content-Encoding: nonce\0\x01')).subarray(0, 12));
      d.setAuthTag(b.subarray(-16));
      const words = Buffer.concat([d.update(b.subarray(86, -16)), d.final()]);
      expect(words.at(-1)).toBe(2);
      return JSON.parse(words.subarray(0, -1).toString()) as { id: string; title: string; tag: string; url: string; dir: string; silent?: boolean; group?: string; ring?: string; actions?: { id: string; title: string }[] };
    },
  };
}
const on = async (w: Who, b: ReturnType<typeof browser>, more = {}) => call('POST', '/v1/me/push/devices', w.token, { ...b.body, ...more });
const later = (minutes: number) => (clock = new Date(clock.getTime() + minutes * 60_000));
const tell = (to: Who, from: Who | null, kind = 'chat', link = {}) => notify(db, { userId: to.id, kind: kind as never, subject: `${kind}-1`, actorId: from?.id ?? null, link, now: clock });
const keepUp = async (a: Who, b: Who, setting?: object) => {
  await db.query('INSERT INTO keep_up (user_id, creator_id, at) VALUES ($1, $2, $3)', [a.id, b.id, clock.toISOString()]);
  if (setting) await db.query("INSERT INTO keep_up_settings (user_id, target_kind, target_id, setting, updated_at) VALUES ($1, 'person', $2, $3, $4)", [a.id, b.id, JSON.stringify({ ...newKeepUp('person'), ...setting }), clock.toISOString()]);
};


const both = async (a: Who, b: Who, setting?: object) => { await keepUp(a, b, setting); await keepUp(b, a); };
const reads = (b: ReturnType<typeof browser>) => calls.filter((c) => c.url === b.address).map((c) => ({ ...b.read(c.body), headers: c.headers }));

type Item = { id: string; kind: string; actions: string[]; unread: boolean; remindAt: string | null; remindWifi?: boolean };
type Message = { id: string; mine: boolean; words: string; lang?: string; edited?: boolean };
const items = async (w: Who) => ((await call('GET', '/v1/notifications', w.token)).json() as { items: Item[] }).items;
const chat = async (w: Who, other: Who, lang = 'en') => ((await call('GET', `/v1/chat/with/${other.id}?lang=${lang}`, w.token)).json() as { messages: Message[] }).messages;
const write = async (w: Who, to: Who, words: string) => call('POST', `/v1/chat/with/${to.id}/messages`, w.token, { id: newId('message'), words });
const act = (w: Who, id: string, action: string, more = {}) => call('POST', `/v1/notifications/${id}/act`, w.token, { action, lang: 'en', ...more });
const seconds = (n: number) => (clock = new Date(clock.getTime() + n * 1000));
/** Ama has written to Kofi before, and he has just answered. */
async function talking() {
  const [ama, kofi] = [await person('ama', 'Ama'), await person('kofi', 'Kofi')];
  for (const w of [ama, kofi]) await db.query("UPDATE users SET real_name = 'Real' WHERE id = $1", [w.id]);
  await both(ama, kofi);
  await write(ama, kofi, 'Are you there?');
  seconds(60);
  await write(kofi, ama, 'Yes. Are you coming?');
  return { ama, kofi };
}

describe('ready answers', () => {
  it('go out as an ordinary message after the time to undo, each read in its reader’s own language', async () => {
    const { ama, kofi } = await talking();
    const b = browser('one');
    await on(ama, b);
    seconds(1);
    await write(kofi, ama, 'We are waiting');
    await sendAlerts(ctx);
    const a = reads(b).at(-1)!;
    expect(a.actions).toEqual([{ id: 'say-on-way', title: 'On my way' }, { id: 'say-later', title: 'I’ll write later' }, { id: 'say-yes', title: 'Yes' }, { id: 'say-no', title: 'No' }]);
    // The alert never says what was written.
    expect(JSON.stringify(a)).not.toContain('waiting');
    const r = await act(ama, a.id, 'say-on-way');
    expect(r.json()).toMatchObject({ undo: 10, said: '“On my way” goes in a few seconds' });
    expect(await sendAnswers(ctx)).toEqual({ sent: 0 });
    expect((await chat(kofi, ama)).filter((m) => !m.mine)).toHaveLength(1);
    // Only one at a time, and none is offered while it waits.
    expect((await act(ama, a.id, 'say-yes')).statusCode).toBe(409);
    expect((await items(ama))[0]).toMatchObject({ unread: false, actions: [] });
    seconds(13);
    expect(await sendAnswers(ctx)).toEqual({ sent: 1 });
    expect(await sendAnswers(ctx)).toEqual({ sent: 0 });
    expect((await chat(kofi, ama, 'ar')).at(-1)).toMatchObject({ mine: false, words: 'أنا في الطريق' });
    expect((await chat(kofi, ama, 'ar')).at(-1)!.lang).toBeUndefined();
    expect((await chat(ama, kofi)).at(-1)).toMatchObject({ mine: true, words: 'On my way' });
    const list = (await call('GET', '/v1/chat/list?lang=ar', kofi.token)).json() as { chats: { last: { words: string } }[] };
    expect(list.chats[0]!.last.words).toBe('أنا في الطريق');
    expect((await items(kofi)).some((n) => n.kind === 'chat' && n.unread)).toBe(true);
    // Too late to undo: the message stands.
    expect((await call('POST', `/v1/notifications/${a.id}/undo`, ama.token, { lang: 'en' })).statusCode).toBe(409);
  });
  it('Undo takes it back whole: nothing goes, and the notice is new again', async () => {
    const { ama, kofi } = await talking();
    const n = (await items(ama))[0]!;
    await act(ama, n.id, 'say-no');
    seconds(9);
    expect((await call('POST', `/v1/notifications/${n.id}/undo`, ama.token, { lang: 'en' })).statusCode).toBe(200);
    seconds(60);
    expect(await sendAnswers(ctx)).toEqual({ sent: 0 });
    expect(await chat(kofi, ama)).toHaveLength(2);
    expect((await items(ama))[0]).toMatchObject({ unread: true, actions: ANSWERS });
  });
  it('are never offered for someone’s first message, once answered, or where they were switched off', async () => {
    const { ama, kofi } = await talking();
    const lina = await person('lina', 'Lina');
    await db.query("UPDATE users SET real_name = 'Real' WHERE id = $1", [lina.id]);
    await both(ama, lina);
    await write(lina, ama, 'Hello, we haven’t talked before');
    const of = async (who: Who) => (await db.query<{ id: string }>("SELECT id FROM notifications WHERE user_id = $1 AND actor_id = $2 AND kind = 'chat'", [ama.id, who.id]))[0]!.id;
    const actions = async (id: string) => (await items(ama)).find((i) => i.id === id)!.actions;
    expect(await actions(await of(lina))).toEqual([]);
    expect((await act(ama, await of(lina), 'say-yes')).statusCode).toBe(409);
    const n = await of(kofi);
    await call('POST', '/v1/me/push/prefs', ama.token, { answers: ['say-no', 'say-yes', 'join'] });
    expect(await actions(n)).toEqual(['say-yes', 'say-no']);
    expect((await act(ama, n, 'say-later')).statusCode).toBe(409);
    await call('POST', '/v1/me/push/prefs', ama.token, { answers: [] });
    expect(await actions(n)).toEqual([]);
    await call('POST', '/v1/me/push/prefs', ama.token, { answers: ANSWERS });
    await write(ama, kofi, 'I am here');
    expect(await actions(n)).toEqual([]);
    // Somebody else's notice can't be answered.
    expect((await act(kofi, n, 'say-yes')).statusCode).toBe(404);
  });
  it('don’t go when the two can’t write to each other any more, and the notice is new again', async () => {
    const { ama, kofi } = await talking();
    const n = (await items(ama))[0]!;
    await act(ama, n.id, 'say-yes');
    await db.query('DELETE FROM keep_up WHERE user_id = $1', [kofi.id]);
    seconds(20);
    expect(await sendAnswers(ctx)).toEqual({ sent: 0 });
    expect(await chat(kofi, ama)).toHaveLength(2);
    expect((await items(ama))[0]!.unread).toBe(true);
  });
  it('is an ordinary message afterwards: edited, it is only its writer’s words', async () => {
    const { ama, kofi } = await talking();
    await act(ama, (await items(ama))[0]!.id, 'say-yes');
    seconds(20);
    await sendAnswers(ctx);
    const m = (await chat(ama, kofi)).at(-1)!;
    await call('POST', `/v1/chat/messages/${m.id}/edit`, ama.token, { words: 'Yes, at eight' });
    expect((await chat(kofi, ama, 'ar')).at(-1)!.words).toBe('Yes, at eight');
  });
});

describe('Remind me', () => {
  it('knows the device’s own evening and morning, and Wi-Fi only where the device isn’t on it', () => {
    const at = (h: number) => new Date(2026, 11, 1, h, 30);
    const of = (h: number, wifi: boolean | null, kind = 'keep-up-new') => remindChoices(kind, at(h), wifi).map((c) => c.when);
    expect([of(10, null), of(10, true), of(10, false), of(20, null), of(10, false, 'pub-live')]).toEqual([['hour', 'tonight', 'morning'], ['hour', 'tonight', 'morning'], ['hour', 'tonight', 'morning', 'wifi'], ['hour', 'morning'], ['hour']]);
    // After midnight, the morning is today's.
    const morning = (h: number) => remindChoices('keep-up-new', at(h), null).find((c) => c.when === 'morning')!.at;
    expect([morning(1).getDate(), morning(10).getDate(), morning(10).getHours()]).toEqual([1, 2, 8]);
  });
  it('comes back in the morning once quiet hours are over, on Wi-Fi when the device says so, or not at all', async () => {
    const [ama, kofi] = [await person('ama', 'Ama'), await person('kofi', 'Kofi')];
    await tell(ama, kofi, 'keep-up-round-up');
    await db.query('UPDATE users SET push_prefs = $2 WHERE id = $1', [ama.id, JSON.stringify(pushPrefs({ quiet: { from: 22, to: 9 } }))]);
    const n = (await items(ama))[0]!;
    // Douala is an hour ahead: 8 there is 7 in UTC, and her quiet hours end at 9.
    const r = (await act(ama, n.id, 'remind', { when: 'morning', at: '2026-12-02T07:00:00.000Z', zone: 'Africa/Douala' })).json() as { said: string; remindAt: string };
    expect(r.remindAt).toBe('2026-12-02T08:00:00.000Z');
    expect(r.said).toMatch(/again on Wednesday/);
    expect((await act(ama, n.id, 'remind-off')).statusCode).toBe(200);
    expect((await items(ama))[0]!.remindAt).toBeNull();
    for (const bad of [{ when: 'tonight' }, { when: 'tonight', at: '2026-11-30T10:00:00.000Z' }, { when: 'morning', at: '2027-12-02T07:00:00.000Z' }, { when: 'never', at: '2026-12-02T07:00:00.000Z' }]) expect((await act(ama, n.id, 'remind', bad)).statusCode).toBe(422);
    await act(ama, n.id, 'remind', { when: 'wifi' });
    expect((await items(ama))[0]).toMatchObject({ remindWifi: true, unread: false, remindAt: '2026-12-08T10:00:00.000Z' });
    expect(await sendReminders(ctx)).toEqual({ back: 0 });
    await call('POST', '/v1/notifications/wifi', kofi.token);
    expect(await sendReminders(ctx)).toEqual({ back: 0 });
    await call('POST', '/v1/notifications/wifi', ama.token);
    expect(await sendReminders(ctx)).toEqual({ back: 1 });
    const back = (await items(ama))[0]!;
    expect(back).toMatchObject({ unread: true, remindAt: null });
    expect(back.remindWifi).toBeUndefined();
  });
  it('is only in 1 hour for something live', async () => {
    const [ama, kofi] = [await person('ama', 'Ama'), await person('kofi', 'Kofi')];
    await tell(ama, kofi, 'event-live');
    const n = (await items(ama))[0]!;
    expect((await act(ama, n.id, 'remind', { when: 'tonight', at: '2026-12-01T19:00:00.000Z' })).statusCode).toBe(409);
    expect((await act(ama, n.id, 'remind', { when: 'hour' })).statusCode).toBe(200);
  });
});
