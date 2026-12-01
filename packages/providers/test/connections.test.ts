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
  it('keeps keys in the vault under one name per connector, environment and field', async () => {
    const v = new MemoryVault();
    await v.put(vaultName('stripe', 'test', 'secretKey'), 'sk_test_1');
    expect(await v.get('connections/stripe/test/secretKey')).toBe('sk_test_1');
    expect(await v.has(vaultName('stripe', 'live', 'secretKey'))).toBe(false);
  });
});
