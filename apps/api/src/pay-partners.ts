/**
 * Payments through the real partners (L4, L18, G2; registers/coverage.v1.json). For each country: the partners for local
 * ways to pay first, then cards, only those switched on there after a passing test. One that can't start a payment is
 * passed over for the next. A payment's reference carries its partner's name, so it is always asked of, taken by and
 * given back at the partner that has the money, whatever is switched on later.
 */
import { NoPartner, creds, switchedOn, type PartnerContext } from './partners';
import { paymentPartner, type PayFetch, type PaymentPartner, type PaymentsProvider } from '@yuhshi/providers';
import { connectors } from '@yuhshi/registers/partners';

export const PAY_PARTNERS = ['stripe', 'flutterwave', 'dlocal', 'razorpay'] as const;
/** Partners that promise the same refund, asked twice with one key, is only ever given once. */
const SAFE_REPEATS = new Set<string>(['stripe', 'razorpay']);

export async function payPartner(p: PartnerContext, id: string): Promise<PaymentPartner | null> {
  if (!(PAY_PARTNERS as readonly string[]).includes(id)) return null;
  const keys = await creds(p, id);
  return keys ? paymentPartner(id, keys, { fetch: p.fetch as PayFetch, environment: p.environment, noticeUrl: `${connectors.webhookBase}/${id}` }) : null;
}
/** The partners that take payments in a country, in the order they are tried. */
export async function payingIn(p: PartnerContext, country: string): Promise<string[]> {
  const all = [...(await switchedOn(p, 'local-payment-methods', country)), ...(await switchedOn(p, 'card-payments', country))];
  return [...new Set(all)].filter((id) => (PAY_PARTNERS as readonly string[]).includes(id));
}

export function partnerPayments(p: PartnerContext): PaymentsProvider {
  const of = async (ref: string): Promise<PaymentPartner> => {
    const id = ref.split(':')[0]!;
    const partner = await payPartner(p, id);
    if (!partner) throw new Error(`${id}: this partner’s keys are missing`);
    return partner;
  };
  return {
    name: 'partners',
    async createIntent(input) {
      let last: unknown = null;
      for (const id of input.country ? await payingIn(p, input.country) : []) {
        const partner = await payPartner(p, id);
        if (!partner) continue;
        try {
          return await partner.createIntent(input);
        } catch (err) {
          // Nobody has seen a page of this partner's, so nothing can be paid there: the next one gets a chance.
          last = err;
        }
      }
      throw last ?? new NoPartner(input.country || null);
    },
    getIntent: async (ref) => (await of(ref)).getIntent(ref),
    take: async (i) => (await of(i.ref)).take(i),
    refund: async (i) => (await of(i.ref)).refund(i),
    refundStatus: async (ref) => (await of(ref)).refundStatus(ref),
    repeatsRefundsSafely: (ref) => SAFE_REPEATS.has(ref.split(':')[0]!),
  };
}
