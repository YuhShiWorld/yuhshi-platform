import type { Money } from '@yuhshi/contracts';

/**
 * Payments through a licensed partner (Master Blueprint L4, G2, G3). A payment counts only when
 * the partner confirms it; YuhShi never treats a request as paid.
 */
export type PaymentStatus = 'requires-action' | 'processing' | 'succeeded' | 'failed' | 'refunded';

export interface PaymentIntent {
  ref: string;
  amount: Money;
  status: PaymentStatus;
  /** Where the person finishes paying (card page, mobile money prompt). */
  next?: { kind: 'redirect'; url: string } | { kind: 'prompt-sent' };
}

export interface PaymentsProvider {
  readonly name: string;
  createIntent(input: { idempotencyKey: string; amount: Money; description: string; country: string; returnUrl: string }): Promise<PaymentIntent>;
  getIntent(ref: string): Promise<PaymentIntent>;
  refund(input: { idempotencyKey: string; ref: string; amount: Money }): Promise<{ ref: string; status: 'pending' | 'succeeded' | 'failed' }>;
}

/** Test partner: idempotent by key; the test decides when a payment succeeds. */
export class TestPaymentsProvider implements PaymentsProvider {
  readonly name = 'test';
  private intents = new Map<string, PaymentIntent>();
  private byKey = new Map<string, string>();
  private n = 0;
  /** What was given back of each payment, by the refund's own key, so a repeat gives nothing twice. */
  private backs = new Map<string, Map<string, number>>();
  async createIntent(input: { idempotencyKey: string; amount: Money; description: string; country: string; returnUrl: string }): Promise<PaymentIntent> {
    const known = this.byKey.get(input.idempotencyKey);
    if (known) return this.intents.get(known)!;
    const intent: PaymentIntent = { ref: `pay-${++this.n}`, amount: input.amount, status: 'requires-action', next: { kind: 'redirect', url: `https://pay.test/${this.n}` } };
    this.intents.set(intent.ref, intent);
    this.byKey.set(input.idempotencyKey, intent.ref);
    return intent;
  }
  async getIntent(ref: string): Promise<PaymentIntent> {
    const intent = this.intents.get(ref);
    if (!intent) throw new Error('unknown payment');
    return intent;
  }
  async refund(input: { idempotencyKey: string; ref: string; amount: Money }) {
    const intent = await this.getIntent(input.ref);
    const back = this.backs.get(input.ref) ?? new Map<string, number>();
    if (back.has(input.idempotencyKey)) return { ref: `ref-${input.idempotencyKey}`, status: 'succeeded' as const };
    const given = [...back.values()].reduce((n, x) => n + x, 0);
    if (intent.status !== 'succeeded' || input.amount.currency !== intent.amount.currency || given + input.amount.minor > intent.amount.minor) return { ref: `ref-${input.idempotencyKey}`, status: 'failed' as const };
    this.backs.set(input.ref, back.set(input.idempotencyKey, input.amount.minor));
    // A payment is refunded once all of it is back; a part leaves the rest paid.
    if (given + input.amount.minor === intent.amount.minor) intent.status = 'refunded';
    return { ref: `ref-${input.idempotencyKey}`, status: 'succeeded' as const };
  }
  /** How much of a payment was given back, for tests. */
  refunded(ref: string): number {
    return [...(this.backs.get(ref)?.values() ?? [])].reduce((n, x) => n + x, 0);
  }
  succeed(ref: string) {
    this.intents.get(ref)!.status = 'succeeded';
  }
}
