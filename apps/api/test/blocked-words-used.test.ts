/** Usernames and codes really ask the word lists (build session M1, 2026-12-24). */
import { randomBytes } from 'node:crypto';
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { newCode } from '@yuhshi/registers/links';
import { codeSpells } from '../src/blocked-words';
import { buildServer } from '../src/server';

let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
beforeEach(async () => {
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  app = await buildServer({ db, providers: { email: mail, ageCheck: new TestAgeCheckProvider(), payments: new TestPaymentsProvider(), textMessages: new TestTextMessageProvider() }, siteOrigin: 'https://yuhshi.com' });
});
afterEach(async () => {
  await app.close();
  await db.close();
});

it('refuses an offensive username, opens one case for a real name, and offers free ones', async () => {
  await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email: 'ama@example.com' } });
  const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
  const me = (await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } })).json() as { sessionToken: string };
  const headers = { authorization: `Bearer ${me.sessionToken}` };
  const ask = async (name: string) => (await app.inject({ url: `/v1/usernames/check?name=${name}`, headers })).json();
  const claim = (username: string) => app.inject({ method: 'POST', url: '/v1/usernames', headers, payload: { username } });
  expect(await ask('sharmoota')).toMatchObject({ free: false, reason: 'notAllowed', message: "This username isn't allowed. Try another." });
  expect((await claim('f.u.c.k')).statusCode).toBe(422);
  expect((await claim('ama.hassan')).json()).toMatchObject({ ok: true, username: 'ama.hassan' });
  for (let i = 0; i < 2; i++) expect((await claim('semen')).json()).toMatchObject({ ok: false, code: 'invalid' });
  expect(await db.query("SELECT subject_ref FROM cases WHERE kind = 'name-review'")).toEqual([{ subject_ref: 'semen' }]);
});

it('makes no code that spells one of the words', () => {
  for (let i = 0; i < 400; i++) expect(codeSpells(newCode((n) => new Uint8Array(randomBytes(n))))).toBe(false);
});
