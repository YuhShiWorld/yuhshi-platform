/** Don't let me miss this, and the dot on the icon (NOTICE 122 and 123; registers/notice.v1.json alarm, iconDot). */
import { createDecipheriv, createECDH, createHmac } from 'node:crypto';
import { notify } from '../src/modules/notifications';
import { sendAlerts } from '../src/modules/push';
import { followAlarms, ringAlarms } from '../src/modules/alarms';
import { notice, type Alarm } from '@yuhshi/registers/notice';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { MemoryFileStore, MemoryVault, TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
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
const call = (method: 'GET' | 'POST' | 'PUT', url: string, token?: string, payload?: object) => app.inject({ method, url, headers: token ? auth(token) : {}, ...(payload ? { payload } : {}) });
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
const reads = (b: ReturnType<typeof browser>) => calls.filter((c) => c.url === b.address).map((c) => ({ ...b.read(c.body), headers: c.headers }));

const at = (minutes: number) => new Date(clock.getTime() + minutes * 60_000).toISOString();
const seconds = (n: number) => (clock = new Date(clock.getTime() + n * 1000));
async function event(host: Who, going: Who | null, minutes: number, id = 'yev_1') {
  await db.query("INSERT INTO yuh_events (id, host_id, title, topic, starts_at, minutes, audience, created_at, updated_at) VALUES ($1, $2, 'Highlife night', 'music', $3, 60, 'public', $4, $4)", [id, host.id, at(minutes), clock.toISOString()]);
  if (going) await db.query('INSERT INTO yuh_event_people (event_id, user_id, going_at) VALUES ($1, $2, $3)', [id, going.id, clock.toISOString()]);
}
const set = (w: Who, minutes: number | null, subject = 'yev_1', kind = 'event') => call('PUT', '/v1/me/alarms', w.token, { kind, subject, minutes, lang: 'en' });
const alarms = async (w: Who) => ((await call('GET', '/v1/me/coming?lang=en', w.token)).json() as { alarms: Alarm[] }).alarms;
const stop = (w: Who, more = {}) => call('POST', '/v1/me/alarms/stop', w.token, { id: 'alarm:event:yev_1', lang: 'en', ...more });

describe('Don’t let me miss this', () => {
  it('rings on every device once a minute, for five minutes at most, also in quiet hours and when only calls come through', async () => {
    const [ama, kofi] = [await person('ama', 'Ama'), await person('kofi', 'Kofi')];
    await event(kofi, ama, 60);
    const b = browser('one');
    await on(ama, b);
    await call('POST', '/v1/me/push/prefs', ama.token, { quiet: { from: 9, to: 20 }, mode: 'calls', sounds: false });
    const r = await set(ama, 10);
    expect(r.statusCode).toBe(200);
    expect((r.json() as { alarms: Alarm[] }).alarms).toEqual([{ kind: 'event', subject: 'yev_1', minutes: 10, at: at(50), starts: at(60), title: "Kofi's event is coming up", open: { event: 'yev_1' } }]);
    expect(await ringAlarms(ctx)).toEqual({ rang: 0 });
    later(50);
    expect(await ringAlarms(ctx)).toEqual({ rang: 1 });
    // The same minute rings once, whichever server looks.
    expect(await ringAlarms(ctx)).toEqual({ rang: 0 });
    expect(reads(b)).toMatchObject([{ id: 'alarm:event:yev_1', title: "Kofi's event is coming up", ring: 'on', again: true, noDot: true, url: '/world/events/event?id=yev_1', actions: [{ id: 'stop', title: 'Stop' }, { id: 'later', title: 'Again in 5 minutes' }] }]);
    expect(reads(b)[0]).not.toHaveProperty('silent');
    let rang = 1;
    for (let n = 0; n < 9; n++) {
      seconds(60);
      rang += (await ringAlarms(ctx)).rang;
    }
    expect(rang).toBe(notice.alarm.ringMinutes);
  });

  it('stopped on one device, it stops on all; a start that moves rings again', async () => {
    const [ama, kofi] = [await person('ama', 'Ama'), await person('kofi', 'Kofi')];
    await event(kofi, ama, 60);
    const [one, two] = [browser('one'), browser('two')];
    await on(ama, one);
    const again = await signIn('ama@example.com');
    await on(again, two);
    await set(ama, 0);
    later(60);
    await ringAlarms(ctx);
    calls = [];
    expect((await stop(ama)).json()).toMatchObject({ said: 'Alarm stopped', alarms: [] });
    expect(reads(one)).toEqual([]);
    expect(reads(two)).toMatchObject([{ id: 'alarm:event:yev_1', title: 'Alarm stopped', ring: 'off', silent: true }]);
    // Stopped twice says the same and tells nobody again.
    await stop(again);
    expect(calls).toHaveLength(1);
    seconds(60);
    expect(await ringAlarms(ctx)).toEqual({ rang: 0 });
    await db.query('UPDATE yuh_events SET starts_at = $1', [at(30)]);
    expect(await followAlarms(ctx)).toEqual({ moved: 1, removed: 0 });
    expect((await alarms(ama)).map((a) => a.at)).toEqual([at(30)]);
    later(30);
    expect(await ringAlarms(ctx)).toEqual({ rang: 1 });
  });

  it('put off, it rings again five minutes later', async () => {
    const [ama, kofi] = [await person('ama', 'Ama'), await person('kofi', 'Kofi')];
    await event(kofi, ama, 60);
    await on(ama, browser('one'));
    await set(ama, 10);
    later(50);
    await ringAlarms(ctx);
    expect((await stop(ama, { later: true })).json()).toMatchObject({ said: 'It rings again in 5 minutes', alarms: [{ at: at(5) }] });
    later(4);
    expect(await ringAlarms(ctx)).toEqual({ rang: 0 });
    later(1);
    expect(await ringAlarms(ctx)).toEqual({ rang: 1 });
  });

  it('is only for what is really in someone’s plans, and never rings for something cancelled, left or blocked', async () => {
    const [ama, kofi, efe] = [await person('ama', 'Ama'), await person('kofi', 'Kofi'), await person('efe', 'Efe')];
    await event(kofi, ama, 60);
    expect((await set(efe, 10)).statusCode).toBe(404);
    expect((await set(ama, 7)).statusCode).toBe(422);
    expect((await set(ama, 10, 'yev_1', 'nothing')).statusCode).toBe(422);
    expect((await set(ama, 60)).statusCode).toBe(409);
    await set(ama, 10);
    const off = async (sql: string, back: string) => {
      await db.query(sql);
      expect(await alarms(ama), sql).toEqual([]);
      await db.query(back);
      expect(await alarms(ama), back).toHaveLength(1);
    };
    await off('UPDATE yuh_events SET cancelled_at = now()', 'UPDATE yuh_events SET cancelled_at = NULL');
    await off('UPDATE yuh_event_people SET going_at = NULL', 'UPDATE yuh_event_people SET going_at = now()');
    await off('UPDATE sessions SET shared = true', 'UPDATE sessions SET shared = false');
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [kofi.id, ama.id, clock.toISOString()]);
    later(50);
    expect(await ringAlarms(ctx)).toEqual({ rang: 0 });
    expect(await alarms(ama)).toEqual([]);
    // Whoever hosts can have one too, in words about their own.
    await db.query('DELETE FROM blocks');
    expect(((await set(kofi, 0)).json() as { alarms: Alarm[] }).alarms[0]!.title).toBe('What you are hosting starts soon');
    expect(((await set(kofi, null)).json() as { alarms: Alarm[] }).alarms).toEqual([]);
  });

  it('knows experiences, live classes and lessons with a tutor too, and holds ten at most', async () => {
    const [ama, kofi] = [await person('ama', 'Ama'), await person('kofi', 'Kofi')];
    await db.query("INSERT INTO explore_experiences (id, host_id, title, kind, minutes, group_size, audience, created_at, updated_at) VALUES ('exp_1', $1, 'Market walk', 'walk', 45, 6, 'everyone', $2, $2)", [kofi.id, at(0)]);
    await db.query("INSERT INTO explore_sessions (id, experience_id, starts_at, created_at) VALUES ('ses_1', 'exp_1', $1, $2)", [at(60), at(0)]);
    await db.query("INSERT INTO explore_people (session_id, user_id, booked_at) VALUES ('ses_1', $1, $2)", [ama.id, at(0)]);
    await db.query("INSERT INTO learn_courses (id, code, teacher_id, title, subject, created_at, updated_at) VALUES ('crs_1', 'abc', $1, 'Twi', 'languages', $2, $2)", [kofi.id, at(0)]);
    await db.query("INSERT INTO learn_enrolments (course_id, user_id, at) VALUES ('crs_1', $1, $2)", [ama.id, at(0)]);
    await db.query("INSERT INTO learn_classes (id, course_id, title, minutes, starts_at, created_at) VALUES ('cls_1', 'crs_1', 'Greetings', 30, $1, $2)", [at(90), at(0)]);
    await db.query("INSERT INTO tutor_offers (id, tutor_id, title, subject, created_at, updated_at) VALUES ('tof_1', $1, 'Twi', 'languages', $2, $2)", [kofi.id, at(0)]).catch(() => db.query('ALTER TABLE tutor_lessons DROP CONSTRAINT tutor_lessons_offer_id_fkey'));
    await db.query("INSERT INTO tutor_lessons (id, offer_id, tutor_id, learner_id, minutes, starts_at, booked_at, created_at) VALUES ('tul_1', 'tof_1', $1, $2, 30, $3, $4, $4)", [kofi.id, ama.id, at(120), at(0)]);
    await set(ama, 5, 'ses_1', 'experience');
    await set(ama, 5, 'cls_1', 'class');
    await set(ama, 5, 'tul_1', 'lesson');
    expect((await alarms(ama)).map((a) => [a.kind, a.at, a.open])).toEqual([['experience', at(55), { experience: 'exp_1' }], ['class', at(85), { course: 'crs_1' }], ['lesson', at(115), { lesson: 'tul_1' }]]);
    for (let n = 0; n < 8; n++) await event(kofi, ama, 200, `yev_${n}`);
    const said = [];
    for (let n = 0; n < 8; n++) said.push((await set(ama, 10, `yev_${n}`)).statusCode);
    expect(said).toEqual([200, 200, 200, 200, 200, 200, 200, 409]);
    later(3 * 1440);
    expect((await followAlarms(ctx)).removed).toBe(notice.alarm.most);
  });

  it('isn’t sent to a phone that rings it itself, and says nothing in discreet mode', async () => {
    const [ama, kofi] = [await person('ama', 'Ama'), await person('kofi', 'Kofi')];
    await event(kofi, ama, 60);
    const b = browser('one');
    await on(ama, b);
    await set(ama, 10);
    const minute = Math.round((clock.getTime() + 50 * 60_000) / 60_000);
    await db.query("UPDATE push_devices SET kind = 'android'");
    expect((await call('POST', '/v1/me/coming/kept', ama.token, { keeps: [`alarm-event|yev_1|${minute}`] })).statusCode).toBe(200);
    await db.query("UPDATE push_devices SET kind = 'web', discreet = true");
    later(50);
    expect(await ringAlarms(ctx)).toEqual({ rang: 0 });
    await db.query("UPDATE push_devices SET keeps = '[]'");
    seconds(60);
    expect(await ringAlarms(ctx)).toEqual({ rang: 1 });
    expect(reads(b)[0]).toMatchObject({ title: 'Something new', again: true, plain: true, noDot: true });
    expect(reads(b)[0]).not.toHaveProperty('ring');
  });
});

describe('the dot on the icon', () => {
  it('goes with an alert unless the person switched it off', async () => {
    const [ama, kofi] = [await person('ama', 'Ama'), await person('kofi', 'Kofi')];
    const b = browser('one');
    await on(ama, b);
    await tell(ama, kofi);
    await sendAlerts(ctx);
    expect(reads(b)[0]).not.toHaveProperty('noDot');
    calls = [];
    await call('POST', '/v1/me/push/prefs', ama.token, { dot: false });
    later(20);
    await notify(db, { userId: ama.id, kind: 'chat', subject: 'chat-2', actorId: kofi.id, link: {}, now: clock });
    await sendAlerts(ctx);
    expect(reads(b)).toMatchObject([{ noDot: true }]);
  });
});
