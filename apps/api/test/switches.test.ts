/** Switches for services and partners, place by place (registers/switches.v1.json). */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { stoppedBy, switches } from '@yuhshi/registers/switches';
import { quote } from '../src/modules/billing';
import { buildServer, type AppContext } from '../src/server';
import { offFor, partnersOn, switchedPartners } from '../src/switches';

let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
const clock = new Date('2026-12-24T10:00:00.000Z');
type Who = { userId: string; h: { authorization: string } };

async function serve(environment: 'test' | 'live') {
  app = await buildServer({ ownerUserIds: [], db, providers: { email: mail, ageCheck: new TestAgeCheckProvider(), payments: new TestPaymentsProvider(), textMessages: new TestTextMessageProvider(), imageScan: new TestImageScanner() }, siteOrigin: 'https://yuhshi.com', now: () => clock, environment });
}
beforeEach(async () => {
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  await serve('test');
});
afterEach(async () => {
  await app.close();
  await db.close();
});
async function member(email: string, country = 'NG'): Promise<Who> {
  await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email } });
  const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
  const r = (await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } })).json() as { userId: string; sessionToken: string };
  const at = clock.toISOString();
  await db.query('UPDATE users SET country = $2, email_confirmed_at = $3, phone_confirmed_at = $3, age_checked_at = $3 WHERE id = $1', [r.userId, country, at]);
  return { userId: r.userId, h: { authorization: `Bearer ${r.sessionToken}` } };
}
async function staff(email: string): Promise<Who> {
  const w = await member(email, 'RW');
  await db.query('INSERT INTO staff (user_id, roles, added_at) VALUES ($1, $2, $3)', [w.userId, ['connections'], clock.toISOString()]);
  await db.query("UPDATE sessions SET method = 'passkey' WHERE user_id = $1", [w.userId]);
  return w;
}
const flip = (w: Who, feature: string, place: string, on: boolean, note?: string) => app.inject({ method: 'POST', url: '/internal/v1/switches', headers: w.h, payload: { feature, place, on, note } });
const make = (w: Who, url = '/v1/market/listings') => app.inject({ method: 'POST', url, headers: w.h, payload: {} });
const closed = async (w: Who) => (await app.inject({ url: '/v1/closed', headers: w.h })).json().closed as string[];
const ctx = (environment: 'test' | 'live' = 'test') => ({ db, environment, now: () => clock }) as unknown as AppContext;

describe('the register', () => {
  it('only names actions the server has, screens the app has and things that are sold', () => {
    const screens = readFileSync(new URL('../../../registers/navigation.v1.json', import.meta.url), 'utf8');
    const kinds = JSON.parse(readFileSync(new URL('../../../registers/billing.v1.json', import.meta.url), 'utf8')).kinds as string[];
    for (const f of switches.features) {
      for (const s of f.stops) {
        const [method, url] = (typeof s === 'string' ? s : s.route).split(' ') as ['POST', string];
        expect(app.hasRoute({ method, url }), `${f.id}: ${method} ${url}`).toBe(true);
      }
      for (const s of f.screens) expect(screens, `${f.id}: ${s}`).toContain(`"${s}"`);
      for (const k of f.kinds) expect(kinds, f.id).toContain(k.split(':')[0]);
    }
    expect(new Set(switches.features.map((f) => f.id)).size).toBe(switches.features.length);
  });
  it('never stops leaving, giving a place back or free Thanks, and an empty answer is no way round', () => {
    expect(stoppedBy('POST', '/v1/events/:id/going', { on: false })).toEqual([]);
    expect(stoppedBy('POST', '/v1/gifts/send', { gift: 'thanks' })).toEqual([]);
    expect(stoppedBy('POST', '/v1/events/:id/going', undefined)).toHaveLength(1);
    expect(stoppedBy('POST', '/v1/gifts/send', null)).toHaveLength(1);
    for (const url of ['/v1/events/:id/leave', '/v1/spaces/:id/leave', '/v1/blocks', '/v1/reports']) expect(stoppedBy('POST', url, {})).toEqual([]);
  });
});

describe('a service switched off', () => {
  it('stops new things where it is off, at once, and nowhere else', async () => {
    const [ng, gh, a] = [await member('ng@example.com'), await member('gh@example.com', 'GH'), await staff('a@example.com')];
    expect((await flip(a, 'yuhmarket', 'NG', false, 'A fault.')).statusCode).toBe(200);
    const no = await make(ng);
    expect(no.statusCode).toBe(403);
    expect(no.json()).toMatchObject({ code: 'notOpenYet', message: expect.stringMatching(/^YuhMarket isn’t open in your country/) });
    expect((await make(gh)).json().code).not.toBe('notOpenYet');
    expect(await closed(ng)).toEqual(['yuhmarket']);
    expect(await closed(gh)).toEqual([]);
    // Reading what is theirs still works.
    expect((await app.inject({ url: '/v1/market/library', headers: ng.h })).statusCode).toBe(200);
    await flip(a, 'yuhmarket', '*', false, 'Everywhere.');
    expect((await make(gh)).json().code).toBe('notOpenYet');
    // Signed out, the server's own sign-in answer comes, or the same refusal; never a way in.
    expect((await app.inject({ method: 'POST', url: '/v1/market/listings', payload: {} })).statusCode).toBeGreaterThanOrEqual(401);
  });
  it('sells nothing new there', async () => {
    const [ng, a] = [await member('ng@example.com'), await staff('a@example.com')];
    await flip(a, 'yuhpass', 'NG', false, 'Prices are being checked.');
    expect(await quote(ctx(), 'plan', 'plus:month', ng.userId)).toMatchObject({ ok: false, why: 'country', code: 'notOpenYet' });
    await flip(a, 'yuhpass', 'NG', true);
    expect(await quote(ctx(), 'plan', 'plus:month', ng.userId)).not.toMatchObject({ code: 'notOpenYet' });
  });
});

describe('what opens one country at a time', () => {
  it('YuhHop can’t be switched on in the live system before its four conditions are met', async () => {
    const [a, u] = [await staff('a@example.com'), await member('u@example.com')];
    expect(await closed(u)).toEqual([]);
    await app.close();
    await serve('live');
    expect(await closed(u)).toEqual(expect.arrayContaining(['yuhhop', 'hop-gender']));
    expect((await flip(a, 'yuhhop', 'NG', true)).json()).toMatchObject({ code: 'conflict', message: expect.stringMatching(/people reviewing reports day and night/) });
    expect((await flip(a, 'yuhhop', '*', true)).json().message).toMatch(/one country at a time/);
    expect(await db.query('SELECT 1 FROM feature_switches')).toEqual([]);
  });
  it('choosing who you meet needs a lawyer’s word and a second person, and lifting a stop opens nothing by itself', async () => {
    const [a, b] = [await staff('a@example.com'), await staff('b@example.com')];
    await app.close();
    await serve('live');
    expect((await flip(a, 'hop-gender', 'NG', true)).json()).toMatchObject({ field: 'note' });
    await flip(a, 'hop-gender', 'NG', true, 'Cleared by counsel in Lagos on 20 December.');
    await flip(b, 'hop-gender', 'NG', true, 'Seen.');
    const f = switches.features.filter((x) => x.id === 'hop-gender');
    expect(await offFor(ctx('live'), f, 'NG')).toEqual([]);
    expect(await offFor(ctx('live'), f, 'GH')).toHaveLength(1);
    await flip(a, 'hop-gender', '*', false, 'Stopped.');
    expect(await offFor(ctx('live'), f, 'NG')).toHaveLength(1);
    await flip(a, 'hop-gender', '*', true);
    await flip(b, 'hop-gender', '*', true);
    expect(await offFor(ctx('live'), f, 'NG')).toEqual([]);
    expect(await offFor(ctx('live'), f, 'GH')).toHaveLength(1);
  });
});

describe('partners', () => {
  it('switched off in a place, the next one there is used', async () => {
    const a = await staff('a@example.com');
    expect(switchedPartners.map((p) => p.id)).toEqual(expect.arrayContaining(['stripe', 'flutterwave', 'klipy', 'google-signin']));
    await flip(a, 'partner:flutterwave', 'NG', false, 'Payments fail.');
    expect(await partnersOn(db, ['flutterwave', 'paystack'], 'NG')).toEqual(['paystack']);
    expect(await partnersOn(db, ['flutterwave', 'paystack'], 'GH')).toEqual(['flutterwave', 'paystack']);
    expect((await flip(a, 'partner:taskus', '*', false, 'x')).statusCode).toBe(422);
    expect((await flip(a, 'partner:klipy', 'NG', false, 'x')).statusCode).toBe(422);
  });
});
