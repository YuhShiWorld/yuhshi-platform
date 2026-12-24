import { describe, expect, it } from 'vitest';
import { MemoryVault, testConnection, vaultName, type Fetch } from '../src/index';

describe('connection tests and vault', () => {
  it('reads with the pasted key and reports in plain words, never echoing the key', async () => {
    const seen: Array<{ url: string; headers?: Record<string, string> | undefined }> = [];
    const ok: Fetch = async (url, init) => (seen.push({ url, headers: init?.headers }), { ok: true, status: 200 });
    const r = await testConnection('stripe-balance', { secretKey: 'sk_test_123' }, ok);
    expect(r).toEqual({ ok: true, message: 'Connected. The keys work.' });
    expect(seen[0]).toMatchObject({ url: 'https://api.stripe.com/v1/balance', headers: { authorization: 'Bearer sk_test_123' } });
    const refused: Fetch = async () => ({ ok: false, status: 401 });
    const bad = await testConnection('razorpay-payments', { keyId: 'rzp_test_x', keySecret: 'secret' }, refused);
    expect(bad.ok).toBe(false);
    expect(bad.message).not.toMatch(/secret|rzp_/);
    const down: Fetch = async () => {
      throw new Error('network');
    };
    expect((await testConnection('infobip-balance', { apiKey: 'k', baseUrl: 'https://abc.api.infobip.com/' }, down)).message).toMatch(/could not be reached/);
    expect((await testConnection('manual', {}, ok)).ok).toBe(false);
  });
  it('passes MetaDefender only with an account that keeps files private', async () => {
    const account = (paid: number): Fetch => async () => ({ ok: true, status: 200, json: async () => ({ paid_user: paid }) }) as never;
    expect((await testConnection('metadefender-account', { apiKey: 'k' }, account(1))).ok).toBe(true);
    const free = await testConnection('metadefender-account', { apiKey: 'k' }, account(0));
    expect(free).toMatchObject({ ok: false });
    expect(free.message).toMatch(/private mode/);
  });
  it('tests the new ready partners with one harmless read each', async () => {
    const seen: Array<{ url: string; auth?: string | undefined }> = [];
    const ok: Fetch = async (url, init) => (seen.push({ url, auth: init?.headers?.authorization }), { ok: true, status: 200 });
    await testConnection('paystack-balance', { secretKey: 'sk_test_p' }, ok);
    await testConnection('xendit-balance', { secretKey: 'xnd_development_x' }, ok);
    await testConnection('twilio-account', { accountSid: 'AC123', authToken: 't' }, ok);
    expect(seen.map((s) => s.url)).toEqual(['https://api.paystack.co/balance', 'https://api.xendit.co/balance', 'https://api.twilio.com/2010-04-01/Accounts/AC123.json']);
    expect(seen[0]!.auth).toBe('Bearer sk_test_p');
    expect(seen[1]!.auth).toBe(`Basic ${btoa('xnd_development_x:')}`);
  });
  it('keeps keys in the vault under one name per connector, environment and field', async () => {
    const v = new MemoryVault();
    await v.put(vaultName('stripe', 'test', 'secretKey'), 'sk_test_1');
    expect(await v.get('connections/stripe/test/secretKey')).toBe('sk_test_1');
    expect(await v.has(vaultName('stripe', 'live', 'secretKey'))).toBe(false);
  });
});
