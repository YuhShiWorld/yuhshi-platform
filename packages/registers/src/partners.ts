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
 * The provider directory for one country (L21 phase 2): for every slot, the partners in the order Yuhshi
 * uses them, or a gap with its written reason.
 */
export function coverageFor(country: string): Record<CoverageSlot, SlotCoverage> {
  const entry = (coverage.countries as Record<string, Record<CoverageSlot, SlotCoverage>>)[country.toUpperCase()];
  if (!entry) throw new Error(`Unknown country: ${country}`);
  return entry;
}
