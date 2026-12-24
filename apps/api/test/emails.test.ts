/** Every email YuhShi sends (registers/emails.v1.json; Master Blueprint L39; build session M1). */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { LANGUAGES, words } from '@yuhshi/i18n';
import { MemoryVault, TestAgeCheckProvider, TestEmailProvider, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { emailKind, emails as E } from '@yuhshi/registers/emails';
import { randomToken } from '../src/auth';
import { layOut } from '../src/post/layout';
import { findPost, sendDated, sendMonthly, sendSummaries } from '../src/post/finders';
import { contentOf, post, sendWaiting, stopAddress, sweepPost } from '../src/post/send';
import { buildServer, type AppContext } from '../src/server';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let clock: Date;
let ctx: AppContext;
let staffId = '';
beforeEach(async () => {
  clock = new Date('2026-12-08T12:00:00.000Z');
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  const options = { db, providers: { email: mail, ageCheck: new TestAgeCheckProvider(), payments: new TestPaymentsProvider(), textMessages: new TestTextMessageProvider() }, siteOrigin: 'https://yuhshi.com', now: () => clock, vault: new MemoryVault(), ownerUserIds: [] };
  app = await buildServer(options);
  ctx = options as unknown as AppContext;
});
afterEach(async () => {
  await app.close();
  await db.close();
});
const later = (ms: number) => void (clock = new Date(clock.getTime() + ms));
const call = (method: 'GET' | 'POST', url: string, token?: string, payload?: object) => app.inject({ method, url, headers: token ? { authorization: `Bearer ${token}` } : {}, ...(payload ? { payload } : {}) });
interface Who { id: string; token: string; email: string }
async function person(name: string, zone = 'Africa/Douala'): Promise<Who> {
  const email = `${name}@example.com`;
  await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email } });
  const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
  const r = (await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } })).json() as { userId: string; sessionToken: string };
  await db.query("UPDATE users SET display_name = $2, country = 'CM', push_zone = $3, signup_completed_at = $4, email_confirmed_at = COALESCE(email_confirmed_at, $4) WHERE id = $1", [r.userId, name, zone, clock.toISOString()]);
  mail.outbox.length = 0;
  return { id: r.userId, token: r.sessionToken, email };
}
const at = () => clock.toISOString();
const course = async (teacher: string, title: string) => {
  const id = newId('event');
  await db.query("INSERT INTO learn_courses (id, code, teacher_id, title, subject, status, created_at, updated_at) VALUES ($1, $1, $2, $3, 'language', 'open', $4, $4)", [id, teacher, title, at()]);
  return id;
};
const notice = (user: string, actor: string | null, kind = 'mention') => db.query("INSERT INTO notifications (id, user_id, kind, subject, actor_id, link, at) VALUES ($1, $2, $3, $1, $4, '{}', $5)", [newId('event', clock.getTime()), user, kind, actor, at()]);

describe('the register', () => {
  it('lists each email once, with a sender, an area and, where a person chooses, a choice', () => {
    expect(new Set(E.emails.map((e) => e.id)).size).toBe(E.emails.length);
    for (const e of E.emails) {
      expect(E.areas).toContain(e.area);
      if (e.send === 'choose' && e.id !== 'letter') expect(E.choices.map((c) => c.id)).toContain(e.choice);
    }
  });
  it('has the words of every email it writes itself, in every language, with a button', () => {
    for (const e of E.emails.filter((x) => ['finder', 'leave', 'support'].includes(x.by) || x.id === 'email-changed'))
      for (const { code } of LANGUAGES) {
        for (const part of ['subject', 'body', 'button']) expect(words(code).t(`post.${e.id}.${part}` as never), `${e.id} ${part} ${code}`).not.toBe(`post.${e.id}.${part}`);
        const why = e.send === 'must' ? `post.why.${e.area}` : `post.why.choice.${e.choice}`;
        expect(words(code).t(why as never)).not.toBe(why);
      }
  });
  it('refuses an email that is not listed', async () => {
    await expect(post(ctx, { kind: 'surprise' as never, to: 'ama@example.com', said: {} })).rejects.toThrow('not in registers');
    expect(mail.outbox).toHaveLength(0);
  });
});

describe('the template', () => {
  const frame = { lang: 'en', siteOrigin: 'https://yuhshi.com', appOrigin: 'https://app.yuhshi.com', from: 'no-reply@mail.yuhshi.com', why: 'x', word: 'mango river', now: new Date('2027-01-01T00:00:00Z') };
  it('says everything in plain text too, shows the safety word and the year it is sent', () => {
    const m = layOut(contentOf(ctx, emailKind('case-answered')!, { vars: { number: 'YS-1' }, facts: [['post.fact.case', 'YS-1']] }, 'en'), frame);
    for (const s of ['mango river', 'YuhSupport answered you (YS-1)', 'YS-1', 'https://app.yuhshi.com/support', 'never asks for your password', '© 2027 CruxOmni Group']) {
      expect(m.html).toContain(s);
      if (s !== 'YuhSupport answered you (YS-1)') expect(m.text).toContain(s);
    }
  });
  it('holds no tracking: the only pictures are the logo, the same for everyone, and links go only to YuhShi', () => {
    const m = layOut({ subject: 'A', body: ['B'], button: { label: 'C', url: 'https://app.yuhshi.com/x' } }, frame);
    expect([...m.html.matchAll(/<img[^>]*src="([^"]+)"/g)].map((x) => x[1])).toEqual(['https://yuhshi.com/mail/yuhshi-light.png', 'https://yuhshi.com/mail/yuhshi-dark.png']);
    for (const bad of ['https://yuhshi.com.evil.example/x', 'https://evil.example', 'http://yuhshi.com/x', 'javascript:alert(1)']) expect(() => layOut({ subject: 'A', body: ['B'], button: { label: 'C', url: bad } }, frame), bad).toThrow('only to YuhShi');
  });
  it('writes what a person typed as words, never as code, and reads right to left in Arabic', () => {
    const m = layOut(contentOf(ctx, emailKind('order')!, { vars: { title: '<img src=x onerror=alert(1)>' } }, 'ar'), { ...frame, lang: 'ar' });
    expect(m.html).not.toContain('<img src=x');
    expect(m.html).toContain('dir="rtl"');
    // A title that looks like one of the register's own marks stays a title.
    expect(contentOf(ctx, emailKind('order')!, { vars: { title: 'm:nonsense' } }, 'en').subject).toContain('m:nonsense');
    expect(contentOf(ctx, emailKind('order')!, { vars: { title: 't:not a key' } }, 'en').subject).toContain('t:not a key');
  });
});

describe('what a person chooses', () => {
  it('keeps the choices and the safety word, and puts it in every email', async () => {
    const ama = await person('ama');
    expect((await call('GET', '/v1/me/emails', ama.token)).json()).toMatchObject({ email: ama.email, stopped: false, word: null, summaries: 'daily', choices: { 'keep-ups': true, creators: false } });
    expect((await call('POST', '/v1/me/emails', ama.token, { word: 'pass123' })).statusCode).toBe(422);
    await call('POST', '/v1/me/emails', ama.token, { word: ' mango  river ' });
    expect((await call('POST', '/v1/me/emails', ama.token, { choices: { learning: false }, summaries: 'weekly' })).json()).toMatchObject({ word: 'mango river', summaries: 'weekly', choices: { learning: false, bookings: true } });
    await post(ctx, { kind: 'data-ready', key: 'a', userId: ama.id, said: { vars: { days: 'n:7' } } });
    expect(mail.last()!.text).toContain('mango river');
    expect(mail.last()!.headers).toBeUndefined();
  });
  it('stops one kind from an email without signing in, by a post only, and says so to the mail app', async () => {
    const ama = await person('ama');
    expect(await post(ctx, { kind: 'certificate', key: 'c', userId: ama.id, said: { vars: { title: 'Twi' } } })).toBe('sent');
    const link = mail.last()!.headers!['List-Unsubscribe']!.slice(1, -1);
    expect(mail.last()!.headers!['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
    expect(link).toMatch(/^https:\/\/yuhshi\.com\/api\/emails\/stop\?key=.+&choice=learning$/);
    const key = new URL(link).searchParams.get('key')!;
    expect((await call('POST', '/v1/public/emails/stop', undefined, { key: randomToken(), choice: 'learning' })).statusCode).toBe(404);
    expect((await call('POST', '/v1/public/emails/stop', undefined, { key, choice: 'everything' })).statusCode).toBe(422);
    for (let i = 0; i < 2; i++) expect((await call('POST', '/v1/public/emails/stop', undefined, { key, choice: 'learning' })).statusCode).toBe(200);
    expect(await post(ctx, { kind: 'certificate', key: 'd', userId: ama.id, said: { vars: { title: 'Ga' } } })).toBe('left-out');
    // What must be sent still comes.
    expect(await post(ctx, { kind: 'enrolled', key: 'e', userId: ama.id, said: { vars: { title: 'Ga' } } })).toBe('sent');
  });
  it('pauses every chosen email for a week, and they come back by themselves', async () => {
    const ama = await person('ama');
    expect((await call('POST', '/v1/me/emails', ama.token, { pause: 'week' })).json().pausedUntil).toBe('2026-12-15T12:00:00.000Z');
    const cert = (key: string) => post(ctx, { kind: 'certificate', key, userId: ama.id, said: { vars: { title: 'Twi' } } });
    expect(await cert('a')).toBe('left-out');
    later(8 * DAY);
    expect(await cert('b')).toBe('sent');
    await call('POST', '/v1/me/emails', ama.token, { pause: 'always' });
    later(300 * DAY);
    expect(await cert('c')).toBe('left-out');
  });
});

describe('the checks before sending', () => {
  it('lets chosen emails wait for the morning, and sends what must be sent at once', async () => {
    const ama = await person('ama');
    clock = new Date('2026-12-08T22:30:00.000Z'); // 23:30 in Douala
    expect(await post(ctx, { kind: 'certificate', key: 'a', userId: ama.id, said: { vars: { title: 'Twi' } } })).toBe('waiting');
    expect(await post(ctx, { kind: 'enrolled', key: 'a', userId: ama.id, said: { vars: { title: 'Twi' } } })).toBe('sent');
    later(7 * HOUR); // 06:30
    expect(await sendWaiting(ctx)).toEqual({ sent: 0 });
    later(HOUR);
    expect(await sendWaiting(ctx)).toEqual({ sent: 1 });
  });
  it('sends at most 3 chosen emails in a day, and never the same one twice', async () => {
    const ama = await person('ama');
    const cert = (key: string) => post(ctx, { kind: 'certificate', key, userId: ama.id, said: { vars: { title: key } } });
    expect([await cert('a'), await cert('b'), await cert('c'), await cert('d'), await cert('a')]).toEqual(['sent', 'sent', 'sent', 'waiting', 'already']);
    later(25 * HOUR);
    expect(await sendWaiting(ctx)).toEqual({ sent: 1 });
  });
  it('tries again when the email company is away, then lets go', async () => {
    const ama = await person('ama');
    const real = mail.send.bind(mail);
    mail.send = () => Promise.reject(new Error('away'));
    expect(await post(ctx, { kind: 'enrolled', key: 'a', userId: ama.id, said: { vars: { title: 'Twi' } } })).toBe('waiting');
    // A code fails aloud: someone is waiting for it.
    await expect(post(ctx, { kind: 'code', to: ama.email, said: { ready: { subject: 'a', body: ['b'] } } })).rejects.toThrow('away');
    mail.send = real;
    later(10 * 60_000);
    expect(await sendWaiting(ctx)).toEqual({ sent: 1 });
    mail.send = () => Promise.reject(new Error('away'));
    await post(ctx, { kind: 'enrolled', key: 'b', userId: ama.id, said: { vars: { title: 'Ga' } } });
    later(4 * DAY);
    await sendWaiting(ctx);
    expect(await db.query("SELECT state, why FROM post_log WHERE key = 'b'")).toEqual([{ state: 'left-out', why: 'too-late' }]);
  });
  it('writes nothing more to an address that bounced, until its owner says it works', async () => {
    const ama = await person('ama');
    await stopAddress(ctx, 'AMA@example.com', 'bounced');
    expect(await post(ctx, { kind: 'enrolled', key: 'a', userId: ama.id, said: { vars: { title: 'Twi' } } })).toBe('left-out');
    expect((await call('GET', '/v1/me/emails', ama.token)).json().stopped).toBe(true);
    expect(JSON.stringify(await db.query('SELECT * FROM post_stopped'))).not.toContain('ama@');
    expect((await call('POST', '/v1/me/emails/again', ama.token)).json().stopped).toBe(false);
    expect(await post(ctx, { kind: 'enrolled', key: 'b', userId: ama.id, said: { vars: { title: 'Twi' } } })).toBe('sent');
  });
});

describe('what happened, told once', () => {
  it('starts from now, and tells each thing once', async () => {
    const [ama, kofi] = [await person('ama'), await person('kofi')];
    const old = await course(kofi.id, 'Old');
    await db.query('INSERT INTO learn_enrolments (course_id, user_id, at) VALUES ($1, $2, $3)', [old, ama.id, at()]);
    expect(await findPost(ctx)).toEqual({ found: 0 });
    later(60_000);
    const id = await course(kofi.id, 'Twi for beginners');
    await db.query('INSERT INTO learn_enrolments (course_id, user_id, at) VALUES ($1, $2, $3)', [id, ama.id, at()]);
    expect(await findPost(ctx)).toEqual({ found: 1 });
    expect(mail.last()).toMatchObject({ to: ama.email, subject: 'You joined “Twi for beginners”' });
    later(60_000);
    expect(await findPost(ctx)).toEqual({ found: 0 });
  });
  it('tells of a sign-in on a device not used before, never of the usual one', async () => {
    const ama = await person('ama');
    await findPost(ctx);
    const signIn = (device: string) => db.query("INSERT INTO sessions (token_hash, id, user_id, method, device_name, created_at, expires_at) VALUES ($1, $6, $2, 'passkey', $3, $4, $5)", [randomToken().padEnd(64, '0').slice(0, 64), ama.id, device, at(), new Date(clock.getTime() + DAY).toISOString(), newId('event')]);
    later(60_000);
    await signIn('Chrome on Windows');
    expect(await findPost(ctx)).toEqual({ found: 1 });
    expect(mail.last()!.text).toContain('Chrome on Windows');
    later(60_000);
    await signIn('Chrome on Windows');
    expect(await findPost(ctx)).toEqual({ found: 0 });
  });
  it('reminds a guest a day before an event, and nobody of a cancelled one', async () => {
    const [ama, kofi] = [await person('ama'), await person('kofi')];
    const event = async (title: string, cancelled: boolean) => {
      const id = newId('event');
      await db.query("INSERT INTO yuh_events (id, host_id, title, topic, starts_at, minutes, audience, created_at, updated_at, cancelled_at) VALUES ($1, $2, $3, 'language', $4, 60, 'public', $5, $5, $6)", [id, kofi.id, title, new Date(clock.getTime() + 25 * HOUR).toISOString(), at(), cancelled ? at() : null]);
      await db.query('INSERT INTO yuh_event_people (event_id, user_id, going_at) VALUES ($1, $2, $3)', [id, ama.id, at()]);
    };
    await findPost(ctx);
    later(1000);
    await event('Language café', false);
    await event('Called off', true);
    await findPost(ctx);
    expect(mail.outbox.map((m) => m.subject)).toEqual(['You’re booked: Language café']);
    later(HOUR);
    await findPost(ctx);
    expect(mail.outbox.map((m) => m.subject)).toEqual(['You’re booked: Language café', 'Tomorrow: Language café']);
  });
  it('sums up what waits, only for someone who has been away, without what they saw or a blocked person', async () => {
    const [ama, kofi, bad] = [await person('ama'), await person('kofi'), await person('bad')];
    await notice(ama.id, kofi.id);
    await notice(ama.id, bad.id);
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [ama.id, bad.id, at()]);
    await db.query('UPDATE users SET push_seen_at = $1', [at()]);
    clock = new Date('2026-12-09T08:05:00.000Z'); // 09:05 in Douala, 20 hours later
    expect(await sendSummaries(ctx)).toEqual({ sent: 0 });
    clock = new Date('2026-12-10T08:05:00.000Z');
    expect(await sendSummaries(ctx)).toEqual({ sent: 1 });
    expect(mail.last()!.subject).toBe('While you were away');
    expect(mail.last()!.text).toContain('kofi');
    expect(mail.last()!.text).not.toContain('bad');
    clock = new Date('2026-12-11T08:05:00.000Z');
    expect(await sendSummaries(ctx)).toEqual({ sent: 0 });
  });
  it('sends the month in YuhMPay only to someone whose money moved, once', async () => {
    const [ama] = [await person('ama'), await person('kofi')];
    await db.query("INSERT INTO pay_orders (id, user_id, kind, item_id, title, amount_minor, currency, status, environment, client_key, created_at, paid_at) VALUES ('ord_1', $1, 'plan', 'x', 'x', 1250, 'USD', 'paid', 'test', 'a', $2, $2)", [ama.id, '2026-11-20T00:00:00.000Z']);
    expect(await sendMonthly(ctx)).toEqual({ found: 1 });
    expect(mail.outbox).toHaveLength(1);
    expect(mail.last()).toMatchObject({ to: ama.email, subject: 'Your November 2026 in YuhMPay' });
    expect(mail.last()!.text).toContain('$12.50');
    expect(await sendMonthly(ctx)).toEqual({ found: 0 });
  });
  it('tells of YuhShi Day a month and a day before', async () => {
    await person('ama');
    clock = new Date('2027-09-09T12:00:00.000Z');
    expect(await sendDated(ctx)).toEqual({ found: 1 });
    expect(await sendDated(ctx)).toEqual({ found: 0 });
    clock = new Date('2027-10-08T12:00:00.000Z');
    expect(await sendDated(ctx)).toEqual({ found: 1 });
    expect(mail.last()!.subject).toBe('YuhShi Day is on Oct 9, 2027');
  });
});

describe('kept, and the Console', () => {
  it('shows a person their own emails again, in another language, and nobody else’s', async () => {
    const [ama, kofi] = [await person('ama'), await person('kofi')];
    await post(ctx, { kind: 'enrolled', key: 'a', userId: ama.id, said: { vars: { title: 'Twi' } } });
    const list = (await call('GET', '/v1/me/emails/sent', ama.token)).json();
    expect(list).toMatchObject({ more: false, items: [{ subject: 'You joined “Twi”', area: 'learning' }] });
    const one = `/v1/me/emails/sent/${list.items[0].id}`;
    expect((await call('GET', `${one}?lang=ar`, ama.token)).json()).toMatchObject({ lang: 'ar', subject: 'انضممت إلى «Twi»', button: { path: '/home/lessons' } });
    expect((await call('GET', one, kofi.token)).statusCode).toBe(404);
    later(91 * DAY);
    await sweepPost(ctx);
    expect((await call('GET', one, ama.token)).statusCode).not.toBe(404);
    later(650 * DAY);
    expect(await sweepPost(ctx)).toEqual({ removed: 1 });
  });
  it('lets staff see totals, preview and pause, never who, and never send', async () => {
    const ama = await person('ama');
    const sam = await person('sam');
    staffId = sam.id;
    expect((await call('GET', '/internal/v1/emails', sam.token)).statusCode).toBe(404);
    await db.query("INSERT INTO staff (user_id, roles, added_at) VALUES ($1, '{connections}', $2)", [staffId, at()]);
    await db.query("UPDATE sessions SET method = 'passkey' WHERE user_id = $1", [staffId]);
    expect((await call('POST', '/internal/v1/emails/enrolled/pause', sam.token, { on: true })).statusCode).toBe(200);
    expect((await call('POST', '/internal/v1/emails/code/pause', sam.token, { on: true })).statusCode).toBe(404);
    expect(await post(ctx, { kind: 'enrolled', key: 'a', userId: ama.id, said: { vars: { title: 'Twi' } } })).toBe('waiting');
    const desk = (await call('GET', '/internal/v1/emails', sam.token)).json();
    expect(desk.emails.find((e: { id: string }) => e.id === 'enrolled')).toMatchObject({ waiting: 1, sent: 0, places: [], paused: at() });
    expect(JSON.stringify(desk)).not.toContain('ama');
    await call('POST', '/internal/v1/emails/enrolled/pause', sam.token, { on: false });
    later(11 * 60_000);
    expect(await sendWaiting(ctx)).toEqual({ sent: 1 });
    for (const e of desk.emails.filter((x: { preview: boolean }) => x.preview)) for (const l of LANGUAGES) {
      const r = await call('GET', `/internal/v1/emails/${e.id}/preview?lang=${l.code}`, sam.token);
      expect(r.statusCode, `${e.id} ${l.code}`).toBe(200);
      expect(r.json().text, `${e.id} ${l.code}`).not.toMatch(/\{\w+\}|post\.\w/);
    }
  });
});
