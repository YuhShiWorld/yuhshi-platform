import type { Money } from '@yuhshi/contracts';

/**
 * Payments through a licensed partner (Master Blueprint L4, G2, G3). A payment counts only when
 * the partner confirms it; YuhShi never treats a request as paid.
 */
export type PaymentStatus = 'requires-action' | 'processing' | 'authorised' | 'succeeded' | 'failed' | 'refunded';

export interface PaymentIntent {
  ref: string;
  amount: Money;
  status: PaymentStatus;
  /** Where the person finishes paying (card page, mobile money prompt). */
  next?: { kind: 'redirect'; url: string } | { kind: 'prompt-sent' };
}

/** The partner said no, for certain: nothing was made or moved. Any other error leaves it unknown. */
export class PartnerRefused extends Error {}

export type RefundStatus = 'pending' | 'succeeded' | 'failed';

export interface PaymentsProvider {
  readonly name: string;
  /**
   * `hold`: where the way of paying allows it, the partner first only holds the money (`authorised`); then `take` takes
   * what was really given, once, and lets the rest go. Ways of paying that can't hold (mobile money) answer `succeeded`.
   */
  createIntent(input: { idempotencyKey: string; amount: Money; description: string; country: string; returnUrl: string; hold?: boolean; buyer?: { name: string; email: string } }): Promise<PaymentIntent>;
  /** Takes held money, up to what is held; nothing (0) lets it all go. */
  take(input: { idempotencyKey: string; ref: string; amount: Money }): Promise<{ status: 'pending' | 'succeeded' | 'failed' }>;
  getIntent(ref: string): Promise<PaymentIntent>;
  refund(input: { idempotencyKey: string; ref: string; amount: Money }): Promise<{ ref: string; status: RefundStatus }>;
  /** How a refund that was still on its way stands now. */
  refundStatus(refundRef: string): Promise<RefundStatus>;
  /**
   * Whether asking for the same refund twice (the same key) can never give the money back twice. Where a partner doesn't
   * promise that, YuhShi asks once, and a person looks if no answer came.
   */
  repeatsRefundsSafely(paymentRef: string): boolean;
}

/** Test partner: idempotent by key; the test decides when a payment succeeds. */
export class TestPaymentsProvider implements PaymentsProvider {
  readonly name = 'test';
  private intents = new Map<string, PaymentIntent>();
  private byKey = new Map<string, string>();
  private n = 0;
  /** What was given back of each payment, by the refund's own key, so a repeat gives nothing twice. */
  private backs = new Map<string, Map<string, number>>();
  /** Off: a way of paying that can't hold money, like mobile money. */
  canHold = true;
  /** What `take` answers next, for tests. */
  takes: 'pending' | 'succeeded' | 'failed' = 'succeeded';
  private holds = new Set<string>();
  private taken = new Map<string, number>();
  async createIntent(input: { idempotencyKey: string; amount: Money; description: string; country: string; returnUrl: string; hold?: boolean }): Promise<PaymentIntent> {
    const known = this.byKey.get(input.idempotencyKey);
    if (known) return this.intents.get(known)!;
    const intent: PaymentIntent = { ref: `pay-${++this.n}`, amount: input.amount, status: 'requires-action', next: { kind: 'redirect', url: `https://pay.test/${this.n}` } };
    this.intents.set(intent.ref, intent);
    this.byKey.set(input.idempotencyKey, intent.ref);
    if (input.hold && this.canHold) this.holds.add(intent.ref);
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
    return { ref: `ref-${input.idempotencyKey}`, status: this.refunds };
  }
  async take(input: { idempotencyKey: string; ref: string; amount: Money }) {
    const intent = await this.getIntent(input.ref);
    if (this.taken.has(input.ref)) return { status: 'succeeded' as const };
    if (intent.status !== 'authorised' || input.amount.minor > intent.amount.minor) return { status: 'failed' as const };
    if (this.takes === 'succeeded') {
      this.taken.set(input.ref, input.amount.minor);
      intent.status = input.amount.minor ? 'succeeded' : 'refunded';
    }
    return { status: this.takes };
  }
  /** How much held money was taken, for tests; null while none was. */
  took(ref: string): number | null {
    return this.taken.get(ref) ?? null;
  }
  /** What `refund` and `refundStatus` answer, and whether a repeat is safe, for tests. */
  refunds: RefundStatus = 'succeeded';
  safeRepeats = true;
  async refundStatus(): Promise<RefundStatus> {
    return this.refunds;
  }
  repeatsRefundsSafely(): boolean {
    return this.safeRepeats;
  }
  /** How much of a payment was given back, for tests. */
  refunded(ref: string): number {
    return [...(this.backs.get(ref)?.values() ?? [])].reduce((n, x) => n + x, 0);
  }
  succeed(ref: string) {
    this.intents.get(ref)!.status = this.holds.has(ref) && !this.taken.has(ref) ? 'authorised' : 'succeeded';
  }
}
