/** The payout partners, offline: one number is only ever paid once, and a clear no is told from no answer. */
import { describe, expect, it } from 'vitest';
import { flutterwavePayouts, stripePayouts, type PayFetch } from '../src';

type Call = { method: string; url: string; body: string; headers: Record<string, string> };
function partnerAt(answer: (c: Call) => { status?: number; json?: unknown } | 'silent') {
  const calls: Call[] = [];
  const fetch = (async (url: string, init: { method?: string; body?: string; headers?: Record<string, string> }) => {
    const c = { method: init?.method ?? 'GET', url, body: init?.body ?? '', headers: init?.headers ?? {} };
    calls.push(c);
    const a = answer(c);
    if (a === 'silent') throw new Error('no answer');
    return { ok: (a.status ?? 200) < 300, status: a.status ?? 200, json: async () => a.json ?? {} };
  }) as unknown as PayFetch;
  return { calls, setup: { fetch, environment: 'test' as const, noticeUrl: 'https://api.yuhshi.com/webhooks/x' } };
}
const rwf = { minor: 126_000, currency: 'RWF' };

describe('Stripe', () => {
  const it1 = (key = 'pyo_1-1') => ({ key, token: 'acct_1', amount: { minor: 9000, currency: 'USD' }, name: 'Ama', note: 'YuhShi' });
  it('looks for a transfer under the same number first, then sends with it', async () => {
    let there = false;
    const p = partnerAt((c) => (c.method === 'GET' ? { json: { data: there ? [{ id: 'tr_1', transfer_group: 'pyo_1-1' }] : [] } } : ((there = true), { json: { id: 'tr_1' } })));
    const s = stripePayouts({ secretKey: 'k' }, p.setup);
    expect(await s.send(it1())).toEqual({ ref: 'stripe:tr_1', status: 'sent' });
    expect(await s.send(it1())).toEqual({ ref: 'stripe:tr_1', status: 'sent' });
    const sent = p.calls.filter((c) => c.method === 'POST');
    expect(sent).toHaveLength(1);
    expect(sent[0]!.headers['idempotency-key']).toBe('pyo_1-1');
  });
  it('too little in the balance is told apart from a refusal, wrong keys and no answer', async () => {
    const say = (a: ReturnType<Parameters<typeof partnerAt>[0]>) => stripePayouts({ secretKey: 'k' }, partnerAt((c) => (c.method === 'GET' ? { json: { data: [] } } : a)).setup).send(it1());
    expect(await say({ status: 400, json: { error: { code: 'balance_insufficient' } } })).toMatchObject({ status: 'failed', why: 'funds' });
    expect(await say({ status: 400, json: { error: { code: 'account_invalid' } } })).toMatchObject({ status: 'failed', why: 'refused' });
    await expect(say({ status: 401 })).rejects.toThrow('keys');
    await expect(say('silent')).rejects.toThrow('no answer');
  });
  it('someone in Stripe’s own country gets the ordinary agreement', async () => {
    const p = partnerAt((c) => (c.body.includes('recipient') ? { status: 400 } : { json: { id: 'acct_9' } }));
    expect(await stripePayouts({ secretKey: 'k' }, p.setup).openAccount({ userId: 'usr_1', country: 'US', email: 'a@example.com' })).toBe('acct_9');
    expect(p.calls).toHaveLength(2);
  });
});

describe('Flutterwave', () => {
  const send = (p: ReturnType<typeof partnerAt>) => flutterwavePayouts({ secretKey: 'k' }, { ...p.setup, mobile: {} }).send({ key: 'pyo_1-1', token: '{"id":77,"branch":"KGL1"}', amount: rwf, name: 'Ama', note: 'YuhShi' });
  it('sends to the kept details with their branch, by our own number', async () => {
    const p = partnerAt(() => ({ json: { data: { id: 5, status: 'NEW' } } }));
    expect(await send(p)).toEqual({ ref: 'flutterwave:5', status: 'pending' });
    expect(JSON.parse(p.calls[0]!.body)).toMatchObject({ beneficiary: 77, destination_branch_code: 'KGL1', amount: 126_000, reference: 'pyo_1-1' });
  });
  it('refused because it is there already: that one counts', async () => {
    const p = partnerAt((c) => (c.method === 'POST' ? { status: 400, json: { message: 'Payout with this ref already exists' } } : { json: { data: [{ id: 5, reference: 'pyo_1-1', status: 'SUCCESSFUL' }] } }));
    expect(await send(p)).toEqual({ ref: 'flutterwave:5', status: 'sent' });
  });
  it('no answer and nothing found is unknown, never a no', async () => {
    await expect(send(partnerAt((c) => (c.method === 'POST' ? 'silent' : { json: { data: [] } })))).rejects.toThrow('no answer');
    expect(await send(partnerAt((c) => (c.method === 'POST' ? { status: 400, json: { message: 'Insufficient balance' } } : { json: { data: [] } })))).toMatchObject({ status: 'failed', why: 'funds' });
    expect(await send(partnerAt((c) => (c.method === 'POST' ? { status: 400, json: { message: 'Please enable IP Whitelisting' } } : { json: { data: [] } })))).toMatchObject({ status: 'failed', why: 'refused' });
  });
  it('a failure at the bank is about the details', async () => {
    const f = flutterwavePayouts({ secretKey: 'k' }, { ...partnerAt(() => ({ json: { data: { id: 5, status: 'FAILED', complete_message: 'DISBURSE FAILED: Invalid account' } } })).setup, mobile: {} });
    expect(await f.payoutStatus('flutterwave:5')).toMatchObject({ status: 'failed', why: 'details' });
  });
});
