import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { MemoryVault, TestAgeCheckProvider, TestEmailProvider, TestPaymentsProvider, vaultName } from '@yuhshi/providers';
import { buildServer } from '../src/server';
import { partnerIdentityCheck, partnerTextMessages, switchedOn } from '../src/partners';

/**
 * Real partners per country (L21, D4): text messages and the ID check go only through partners switched on for that
 * country after a passing test, in the provider directory's order, with keys from the vault.
 */
let db: Db;
let app: FastifyInstance;
let vault: MemoryVault;
let mail: TestEmailProvider;
let calls: Array<{ url: string; body: string }>;
let answers: Record<string, () => { status: number; json: unknown }>;
const clock = new Date('2026-12-03T10:00:00.000Z');

async function connect(connector: string, countries: string[], fields: Record<string, string>) {
  for (const [f, v] of Object.entries(fields)) await vault.put(vaultName(connector, 'test', f), v);
  await db.query(
    'INSERT INTO connections (connector_id, environment, fields_set, countries, last_test_ok, last_test_at, updated_by, updated_at) VALUES ($1, $2, $3, $4, true, $5, $6, $5)',
    [connector, 'test', Object.keys(fields), countries, clock.toISOString(), 'usr_staff'],
  );
}

beforeEach(async () => {
  db = await pgliteDb();
  await migrate(db);
  vault = new MemoryVault();
  mail = new TestEmailProvider();
  calls = [];
  answers = {};
  const fetch = async (url: string, init?: { body?: string }) => {
    calls.push({ url, body: String(init?.body ?? '') });
    const key = Object.keys(answers).find((k) => url.includes(k));
    const a = key ? answers[key]!() : { status: 500, json: {} };
    return { ok: a.status < 300, status: a.status, json: async () => a.json } as unknown as Response;
  };
  const p = { db, vault, environment: 'test' as const, fetch, siteOrigin: 'https://yuhshi.com' };
  app = await buildServer({
    db,
    vault,
    fetch: fetch as never,
    providers: { email: mail, ageCheck: new TestAgeCheckProvider(), payments: new TestPaymentsProvider(), textMessages: partnerTextMessages(p), identityCheck: partnerIdentityCheck(p) },
    siteOrigin: 'https://yuhshi.com',
    now: () => clock,
  });
});
afterEach(async () => {
  await app.close();
  await db.close();
});

const infobipOk = () => ({ status: 200, json: { messages: [{ messageId: 'ib-1', status: { groupName: 'PENDING' } }] } });
const atOk = () => ({ status: 201, json: { SMSMessageData: { Recipients: [{ messageId: 'at-1', statusCode: 101 }] } } });

describe('text messages through the partners switched on per country', () => {
  it("uses Infobip in Nigeria, and Africa's Talking when Infobip fails", async () => {
    await connect('infobip', ['NG'], { apiKey: 'ib', baseUrl: 'abc.api.infobip.com' });
    await connect('africas-talking', ['NG'], { username: 'yuhshi', apiKey: 'at' });
    expect(await switchedOn({ db, vault, environment: 'test', fetch: null, siteOrigin: '' }, 'text-messages', 'NG')).toEqual(['infobip', 'africas-talking']);
    answers['infobip.com'] = infobipOk;
    expect((await app.inject({ method: 'POST', url: '/v1/auth/code/start', payload: { channel: 'phone', to: '+234 803 123 4567' } })).statusCode).toBe(202);
    expect(calls.map((c) => new URL(c.url).host)).toEqual(['abc.api.infobip.com']);
    expect(calls[0]!.body).toMatch(/\d{6} is your YuhShi code/);
    answers['infobip.com'] = () => ({ status: 503, json: {} });
    answers['africastalking.com'] = atOk;
    expect((await app.inject({ method: 'POST', url: '/v1/auth/code/start', payload: { channel: 'phone', to: '+234 803 123 4567' } })).statusCode).toBe(202);
    expect(calls.slice(1).map((c) => new URL(c.url).host)).toEqual(['abc.api.infobip.com', 'api.africastalking.com']);
  });

  it('says plainly when no partner is switched on, and keeps no code', async () => {
    await connect('infobip', ['NG'], { apiKey: 'ib', baseUrl: 'abc.api.infobip.com' });
    const res = await app.inject({ method: 'POST', url: '/v1/auth/code/start', payload: { channel: 'phone', to: '+1 415 555 0123' } });
    expect(res.statusCode).toBe(503);
    expect(res.json().message).toMatch(/couldn't send a text message/);
    expect(calls).toHaveLength(0);
    expect(await db.query('SELECT id FROM sign_in_codes')).toHaveLength(0);
  });

  it('never uses a partner that has not passed its test or is switched on elsewhere only', async () => {
    await connect('infobip', ['ZA'], { apiKey: 'ib', baseUrl: 'abc.api.infobip.com' });
    await connect('twilio', ['NG'], { accountSid: 'AC', authToken: 't', messagingServiceSid: 'MG' });
    await db.query("UPDATE connections SET last_test_ok = false WHERE connector_id = 'twilio'");
    expect((await app.inject({ method: 'POST', url: '/v1/auth/code/start', payload: { channel: 'phone', to: '+2348031234567' } })).statusCode).toBe(503);
    expect(calls).toHaveLength(0);
  });
});

/** An account with a real name in Nigeria, signed up by email. */
async function account() {
  const start = (await app.inject({ method: 'POST', url: '/v1/auth/code/start', payload: { channel: 'email', to: 'ada@example.com' } })).json();
  const code = mail.last()!.text.match(/\b(\d{6})\b/)![1]!;
  const me = (await app.inject({ method: 'POST', url: '/v1/auth/code/finish', payload: { codeId: start.codeId, code } })).json();
  await db.query("UPDATE users SET real_name = 'Adanaya Chiamaka Eze', country = 'NG' WHERE id = $1", [me.userId]);
  return me.userId as string;
}

describe('the ID check through Smile ID, by signed callback (decision F)', () => {
  it('offers the ID check only where a partner is switched on for the chosen country, account or not', async () => {
    await account();
    for (const identifier of ['ada@example.com', 'nobody@example.com']) {
      const r = await app.inject({ method: 'POST', url: '/v1/recover/start', payload: { identifier, method: 'id-check', country: 'NG' } });
      expect(r.statusCode).toBe(503);
      expect(r.json().message).toMatch(/not available in your country/);
    }
  });

  it('keeps only yes or no from a signed callback, then waits 72 hours', async () => {
    await account();
    await connect('smile-id', ['NG', 'ZA'], { partnerId: '1234', apiKey: 'smile-key' });
    answers['smile_links'] = () => ({ status: 200, json: { link: 'https://links.usesmileid.com/1234/abc', ref_id: 'abc' } });
    const r = (await app.inject({ method: 'POST', url: '/v1/recover/start', payload: { identifier: 'ada@example.com', method: 'id-check', country: 'NG' } })).json();
    expect(r.url).toBe('https://links.usesmileid.com/1234/abc');
    const sent = JSON.parse(calls[0]!.body);
    expect(sent).toMatchObject({ user_id: r.id, callback_url: 'https://api.yuhshi.com/webhooks/smile-id', redirect_url: `https://app.yuhshi.com/recover#id=${r.id}` });
    expect(calls[0]!.body).not.toContain('Adanaya');
    // The partner's reference is sealed at rest.
    expect((await db.query<{ partner_ref: string }>('SELECT partner_ref FROM recovery_requests'))[0]!.partner_ref).toMatch(/^v1\./);

    const timestamp = clock.toISOString();
    const signature = 'I6ylfstjuZ82k/ZdN2TZp0VhYkeAKY7Vrk4xYuriy80=';
    const callback = { timestamp, signature, PartnerParams: { user_id: r.id, job_id: 'job_1' }, ResultCode: '1020', ResultText: 'Exact Match', FullName: 'EZE ADANAYA CHIAMAKA', DOB: '1995-04-12' };
    expect((await app.inject({ method: 'POST', url: '/webhooks/smile-id', payload: { ...callback, signature: 'forged' } })).statusCode).toBe(401);
    expect((await app.inject({ method: 'POST', url: '/webhooks/smile-id', payload: callback })).statusCode).toBe(200);
    const row = (await db.query<Record<string, unknown>>('SELECT * FROM recovery_requests'))[0]!;
    expect(row.partner_outcome).toBe('match');
    // Look for the name and date of birth whole: record ids are random letters and can contain a short piece like "EZE".
    const kept = JSON.stringify(row);
    for (const part of ['EZE ADANAYA CHIAMAKA', 'ADANAYA', 'CHIAMAKA', '1995-04-12']) expect(kept).not.toContain(part);
    const status = (await app.inject({ method: 'POST', url: '/v1/recover/status', payload: { id: r.id, secret: r.secret } })).json();
    expect(new Date(status.readyAt).getTime() - clock.getTime()).toBe(72 * 3600_000);
    expect((await db.query<{ partner_ref: string | null; partner_outcome: string | null }>('SELECT partner_ref, partner_outcome FROM recovery_requests'))[0]).toEqual({ partner_ref: null, partner_outcome: null });
  });

  it('ends the request when the name on the ID is someone else', async () => {
    await account();
    await connect('smile-id', ['NG'], { partnerId: '1234', apiKey: 'smile-key' });
    answers['smile_links'] = () => ({ status: 200, json: { link: 'https://links.usesmileid.com/1234/abc' } });
    const r = (await app.inject({ method: 'POST', url: '/v1/recover/start', payload: { identifier: 'ada@example.com', method: 'id-check', country: 'NG' } })).json();
    const payload = { timestamp: clock.toISOString(), signature: 'I6ylfstjuZ82k/ZdN2TZp0VhYkeAKY7Vrk4xYuriy80=', PartnerParams: { user_id: r.id }, ResultCode: '1020', FullName: 'NGOZI OKAFOR' };
    await app.inject({ method: 'POST', url: '/webhooks/smile-id', payload });
    expect((await app.inject({ method: 'POST', url: '/v1/recover/status', payload: { id: r.id, secret: r.secret } })).json().status).toBe('refused');
  });
});
