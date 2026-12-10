import { countries } from '@yuhshi/registers';
import { coverage } from '@yuhshi/registers/partners';
import { countryName, type Connector } from './model';

/** All 247 countries and territories, sorted by English name. */
export const ALL_COUNTRIES: readonly string[] = Object.keys(coverage.countries).sort((a, b) => countryName(a).localeCompare(countryName(b), 'en'));

const excluded = new Set(Object.keys(coverage.excluded));

/** The six Founding Exchange countries (L3), offered as a one-tap choice. */
export const FOUNDING: readonly string[] = Object.entries(countries.countries as Record<string, { foundingExchange?: boolean }>)
  .filter(([, v]) => v.foundingExchange)
  .map(([k]) => k);

/** Countries a connector can be switched on in, sorted by name. */
export function coveredBy(c: Pick<Connector, 'countries'>): string[] {
  const list = c.countries === 'global' ? ALL_COUNTRIES.filter((x) => !excluded.has(x)) : c.countries;
  return [...list].sort((a, b) => countryName(a).localeCompare(countryName(b), 'en'));
}

export function namesOf(codes: readonly string[], max = 6): string {
  const names = codes.map(countryName);
  return names.length <= max ? names.join(', ') : `${names.slice(0, max).join(', ')} and ${names.length - max} more`;
}
