/** Every email leaves through post/send.ts, codes too (Master Blueprint L39; build session M1). */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { MemoryVault, TestAgeCheckProvider, TestEmailProvider, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { buildServer } from '../src/server';

let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let clock: Date;
beforeEach(async () => {
  clock = new Date('2026-12-08T12:00:00.000Z');
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  app = await buildServer({ db, providers: { email: mail, ageCheck: new TestAgeCheckProvider(), payments: new TestPaymentsProvider(), textMessages: new TestTextMessageProvider() }, siteOrigin: 'https://yuhshi.com', now: () => clock, vault: new MemoryVault(), ownerUserIds: [] });
});
afterEach(async () => {
  await app.close();
  await db.close();
});
const send = async (url: string, payload: object, token?: string) => (await app.inject({ method: 'POST', url, headers: token ? { authorization: `Bearer ${token}` } : {}, payload })).json() as Record<string, string>;
const code = () => mail.last()!.text.match(/\b\d{6}\b/)![0];
async function signIn(email: string) {
  await send('/v1/auth/email/start', { email });
  return (await send('/v1/auth/email/finish', { token: mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]! })).sessionToken!;
}

it('has one way out for email: post/send.ts, and YuhLetter for its own list', () => {
  const root = join(__dirname, '../src');
  const senders = (readdirSync(root, { recursive: true }) as string[]).filter((f) => f.endsWith('.ts') && readFileSync(join(root, f), 'utf8').includes('.email.send(')).map((f) => f.replace(/\\/g, '/'));
  expect(senders.sort()).toEqual(['modules/letter.ts', 'post/send.ts']);
});

it('shows the safety word in a code, and none to an address without an account', async () => {
  const token = await signIn('ama@example.com');
  await send('/v1/me/emails', { word: 'mango river' }, token);
  await send('/v1/auth/email/start', { email: 'ama@example.com' });
  expect(mail.last()!.text).toContain('mango river');
  expect(mail.last()!.html).toContain('mango river');
  await send('/v1/auth/email/start', { email: 'new@example.com' });
  expect(mail.last()!.text).not.toContain('safety word');
});

it('tells the old address when an email is changed', async () => {
  const token = await signIn('ama@example.com');
  clock = new Date(clock.getTime() + 60_000);
  // Changing a confirmed email needs a fresh confirmation first.
  const again = await send('/v1/auth/confirm/code/start', { channel: 'email' }, token);
  await send('/v1/auth/confirm/code/finish', { codeId: again.codeId, code: code() }, token);
  clock = new Date(clock.getTime() + 60_000);
  const start = await send('/v1/me/contacts/start', { channel: 'email', to: 'ama.new@example.com' }, token);
  expect(start).toMatchObject({ ok: true });
  const last = code();
  mail.outbox.length = 0;
  expect(await send('/v1/me/contacts/finish', { codeId: start.codeId, code: last }, token)).toMatchObject({ ok: true });
  expect(mail.outbox.map((m) => m.to)).toContain('ama@example.com');
});
