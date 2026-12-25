import type { Money } from '@yuhshi/contracts';
import type { BankClaim, ClaimAnswer, ClaimDoor } from './bank-claims';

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
export class PartnerRefused extends Error {
  /** The partner's own word for why ("balance_insufficient"), when it gave one. */
  code: string | null = null;
}

export type RefundStatus = 'pending' | 'succeeded' | 'failed';

/** A way to pay a person asked to keep, as the partner describes it: enough to recognise it, never enough to use it. */
export interface SavedWay {
  /** The partner's own key to it. Kept sealed, and of no use to anyone without YuhShi's partner keys. */
  token: string;
  /** "Visa", "Mastercard"; null when the partner doesn't say. */
  brand: string | null;
  last4: string | null;
  /** "2028-04", the last month it works. */
  expires: string | null;
}

export interface PaymentsProvider {
  readonly name: string;
  /**
   * `hold`: where the way of paying allows it, the partner first only holds the money (`authorised`); then `take` takes
   * what was really given, once, and lets the rest go. Ways of paying that can't hold (mobile money) answer `succeeded`.
   */
  createIntent(input: { idempotencyKey: string; amount: Money; description: string; country: string; returnUrl: string; hold?: boolean; buyer?: { name: string; email: string }; /** The person asked to keep this way to pay: only with a partner that can. */ save?: boolean }): Promise<PaymentIntent>;
  /** Whether a way to pay can be kept in this country, so nobody is offered what can't be done. */
  canSave(country: string): Promise<boolean>;
  /** The way that paid a payment made with `save`; null when it turned out to be one that can't be kept. */
  savedFrom(ref: string): Promise<SavedWay | null>;
  /**
   * Charges a kept way, without its owner there. 'failed' is a certain no (declined, expired, the bank wants its owner to
   * confirm). An error leaves it unknown: the same key asked again never charges twice.
   */
  chargeSaved(input: { idempotencyKey: string; partner: string; token: string; amount: Money; description: string; country: string; hold?: boolean; buyer: { name: string; email: string } }): Promise<PaymentIntent>;
  /** Forgets a kept way at the partner too, where the partner can. */
  forgetSaved(partner: string, token: string): Promise<void>;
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
  /** Payments a buyer's bank asked back. */
  readonly claims: ClaimDoor;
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
  /** Kept ways, for tests: whether they can be kept, what charging one answers, and which were forgotten. */
  savesWays = true;
  savedCharge: 'succeeded' | 'failed' | 'processing' | 'no-answer' = 'succeeded';
  readonly charged: Array<{ key: string; token: string; amount: Money }> = [];
  readonly forgotten: string[] = [];
  async canSave(): Promise<boolean> {
    return this.savesWays;
  }
  async savedFrom(ref: string): Promise<SavedWay | null> {
    return this.savesWays ? { token: `way-${ref}`, brand: 'Visa', last4: '4242', expires: '2030-04' } : null;
  }
  async chargeSaved(input: { idempotencyKey: string; token: string; amount: Money; hold?: boolean }): Promise<PaymentIntent> {
    if (this.savedCharge === 'no-answer') throw new Error('no answer');
    const ref = `saved-${input.idempotencyKey}`;
    const before = this.intents.get(ref);
    if (before) return before;
    this.charged.push({ key: input.idempotencyKey, token: input.token, amount: input.amount });
    const intent: PaymentIntent = { ref, amount: input.amount, status: this.savedCharge === 'succeeded' && input.hold && this.canHold ? 'authorised' : this.savedCharge };
    if (input.hold && this.canHold) this.holds.add(ref);
    this.intents.set(ref, intent);
    return intent;
  }
  async forgetSaved(_partner: string, token: string): Promise<void> {
    this.forgotten.push(token);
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
  /** What banks asked back, for tests, and what YuhShi said to them. */
  readonly bank = new Map<string, BankClaim>();
  readonly answers: ClaimAnswer[] = [];
  readonly accepted: string[] = [];
  readonly claims: ClaimDoor = {
    get: async (ref) => this.bank.get(ref) ?? null,
    since: async () => [...this.bank.values()],
    answer: async (a) => {
      this.answers.push(a);
      this.bank.set(a.ref, { ...this.bank.get(a.ref)!, state: 'waiting' });
    },
    accept: async (ref) => {
      this.accepted.push(ref);
      this.bank.set(ref, { ...this.bank.get(ref)!, state: 'lost' });
      return true;
    },
  };
  /** How much of a payment was given back, for tests. */
  refunded(ref: string): number {
    return [...(this.backs.get(ref)?.values() ?? [])].reduce((n, x) => n + x, 0);
  }
  succeed(ref: string) {
    this.intents.get(ref)!.status = this.holds.has(ref) && !this.taken.has(ref) ? 'authorised' : 'succeeded';
  }
}
