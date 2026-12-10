/**
 * Partner registers (L21): the founding partners, connectors and the 195-country provider directory.
 * Staff and server only, so the app never downloads them: import from '@yuhshi/registers/partners'.
 */
import partners from '../../../registers/partners.v1.json';
import connectors from '../../../registers/connectors.v1.json';
import coverage from '../../../registers/coverage.v1.json';

export { partners, connectors, coverage };

/** The chosen partner for a role in a country, primary first (owner approval D4, 2026-12-01). */
export function partnerFor(role: string, country: string): string | undefined {
  const r = partners.roles.find((x) => x.id === role);
  const list = (r && 'partners' in r ? r.partners : []) as Array<{ name: string; countries: string[]; primary: boolean }>;
  const c = country.toUpperCase();
  return (list.find((p) => p.primary && p.countries.includes(c)) ?? list.find((p) => p.countries.includes(c)))?.name;
}

export type Connector = (typeof connectors.connectors)[number];

export type CoverageSlot = keyof typeof coverage.slots;
export type SlotCoverage = { partners: string[] } | { gap: string };

/**
 * The provider directory for one country (L21 phase 2): for every slot, the partners in the order YuhShi
 * uses them, or a gap with its written reason.
 */
export function coverageFor(country: string): Record<CoverageSlot, SlotCoverage> {
  const entry = (coverage.countries as Record<string, Record<CoverageSlot, SlotCoverage>>)[country.toUpperCase()];
  if (!entry) throw new Error(`Unknown country: ${country}`);
  return entry;
}

type MethodFee = { percent: number; fixedUsdCents: number; source: string; assumed?: boolean };

/** A payment partner's published fee for a payment method, from the connectors register. */
export function paymentFee(connectorId: string, method: string): MethodFee | undefined {
  const c = connectors.connectors.find((x) => x.id === connectorId) as { fees?: Record<string, MethodFee> } | undefined;
  return c?.fees?.[method];
}

/**
 * Smallest gift payment for a method (Giving, L25): the first step in the gifts register's
 * minimumPaymentStepsUsd where the dearest partner's fee stays within the payment-cost ceiling.
 * Worked out from the partners' fees, never typed. Returns US dollars.
 */
export function giftMinimumPaymentUsd(
  method: string,
  rules: { paymentCostCeiling: number; minimumPaymentStepsUsd: number[]; paymentMethods: Record<string, { connector: string; alsoBy?: string[] }> },
): number {
  const m = rules.paymentMethods[method];
  if (!m) throw new Error(`Unknown payment method: ${method}`);
  const fees = [m.connector, ...(m.alsoBy ?? [])].map((id) => {
    const fee = paymentFee(id, method);
    if (!fee) throw new Error(`No ${method} fee for ${id} in the connectors register`);
    return fee;
  });
  for (const step of rules.minimumPaymentStepsUsd) {
    const cents = step * 100;
    if (fees.every((f) => f.percent * cents + f.fixedUsdCents <= rules.paymentCostCeiling * cents)) return step;
  }
  throw new Error(`No minimum payment step keeps ${method} within the cost ceiling`);
}

/**
 * The payment method a place pays gifts with (Giving, L25): local methods where a chosen partner offers them
 * (Nigeria, India, dLocal's places), US cards in the United States, international cards elsewhere.
 */
export function giftPaymentMethodFor(country: string | null | undefined): string {
  const c = (country ?? '').toUpperCase();
  if (c === 'US') return 'card-us';
  if (c === 'NG') return 'ng-local';
  if (c === 'IN') return 'in-local';
  const dlocal = connectors.connectors.find((x) => x.id === 'dlocal') as { countries?: string[] } | undefined;
  if (dlocal?.countries?.includes(c)) return 'dlocal-local';
  return 'card-international';
}

/**
 * What one gift costs a person, and the pack they buy when it is below their payment method's minimum
 * (owner, 2026-12-10: "the price on the button is what you'll actually be charged now"). All in US cents.
 */
export function giftOffer(eachCents: number, minimumUsd: number): { eachCents: number; pack: number; totalCents: number } {
  if (eachCents <= 0) return { eachCents: 0, pack: 1, totalCents: 0 };
  const minimum = Math.round(minimumUsd * 100);
  const pack = eachCents >= minimum ? 1 : Math.ceil(minimum / eachCents);
  return { eachCents, pack, totalCents: pack * eachCents };
}
