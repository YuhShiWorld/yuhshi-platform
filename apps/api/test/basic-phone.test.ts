/** YuhShi on basic phones (registers/basic-phone.v1.json; rule "basic-phone"; owner approved, 2026-12-25). */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { MemoryFileStore, MemoryVault, TestAgeCheckProvider, TestEmailProvider, TestPaymentsProvider, TestTextMessageProvider, vaultName } from '@yuhshi/providers';
import { crisis } from '@yuhshi/registers';
import { basicPhone as R, begin, fit, keyOf, phraseAt, plain, press, readText, roomFor, sayIn, show, weakCode, type Facts, type Talk } from '@yuhshi/registers/basic-phone';
import { basicKey, sayer } from '../src/basic/numbers';
import { sweepBasicPhones, textBasicPhones } from '../src/modules/basic-phone';
import { restrictedNow } from '../src/money-guards';
import { buildServer, type AppContext } from '../src/server';

describe('the menu itself', () => {
  const facts = (o: Partial<Facts> = {}): Facts => ({ linked: true, help: { call: '112', line: 'SURPIN Helpline 0800 078 7746' }, news: ['Messages from Ngozi Adaeze Okafor-Eze', 'A YuhTurn', 'YuhEvent: An evening of long stories from the coast, Sat, 26 Dec, 19:00'], who: ['@amara.ngozi.adaeze.okafor.eze', 'This phone was linked on 12 Dec 2026.'], languages: [{ code: 'en', name: 'English' }, { code: 'ar', name: 'العربية' }], texts: true, calls: true, triesLeft: 3, ...o });

  it.each(['en', 'ar'])('every page in every state fits the narrowest network, with a way back (%s)', (lang) => {
    const { t, nameOf } = sayer(lang);
    const seen = new Set<string>();
    for (const f of [facts(), facts({ linked: false, texts: false, calls: false }), facts({ voice: true, triesLeft: 0, help: { call: null, line: null }, news: [] })]) {
      const todo: Talk[] = [begin(new Date('2026-12-25T10:00:00Z')), { ...begin(new Date()), known: true }, begin(new Date(), { on: 'phrase', trail: ['main'], page: 0, at: 3 })];
      const done = new Set<string>();
      while (todo.length) {
        const s = todo.pop()!;
        const id = [s.on, s.page, s.on === 'phrase' ? s.at % 24 : 0, s.known, s.bad, s.odd, s.kind, s.want].join('|');
        if (done.has(id)) continue;
        done.add(id);
        seen.add(s.on);
        const pages = show(s, f, t, nameOf, lang);
        for (const p of pages) {
          expect(p.length, `${lang} ${s.on}: ${p}`).toBeLessThanOrEqual(roomFor(p));
          expect(p).not.toMatch(/undefined|basic\.|\{|[\u200b-\u200f\u2066-\u2069]/);
        }
        if (s.on !== 'main' && s.on !== 'resume') for (const p of pages) expect(p.split('\n').some((x) => x.startsWith('0 ')), p).toBe(true);
        for (const k of ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '0', '00', '123456', 'a story to tell']) todo.push(press(s, k, f, pages.length, lang).s);
      }
    }
    expect(seen.size).toBeGreaterThan(24);
  });

  it('numbers never move, 9 and 0 are never an item, and long lines are cut at a word', () => {
    expect(R.menu).toEqual(['phrase', 'say', 'news', 'account', 'help', 'report', 'language', 'read']);
    expect(Array.from({ length: 12 }, (_, i) => keyOf(i))).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13]);
    for (const p of fit([`${'word '.repeat(80)}end`], ['0 Back'], '9 More')) expect(p.length).toBeLessThanOrEqual(160);
    expect(plain('“It’s…” – \u2068Ama\u2069')).toBe('"It\'s..." - Ama');
    expect(roomFor('Ẹ káàárọ̀')).toBe(70);
  });

  it('says good morning in every language but the reader’s own, and the phrase moves on each day', () => {
    expect(sayIn('en')).not.toContain('en');
    for (const l of sayIn('en')) expect(Array.from({ length: 40 }, (_, i) => phraseAt(i, 'en').lang)).toContain(l);
    expect(phraseAt(3, 'en')).not.toEqual(phraseAt(4, 'en'));
  });

  it('refuses phone codes that are easy to guess, and reads the first word of a text', () => {
    for (const c of ['111111', '123456', '654321', '121212', '123123']) expect(weakCode(c), c).toBe(true);
    expect(weakCode('402917')).toBe(false);
    expect(readText(' Report: he sent threats')).toEqual({ word: 'report', rest: 'he sent threats' });
    expect(readText('hello there').word).toBeNull();
  });
});

let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let texts: TestTextMessageProvider;
let vault: MemoryVault;
let clock: Date;
let called: { url: string; body: string }[];
const ctx = () => ({ db, vault, now: () => clock, providers: { textMessages: texts }, environment: 'test', siteOrigin: 'https://yuhshi.com', fetch: undefined }) as unknown as AppContext;
beforeEach(async () => {
  clock = new Date('2026-12-25T10:00:00.000Z');
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  texts = new TestTextMessageProvider();
  vault = new MemoryVault();
  called = [];
  const fetch = async (url: string, init: { body?: string }) => { called.push({ url, body: String(init?.body) }); return { ok: true, status: 200, json: async () => ({ entries: [{ status: 'Queued', sessionId: 'ATV_1' }], errorMessage: 'None' }) }; };
  app = await buildServer({ db, vault, fetch: fetch as never, providers: { email: mail, ageCheck: new TestAgeCheckProvider(), payments: new TestPaymentsProvider(), textMessages: texts }, siteOrigin: 'https://yuhshi.com', now: () => clock, files: new MemoryFileStore() });
});
afterEach(async () => {
  await app.close();
  await db.close();
});
type T = { userId: string; sessionToken: string };
const auth = (t: string) => ({ authorization: `Bearer ${t}` });
const send = (w: T, url: string, payload: Record<string, unknown> = {}, method: 'POST' | 'PUT' | 'DELETE' = 'POST') => app.inject({ method, url, headers: auth(w.sessionToken), payload });
async function member(name: string): Promise<T> {
  await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email: `${name}@example.com` } });
  const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
  const who = (await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } })).json() as T;
  await send(who, '/v1/me/names', { realName: `${name} Real`, displayName: name });
  await send(who, '/v1/usernames', { username: name });
  await db.query("UPDATE users SET country = 'NG', age_checked_at = $2 WHERE id = $1", [who.userId, clock.toISOString()]);
  return who;
}
const confirm = (w: T) => db.query('UPDATE sessions SET confirmed_until = $2 WHERE user_id = $1', [w.userId, new Date(clock.getTime() + 600_000).toISOString()]);
const PHONE = '+2348031234546';
const CODE = '402917';
async function link(w: T, to = PHONE) {
  await confirm(w);
  const s = (await send(w, '/v1/me/basic-phone/start', { to })).json() as { codeId: string };
  const code = texts.sent.at(-1)!.text.match(/\d{6}/)![0];
  return send(w, '/v1/me/basic-phone/finish', { codeId: s.codeId, code, phoneCode: CODE });
}
const form = (o: Record<string, string>) => new URLSearchParams(o).toString();
const post = async (path: string, o: Record<string, string>, key?: string) => app.inject({ method: 'POST', url: `/webhooks/${path}?key=${key ?? (await basicKey(ctx()))}`, headers: { 'content-type': 'application/x-www-form-urlencoded' }, payload: form(o) });
/** Dials and presses, as Africa's Talking sends it: everything typed so far, joined by *. */
function phone(from = PHONE, session = `s${Math.random()}`) {
  const typed: string[] = [];
  const now = async () => (await post('africas-talking/basic/dial', { sessionId: session, serviceCode: '*384*98#', phoneNumber: from, networkCode: '1', text: typed.join('*') })).body;
  return { dial: now, press: async (...keys: string[]) => { let r = ''; for (const k of keys) { typed.push(k); r = await now(); } return r; }, again: now };
}
const text = (words: string, from = PHONE, id = `m${Math.random()}`) => post('africas-talking/basic/text', { id, from, to: '20880', text: words, date: '2026-12-25' });

describe('dialled', () => {
  it('works for anyone: the menu, phrases and checked help numbers, and nothing without the key', async () => {
    const p = phone();
    expect(await p.dial()).toMatch(/^CON YuhShi\n1 Phrase of the day\n2 .*\n3 New for you\n4 My account\n5 Get help now\n6 Report a problem\n7 Language\n8 Read me this menu$/);
    expect(await p.press('5')).toContain(`Call ${crisis.countries.NG.emergency[0]!.dial}`);
    expect(await p.press('0')).toContain('1 Phrase of the day');
    expect(await p.press('3')).toContain('no YuhShi account');
    expect((await post('africas-talking/basic/dial', { sessionId: 'x', phoneNumber: PHONE, text: '' }, 'wrong')).statusCode).toBe(404);
    // Opening help leaves nothing behind but the place in the menu, gone within the hour.
    clock = new Date(clock.getTime() + 11 * 60_000);
    await sweepBasicPhones(ctx());
    expect(await db.query('SELECT 1 FROM basic_talks')).toHaveLength(0);
  });

  it('shows what is waiting only after the phone code, in kinds, and never keeps the code', async () => {
    const [ama, kofi] = [await member('ama'), await member('kofi')];
    const done = await link(ama);
    expect(done.json()).toMatchObject({ phone: { last2: '46', wants: ['messages', 'events'], stopped: false } });
    await db.query("INSERT INTO notifications (id, user_id, kind, subject, actor_id, link, at) VALUES ($1, $2, 'chat', 'c1', $3, '{}', $4)", [newId('event'), ama.userId, kofi.userId, clock.toISOString()]);
    const p = phone();
    await p.dial();
    expect(await p.press('3')).toContain('Enter your 6-digit phone code');
    const open = await p.press(CODE);
    expect(open).toContain('Waiting for you in YuhShi:\nMessages');
    expect(open).not.toContain('kofi');
    expect(await p.press('00', '4', '1')).toContain('@ama');
    const kept = JSON.stringify(await db.query('SELECT * FROM basic_talks')) + JSON.stringify(await db.query('SELECT * FROM basic_phones'));
    expect(kept).not.toContain(CODE);
    expect(kept).not.toContain(PHONE.slice(1));
    // With names switched on, it says who.
    await send(ama, '/v1/me/basic-phone', { wants: ['messages', 'names'] }, 'PUT');
    const q = phone();
    expect(await q.press('3', CODE)).toContain('Messages from kofi');
  });

  it('locks after 3 wrong codes for a day, and the same step sent twice counts once', async () => {
    await link(await member('ama'));
    const p = phone();
    await p.dial();
    await p.press('4');
    expect(await p.press('111222')).toContain('Tries left: 2');
    expect(await p.again()).toContain('Tries left: 2');
    await p.press('111223');
    expect(await p.press('111224')).toContain('Too many wrong codes');
    expect(await phone().press('4')).toContain('Too many wrong codes');
    clock = new Date(clock.getTime() + 25 * 3_600_000);
    expect(await phone().press('4', CODE)).toContain('1 Who am I');
  });

  it('I lost my phone signs out every device and holds payouts for a day', async () => {
    const ama = await member('ama');
    await link(ama);
    const p = phone();
    await p.dial();
    await p.press('4', CODE);
    expect(await p.press('3')).toContain('Sign out every phone and computer');
    expect((await app.inject({ method: 'GET', url: '/v1/me/basic-phone', headers: auth(ama.sessionToken) })).statusCode).toBe(200);
    expect(await p.press('1')).toMatch(/^END Done\./);
    expect((await app.inject({ method: 'GET', url: '/v1/me/basic-phone', headers: auth(ama.sessionToken) })).statusCode).toBe(401);
    expect(await restrictedNow(db, clock, ama.userId)).toBe(true);
    expect(await restrictedNow(db, new Date(clock.getTime() + 25 * 3_600_000), ama.userId)).toBe(false);
  });

  it('a report is with the safety team before the next question, urgent ones first, and is texted about only after a yes', async () => {
    const bad = await member('badactor');
    const p = phone();
    await p.dial();
    expect(await p.press('6', '3')).toContain('Call 112 first');
    expect(await p.press('@badactor asks my son * for pictures')).toContain('May we text you');
    const c = (await db.query<{ id: string; queue: string; subject_user_id: string; body: { explanation: string; what: string } }>("SELECT id, queue, subject_user_id, body FROM cases WHERE kind = 'safety-mail'"))[0]!;
    expect(c).toMatchObject({ queue: 'urgent', subject_user_id: bad.userId, body: { explanation: '@badactor asks my son * for pictures' } });
    expect(c.body.what).toContain('A child in danger');
    expect((await db.query<{ phone_sealed: string | null }>('SELECT phone_sealed FROM basic_reports'))[0]!.phone_sealed).toBeNull();
    const thanks = await p.press('1');
    const number = thanks.match(/Your case: (\d{6})/)![1]!;
    await db.query('UPDATE cases SET decided_at = $2 WHERE id = $1', [c.id, clock.toISOString()]);
    expect(await textBasicPhones(ctx())).toMatchObject({ looked: 1 });
    expect(texts.sent.at(-1)).toMatchObject({ to: PHONE, purpose: 'basic-phone-alert' });
    expect(texts.sent.at(-1)!.text).toContain(number);
    expect(await textBasicPhones(ctx())).toMatchObject({ looked: 0 });
  });

  it('goes on after a dropped line, but never into an account, a report or help', async () => {
    const p = phone();
    await p.dial();
    await p.press('2');
    const q = phone();
    expect(await q.dial()).toContain('The line dropped.\n1 Go on');
    expect(await q.press('1')).toContain('Say good morning in');
    await q.press('00', '6', '1');
    expect(await phone().dial()).toContain('1 Phrase of the day');
  });

  it('answers Infobip the same way', async () => {
    const key = await basicKey(ctx());
    const ib = async (step: string, body: object) => (await app.inject({ method: 'POST', url: `/webhooks/infobip/basic/session/42/${step}?key=${key}`, payload: body })).json() as { ussdMenu: string; shouldClose: boolean };
    expect(await ib('start', { msisdn: '27821234567', shortCode: '*120*98#' })).toMatchObject({ shouldClose: false, ussdMenu: expect.stringContaining('1 Phrase') });
    expect((await ib('response', { msisdn: '27821234567', text: '5' })).ussdMenu).toContain('SADAG');
    expect(await ib('end', { msisdn: '27821234567' })).toMatchObject({ shouldClose: true });
  });
});

describe('by text and by call', () => {
  it('answers the words, once each, and STOP ends everything', async () => {
    await text('HELP');
    expect(texts.sent.at(-1)).toMatchObject({ to: PHONE, purpose: 'basic-phone-reply' });
    expect(texts.sent.at(-1)!.text).toContain('Call 112');
    await text('hello', PHONE, 'same');
    await text('hello', PHONE, 'same');
    expect(texts.sent.filter((x) => x.text.includes('PHRASE, NEW, HELP, REPORT, STOP'))).toHaveLength(1);
    await text('Report he sends me threats');
    expect(texts.sent.at(-1)!.text).toMatch(/Your case: \d{6}/);
    expect(await db.query("SELECT 1 FROM cases WHERE kind = 'safety-mail'")).toHaveLength(1);
    const p = phone();
    await p.dial();
    expect(await p.press('1', '4')).toContain('18 or older');
    expect(await p.press('1')).toContain('Your first phrase');
    await text('stop');
    expect(await db.query('SELECT 1 FROM basic_daily')).toHaveLength(0);
    clock = new Date('2026-12-26T07:10:00.000Z');
    expect(await textBasicPhones(ctx())).toMatchObject({ phrases: 0 });
  });

  it('sends the phrase at 08:00 where the phone is, once a day, and says nothing was kept to someone under 18', async () => {
    const p = phone();
    await p.dial();
    await p.press('1', '4');
    expect(await p.press('2')).toContain('Nothing was kept');
    expect(await db.query('SELECT 1 FROM basic_daily')).toHaveLength(0);
    await phone().press('00', '1', '4', '1');
    const before = texts.sent.length;
    clock = new Date('2026-12-26T06:59:00.000Z');
    await textBasicPhones(ctx());
    expect(texts.sent).toHaveLength(before);
    clock = new Date('2026-12-26T07:01:00.000Z'); // 08:01 in Lagos
    await textBasicPhones(ctx());
    await textBasicPhones(ctx());
    expect(texts.sent).toHaveLength(before + 1);
    expect(texts.sent.at(-1)!.text).toContain('STOP to end.');
  });

  it('one text for everything still unread, never in quiet hours, at most 3 a day, never words or names', async () => {
    const [ama, kofi] = [await member('ama'), await member('kofi')];
    await link(ama);
    const start = texts.sent.length;
    const ping = async (kind: string) => db.query("INSERT INTO notifications (id, user_id, kind, subject, actor_id, link, at) VALUES ($1, $2, $3, 'c1', $4, '{}', $5)", [newId('event', clock.getTime()), ama.userId, kind, kofi.userId, clock.toISOString()]);
    const later = (min: number) => (clock = new Date(clock.getTime() + min * 60_000));
    later(1);
    await ping('chat');
    await ping('turn');
    await textBasicPhones(ctx());
    expect(texts.sent).toHaveLength(start);
    later(16);
    await textBasicPhones(ctx());
    await textBasicPhones(ctx());
    expect(texts.sent).toHaveLength(start + 1);
    expect(texts.sent.at(-1)!.text).toMatch(/Messages/);
    expect(texts.sent.at(-1)!.text).toMatch(/A YuhTurn/);
    expect(texts.sent.at(-1)!.text).not.toMatch(/kofi/i);
    for (let i = 0; i < 4; i++) { await ping('chat'); later(16); await textBasicPhones(ctx()); }
    expect(texts.sent).toHaveLength(start + 3);
    clock = new Date('2026-12-26T21:30:00.000Z');
    await ping('chat');
    later(20);
    await textBasicPhones(ctx());
    expect(texts.sent).toHaveLength(start + 3);
    clock = new Date('2026-12-27T08:00:00.000Z');
    await textBasicPhones(ctx());
    expect(texts.sent).toHaveLength(start + 4);
  });

  it('calls back and reads the menu, with keys, and says so where it can’t call', async () => {
    expect(await phone().press('8')).toContain('can\'t call this number yet');
    await db.query("INSERT INTO basic_lines (country, way, number, partner, cost, by_id, at) VALUES ('NG', 'call', '+23417000000', 'africas-talking', 'free', $1, now())", [(await member('staff')).userId]);
    for (const [k, v] of [['username', 'sandbox'], ['apiKey', 'k']] as const) await vault.put(vaultName('africas-talking', 'test', k), v);
    expect(await phone().press('00', '8')).toMatch(/^END YuhShi calls you/);
    expect(called[0]).toMatchObject({ url: 'https://voice.sandbox.africastalking.com/call' });
    const on = (o: Record<string, string>) => post('africas-talking/basic/call', { sessionId: 'ATV_1', isActive: '1', callerNumber: PHONE, ...o });
    const first = await on({});
    expect(first.body).toContain('<GetDigits');
    expect(first.body).toContain('1 Phrase of the day. 2 ');
    expect((await on({ dtmfDigits: '5' })).body).toContain('Call 112');
    await on({ dtmfDigits: '00' });
    expect((await on({ dtmfDigits: '6' })).body).toContain('Threats or blackmail');
    await on({ dtmfDigits: '2' });
    expect((await db.query<{ queue: string }>('SELECT queue FROM cases'))[0]!.queue).toBe('urgent');
    expect((await on({ isActive: '0' })).body).not.toContain('GetDigits');
  });
});

describe('Settings and the Console', () => {
  it('links only a phone the person holds, after Confirm it’s you, and takes it away at once', async () => {
    const [ama, kofi] = [await member('ama'), await member('kofi')];
    expect((await send(ama, '/v1/me/basic-phone/start', { to: PHONE })).json().code).toBe('confirmNeeded');
    await confirm(ama);
    const s = (await send(ama, '/v1/me/basic-phone/start', { to: PHONE })).json();
    expect((await send(ama, '/v1/me/basic-phone/finish', { codeId: s.codeId, code: '000000', phoneCode: CODE })).statusCode).toBe(422);
    expect((await send(ama, '/v1/me/basic-phone/finish', { codeId: s.codeId, code: '000000', phoneCode: '123456' })).json().field).toBe('phoneCode');
    await link(ama);
    // The number goes to whoever holds it now.
    await link(kofi);
    expect((await app.inject({ method: 'GET', url: '/v1/me/basic-phone', headers: auth(ama.sessionToken) })).json().phone).toBeNull();
    expect((await send(kofi, '/v1/me/basic-phone', {}, 'DELETE')).json().phone).toBeNull();
    // Unused for 6 months: the link ends by itself.
    clock = new Date('2026-12-26T11:00:00.000Z'); // At most 3 codes a day to a number.
    await link(ama);
    clock = new Date('2027-07-01T10:00:00.000Z');
    expect(await sweepBasicPhones(ctx())).toEqual({ unlinked: 1 });
  });

  it('staff put in each country’s code; everyone reads it, nobody else the addresses', async () => {
    const s = await member('desk');
    expect((await app.inject({ method: 'GET', url: '/internal/v1/basic-phones', headers: auth(s.sessionToken) })).statusCode).toBe(404);
    await db.query("INSERT INTO staff (user_id, roles, added_at) VALUES ($1, '{connections}', now())", [s.userId]);
    await db.query("UPDATE sessions SET method = 'passkey' WHERE user_id = $1", [s.userId]);
    const put = (o: object) => send(s, '/internal/v1/basic-phones/lines', o as never, 'PUT');
    expect((await put({ country: 'NG', way: 'dial', number: '384', partner: 'africas-talking', cost: 'free' })).json().field).toBe('number');
    expect((await put({ country: 'NG', way: 'call', number: '+2341700', partner: 'infobip', cost: 'free' })).json().field).toBe('partner');
    const r = (await put({ country: 'NG', way: 'dial', number: '*384*98#', partner: 'africas-talking', cost: 'free' })).json();
    expect(r.addresses[0].url).toMatch(/^https:\/\/api\.yuhshi\.com\/webhooks\/africas-talking\/basic\/dial\?key=.{20,}/);
    expect(r.totals).toEqual({ linked: null, daily: null });
    const pub = await app.inject({ method: 'GET', url: '/v1/public/basic-phones' });
    expect(pub.json().places).toEqual([{ country: 'NG', ways: [{ way: 'dial', number: '*384*98#', cost: 'free' }] }]);
    expect(pub.body).not.toContain('key=');
    await text('MENU');
    expect(texts.sent.at(-1)!.text).toContain('Or dial *384*98#.');
  });
});
