/** YuhAddon Certificate (registers/certificates.v1.json): only what was finished, on a page its owner can turn off. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { newId, planPrices } from '@yuhshi/contracts';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { listPriceCents } from '@yuhshi/registers/billing';
import { certificateName, milestones } from '@yuhshi/registers/certificates';
import { keepClaim } from '../src/bank-claims';
import { buildServer, type AppContext } from '../src/server';

let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let pay: TestPaymentsProvider;
let clock: Date;
const ctx = () => ({ db, now: () => clock, providers: { payments: pay, email: mail }, environment: 'test', siteOrigin: 'https://yuhshi.com' }) as unknown as AppContext;
beforeEach(async () => {
  clock = new Date('2026-12-01T10:00:00.000Z');
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  pay = new TestPaymentsProvider();
  app = await buildServer({ ownerUserIds: [], db, providers: { email: mail, ageCheck: new TestAgeCheckProvider(), payments: pay, textMessages: new TestTextMessageProvider(), imageScan: new TestImageScanner() }, siteOrigin: 'https://yuhshi.com', now: () => clock, environment: 'test' });
});
afterEach(async () => {
  await app.close();
  await db.close();
});
type Who = { userId: string; h: { authorization: string } };
async function member(name: string, country = 'US', plan = 'free'): Promise<Who> {
  const email = `${name}@example.com`;
  await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email } });
  const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
  const r = (await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } })).json() as { userId: string; sessionToken: string };
  await db.query('UPDATE users SET country = $2, email_confirmed_at = $3, phone_confirmed_at = $3, age_checked_at = $3, pass_plan = $4 WHERE id = $1', [r.userId, country, clock.toISOString(), plan]);
  return { userId: r.userId, h: { authorization: `Bearer ${r.sessionToken}` } };
}
const call = (w: Who, method: 'GET' | 'POST', url: string, payload?: object) => app.inject({ method, url, headers: w.h, ...(payload ? { payload } : {}) });
async function days(n: number) {
  clock = new Date(clock.getTime() + n * 86_400_000);
  await db.query('UPDATE sessions SET expires_at = $1', [new Date(clock.getTime() + 86_400_000).toISOString()]);
}
let n = 0;
async function buy(w: Who, kind: string, id: string) {
  const p = (await call(w, 'GET', `/v1/pay/price?kind=${kind}&id=${encodeURIComponent(id)}`)).json();
  const r = await call(w, 'POST', '/v1/pay/orders', { kind, id, key: `extra-key-${++n}`, seenMinor: p.amountMinor });
  const o = r.json();
  if (!o.ok) return { ...o, price: p };
  const ref = (await db.query<{ r: string }>('SELECT partner_ref AS r FROM pay_orders WHERE id = $1', [o.orderId]))[0]!.r;
  pay.succeed(ref);
  return { ...(await call(w, 'GET', `/v1/pay/orders/${o.orderId}`)).json(), ref, price: p };
}

let made = 0;
/** A posted YuhLesson of this length; `teaches` is the language it teaches. */
async function lesson(teacher: Who, minutes: number, teaches: string | null = null) {
  const id = newId('video', clock.getTime() + ++made);
  await db.query("INSERT INTO video_posts (id, owner_id, format, status, visibility, comments, title, seconds, width, height, copies, created_at) VALUES ($1, $2, 'lessons', 'posted', 'everyone', 'everyone', 'A lesson', $3, 1280, 720, '{\"main\":{\"key\":\"k\",\"bytes\":1}}', $4)", [id, teacher.userId, minutes * 60, clock.toISOString()]);
  await db.query("INSERT INTO learn_lessons (video_id, subject, teaches, steps, updated_at) VALUES ($1, 'languages', $2, '[]', $3)", [id, teaches, clock.toISOString()]);
  return id;
}
const finish = (w: Who, id: string, at = clock.toISOString()) => db.query('INSERT INTO learn_progress (user_id, lesson_id, finished_at, updated_at) VALUES ($1, $2, $3, $3)', [w.userId, id, at]);
async function course(teacher: Who, learner: Who, done: boolean) {
  const id = newId('course');
  await db.query("INSERT INTO learn_courses (id, code, teacher_id, title, subject, status, opened_at, created_at, updated_at) VALUES ($1, $1, $2, 'Everyday Twi', 'languages', 'open', $3, $3, $3)", [id, teacher.userId, clock.toISOString()]);
  for (let k = 0; k < 3; k++) await db.query('INSERT INTO learn_course_lessons (course_id, lesson_id, position) VALUES ($1, $2, $3)', [id, await lesson(teacher, 6), k]);
  await db.query('INSERT INTO learn_enrolments (course_id, user_id, at, finished_at) VALUES ($1, $2, $3, $4)', [id, learner.userId, clock.toISOString(), done ? clock.toISOString() : null]);
  return id;
}
const mine = async (w: Who) => (await call(w, 'GET', '/v1/certificates')).json();
const page = (code: string) => app.inject({ method: 'GET', url: `/v1/public/certificates/${code}` });
const codeOf = (link: string) => link.split('/').pop()!;
async function make(w: Who, kind: string, item: string, name = 'Lena Kowalska') {
  const d = (await call(w, 'POST', '/v1/certificates', { kind, item, name })).json();
  return d.ok ? { ...(await buy(w, 'certificate', d.id)), id: d.id as string } : d;
}

describe('what counts', () => {
  it('adds up hours of one language, at most 4 for one day, and says when each milestone was reached', () => {
    const day = (n: number, hours: number) => ({ seconds: hours * 3600, at: `2026-12-0${n}T10:00:00.000Z` });
    expect(milestones([day(1, 3), day(1, 3)])).toEqual({ seconds: 4 * 3600, reached: [], next: 5 });
    expect(milestones([day(1, 3), day(1, 3), day(2, 1)])).toEqual({ seconds: 5 * 3600, reached: [{ hours: 5, at: '2026-12-02T10:00:00.000Z' }], next: 20 });
  });
  it('takes names in every script and nothing else', () => {
    for (const ok of ['Lena Kowalska', 'سارة العلمي', "Siobhán O’Brien-Ní", '李 小龙', 'A. B. Mensah']) expect(certificateName(`  ${ok} `)).toBe(ok);
    for (const no of ['', 'A', '+237 699 00 11 22', 'lena@example.com', 'x'.repeat(61), 'Dr <b>']) expect(certificateName(no)).toBeNull();
  });
});

describe('a certificate of a YuhShi Course', () => {
  it('is made only after the whole course, for its learner, at the approved price; then anyone with the address can check it', async () => {
    const [ama, lena, joao] = [await member('ama', 'GH'), await member('lena'), await member('joao', 'BR')];
    await db.query("UPDATE users SET display_name = 'Ama Mensah' WHERE id = $1", [ama.userId]);
    const id = await course(ama, lena, false);
    expect((await mine(lena)).ready).toEqual([]);
    expect((await make(lena, 'course', id)).ok).toBe(false);
    await db.query('UPDATE learn_enrolments SET finished_at = $1', [clock.toISOString()]);
    expect((await mine(lena)).ready).toMatchObject([{ kind: 'course', item: id, title: 'Everyday Twi', teacherName: 'Ama Mensah', lessons: 3, seconds: 1080 }]);
    // Not for the teacher, and not for someone who never joined.
    expect((await make(ama, 'course', id)).ok).toBe(false);
    expect((await make(joao, 'course', id)).ok).toBe(false);
    expect((await call(lena, 'POST', '/v1/certificates', { kind: 'course', item: id, name: '+237 699 001 122' })).json().field).toBe('name');
    const r = await make(lena, 'course', id);
    expect(r).toMatchObject({ status: 'paid', price: { amountMinor: planPrices.addon.courseCertificate, option: 'Everyday Twi' } });
    const m = await mine(lena);
    expect(m.ready).toEqual([]);
    expect(m.certificates).toMatchObject([{ name: 'Lena Kowalska', title: 'Everyday Twi', teacherName: 'Ama Mensah', shown: true, canFix: true }]);
    const seen = await page(codeOf(m.certificates[0].link));
    expect(seen.json().certificate).toEqual({ kind: 'course', name: 'Lena Kowalska', title: 'Everyday Twi', teacherName: 'Ama Mensah', language: null, hours: null, lessons: 3, seconds: 1080, finishedAt: clock.toISOString(), madeAt: clock.toISOString() });
    expect(seen.headers['x-robots-tag']).toBe('noindex');
    // Once is enough.
    expect((await make(lena, 'course', id)).ok).toBe(false);
  });

  it('keeps what it says when the course changes; its page can be turned off; the name is corrected once', async () => {
    const [ama, lena] = [await member('ama', 'GH'), await member('lena')];
    const id = await course(ama, lena, true);
    await make(lena, 'course', id, 'Lena Kowalsk');
    await db.query("UPDATE learn_courses SET title = 'Something else'");
    await db.query('UPDATE learn_enrolments SET finished_at = NULL');
    const c = (await mine(lena)).certificates[0];
    expect(c.title).toBe('Everyday Twi');
    expect((await call(ama, 'POST', `/v1/certificates/${c.id}`, { shown: false })).json().ok).toBe(false);
    expect((await call(lena, 'POST', `/v1/certificates/${c.id}`, { shown: false })).json().ok).toBe(true);
    expect((await page(codeOf(c.link))).statusCode).toBe(404);
    expect((await page('abcdefgh2345')).json()).toEqual((await page(codeOf(c.link))).json());
    await call(lena, 'POST', `/v1/certificates/${c.id}`, { shown: true });
    expect((await call(lena, 'POST', `/v1/certificates/${c.id}`, { name: 'Lena Kowalska' })).json().ok).toBe(true);
    expect((await call(lena, 'POST', `/v1/certificates/${c.id}`, { name: 'Someone Else' })).json().ok).toBe(false);
    expect((await page(codeOf(c.link))).json().certificate.name).toBe('Lena Kowalska');
  });

  it('gives the money back when it is no longer finished as the payment arrives; a bank taking the money back ends it', async () => {
    const [ama, lena] = [await member('ama', 'GH'), await member('lena')];
    const id = await course(ama, lena, true);
    const d = (await call(lena, 'POST', '/v1/certificates', { kind: 'course', item: id, name: 'Lena K' })).json();
    const o = (await call(lena, 'POST', '/v1/pay/orders', { kind: 'certificate', id: d.id, key: 'cert-late-key', seenMinor: 999 })).json();
    await db.query('UPDATE learn_enrolments SET finished_at = NULL');
    pay.succeed((await db.query<{ r: string }>('SELECT partner_ref AS r FROM pay_orders WHERE id = $1', [o.orderId]))[0]!.r);
    await call(lena, 'GET', `/v1/pay/orders/${o.orderId}`);
    expect((await mine(lena)).certificates).toEqual([]);
    await db.query('UPDATE learn_enrolments SET finished_at = $1', [clock.toISOString()]);
    const r = await make(lena, 'course', id);
    const c = (await mine(lena)).certificates[0];
    await keepClaim(ctx(), { ref: 'test:claim', paymentRef: r.ref, amount: null, state: 'lost', reason: 'fraud', asking: false, answerBy: null });
    expect((await page(codeOf(c.link))).statusCode).toBe(404);
    // What they finished stays theirs, so another can be made.
    expect((await mine(lena)).ready).toHaveLength(1);
  });
});

describe('a certificate of hours of a language', () => {
  it('counts finished YuhLessons that teach it, never their own, at the price level of the country', async () => {
    const [ama, lena] = [await member('ama', 'GH'), await member('lena', 'IN')];
    for (let k = 0; k < 10; k++) await finish(lena, await lesson(ama, 30, 'sw'), new Date(clock.getTime() - (k % 2) * 86_400_000).toISOString());
    await finish(lena, await lesson(lena, 30, 'sw'));
    await finish(lena, await lesson(ama, 30));
    const m = await mine(lena);
    expect(m.learning).toEqual([{ language: 'sw', seconds: 5 * 3600, next: 20 }]);
    expect(m.ready).toMatchObject([{ kind: 'language', item: 'sw:5', language: 'sw', hours: 5, lessons: 10, seconds: 18_000 }]);
    const r = await make(lena, 'language', 'sw:5');
    expect(r.status).toBe('paid');
    const usd = (await db.query<{ n: number }>('SELECT amount_minor AS n FROM pay_orders'))[0]!.n;
    expect(Number(usd)).toBeLessThan(planPrices.addon.languageCertificate);
    expect(listPriceCents(planPrices.addon.languageCertificate, 'A')).toBe(499);
    expect((await make(lena, 'language', 'sw:20')).ok).toBe(false);
  });

  it('only a lesson about languages can say which one it teaches', async () => {
    const ama = await member('ama', 'GH');
    const id = await lesson(ama, 6);
    const put = (payload: object) => app.inject({ method: 'PUT', url: `/v1/learn/lessons/${id}`, headers: ama.h, payload });
    expect((await put({ subject: 'languages', teaches: 'sw' })).json().lesson.teaches).toBe('sw');
    expect((await put({ teaches: 'klingon' })).json().field).toBe('teaches');
    expect((await put({ subject: 'cooking' })).json().lesson.teaches).toBeNull();
  });
});
