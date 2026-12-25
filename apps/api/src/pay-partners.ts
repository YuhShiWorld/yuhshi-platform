/**
 * Payments through the real partners (L4, L18, G2; registers/coverage.v1.json). For each country: the partners for local
 * ways to pay first, then cards, only those switched on there after a passing test. One that can't start a payment is
 * passed over for the next. A payment's reference carries its partner's name, so it is always asked of, taken by and
 * given back at the partner that has the money, whatever is switched on later.
 */
import { NoPartner, creds, switchedOn, type PartnerContext } from './partners';
import { flutterwavePayouts, paymentPartner, stripePayouts, type PayFetch, type PaymentPartner, type PaymentsProvider, type PayoutPartner } from '@yuhshi/providers';
import { billing as B } from '@yuhshi/registers/billing';
import { connectors } from '@yuhshi/registers/partners';

export const PAY_PARTNERS = ['stripe', 'flutterwave', 'dlocal', 'razorpay'] as const;
/** Partners whose page can keep a way to pay for later. */
const SAVES = new Set<string>(['stripe', 'flutterwave']);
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

export const PAYOUT_PARTNERS = B.payouts.partners;
/** The partners that pay people out in a country, in the order they are used (registers/billing.v1.json payouts). */
export const payingOutIn = async (p: PartnerContext, country: string): Promise<string[]> => (await switchedOn(p, 'payouts', country)).filter((id) => PAYOUT_PARTNERS.includes(id));
export async function payoutPartner(p: PartnerContext, id: string): Promise<PayoutPartner | null> {
  const keys = PAYOUT_PARTNERS.includes(id) ? await creds(p, id) : null;
  if (!keys) return null;
  const setup = { fetch: p.fetch as PayFetch, environment: p.environment, noticeUrl: `${connectors.webhookBase}/${id}` };
  return id === 'stripe' ? stripePayouts({ secretKey: keys.secretKey! }, setup) : flutterwavePayouts({ secretKey: keys.secretKey! }, { ...setup, mobile: B.payouts.mobile });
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
        if (input.save && !SAVES.has(id)) continue;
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
    canSave: async (country) => !!country && (await payingIn(p, country)).some((id) => SAVES.has(id)),
    savedFrom: async (ref) => (await of(ref)).savedFrom(ref),
    chargeSaved: async (i) => (await of(`${i.partner}:`)).chargeSaved(i),
    forgetSaved: async (partner, token) => (await of(`${partner}:`)).forgetSaved(partner, token),
    refund: async (i) => (await of(i.ref)).refund(i),
    refundStatus: async (ref) => (await of(ref)).refundStatus(ref),
    repeatsRefundsSafely: (ref) => SAFE_REPEATS.has(ref.split(':')[0]!),
    claims: {
      get: async (ref) => (await of(ref)).claims.get(ref),
      // One partner that doesn't answer never hides what the others say.
      async since(from) {
        const out = await Promise.all(PAY_PARTNERS.map(async (id) => (await payPartner(p, id))?.claims.since(from) ?? []).map((x) => x.catch(() => [])));
        return out.flat();
      },
      answer: async (a) => (await of(a.ref)).claims.answer(a),
      accept: async (ref) => (await of(ref)).claims.accept(ref),
    },
  };
}
