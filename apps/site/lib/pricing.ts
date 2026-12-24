import { liveHoursFor, type PriceBand } from '@yuhshi/contracts';
import { currencyFor, formatMoney, href, placeByCode } from '@yuhshi/registers';
import { DOLLARS, inLocal, type LocalMoney } from '@yuhshi/registers/billing';
import { publicFetch } from './addresses';

/**
 * The price pages (yuhshi.com/pricing): every price from the contracts at the price level of the reader's country, in the
 * money they would pay in, worked out the way the checkout does. Without a country, or a fresh rate, it is in US dollars.
 */
export type Prices = {
  country: string | null;
  band: PriceBand;
  currency: string;
  /** Their own money has no fresh rate, so prices are in dollars, as they would be at the checkout. */
  dollars: boolean;
  say: (cents: number) => string;
  hours: (tier: Parameters<typeof liveHoursFor>[0]) => number;
  /** The same page, or another of the price pages, with the country kept. */
  to: (pageId: string) => string;
};

export async function pricesFor(lang: string, asked: string | undefined): Promise<Prices> {
  const place = asked && /^[A-Za-z]{2}$/.test(asked) ? placeByCode(asked.toUpperCase()) : undefined;
  const country = place?.code ?? null;
  const band = (place?.priceBand ?? 'A') as PriceBand;
  const m: LocalMoney = (country ? (await publicFetch<LocalMoney>(`/v1/public/money/${country}`))?.data : null) ?? DOLLARS;
  return {
    country,
    band,
    currency: m.currency,
    dollars: !!country && m.currency === 'USD' && currencyFor(country) !== 'USD',
    say: (cents) => formatMoney(inLocal(cents, m), m.currency, lang),
    hours: (tier) => liveHoursFor(tier, band),
    to: (id) => `${href(id, lang)}${country ? `?country=${country.toLowerCase()}` : ''}`,
  };
}

/** How much less a year costs than twelve months, rounded down so it is never too much. */
export const yearSaves = (month: number, year: number) => Math.floor((1 - year / (12 * month)) * 100) / 100;
