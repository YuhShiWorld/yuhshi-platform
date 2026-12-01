import { describe, expect, it } from 'vitest';
import { TestAgeCheckProvider, TestPaymentsProvider, TestTextMessageProvider } from '../src/index';

describe('provider layer test partners', () => {
  it('age checks return only an outcome, pending until the partner decides', async () => {
    const p = new TestAgeCheckProvider();
    const s = await p.start({ checkId: 'agc_1', method: 'face-estimate-on-device', returnUrl: 'https://yuhshi.com' });
    expect(s.next.kind).toBe('on-device');
    expect(await p.outcome(s.ref)).toBe('pending');
    p.set(s.ref, 'adult');
    expect(await p.outcome(s.ref)).toBe('adult');
    expect(await p.outcome('unknown')).toBe('failed');
  });
  it('payments are idempotent by key and count only once confirmed', async () => {
    const p = new TestPaymentsProvider();
    const input = { idempotencyKey: 'op_1', amount: { minor: 799, currency: 'USD' }, description: 'Yuhshi Plus', country: 'NG', returnUrl: 'https://yuhshi.com' };
    const a = await p.createIntent(input);
    const b = await p.createIntent(input);
    expect(b.ref).toBe(a.ref);
    expect(a.status).toBe('requires-action');
    expect((await p.refund({ idempotencyKey: 'r1', ref: a.ref, amount: a.amount })).status).toBe('failed');
    p.succeed(a.ref);
    expect((await p.refund({ idempotencyKey: 'r2', ref: a.ref, amount: a.amount })).status).toBe('succeeded');
  });
  it('text messages stay short and carry a purpose', async () => {
    const p = new TestTextMessageProvider();
    await p.send({ to: '+237600000000', text: 'Your phrase of the day.', purpose: 'basic-phone-alert' });
    expect(p.sent).toHaveLength(1);
    await expect(p.send({ to: '+237600000000', text: 'x'.repeat(460), purpose: 'basic-phone-reply' })).rejects.toThrow();
  });
});
