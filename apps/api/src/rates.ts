/**
 * The one shared source of exchange rates (claude/build-split-m1-m5.md, M5 part 1; registers/billing.v1.json rates).
 * Prices are always US cents (L2). What a person sees and pays is that price in the currency of the country on their
 * account, at the payment partners' own rate, so what the button says is what is charged. Without a fresh rate the price
 * is shown and charged in US dollars, never guessed.
 *
 *   const m = await localMoney(ctx.db, ctx.now(), country);   // { currency: 'NGN', rate: 1520.4 }
 *   inLocal(999, m)                                           // 15200 naira, in the currency's smallest unit
 */
import type { Db } from '@yuhshi/db';
import { currencyFor } from '@yuhshi/registers';
import { billing as B, DOLLARS, type LocalMoney } from '@yuhshi/registers/billing';
import type { AppContext } from './server';
import { payingIn, payingOutIn, payPartner } from './pay-partners';

export { DOLLARS, inLocal, type LocalMoney } from '@yuhshi/registers/billing';

const HOUR = 3_600_000;
const currencyOf = (country: string): string | null => {
  try {
    return currencyFor(country);
  } catch {
    return null;
  }
};

/** Their country has its own money, but there is no rate for it young enough: prices are in dollars, and that is said. */
export const dollarsOnly = (country: string | null, m: LocalMoney): boolean => m.currency === 'USD' && !!country && !['USD', null].includes(currencyOf(country));

/** The money someone from this country pays in, and what one US dollar is in it now. */
export async function localMoney(db: Db, now: Date, country: string | null): Promise<LocalMoney> {
  const currency = country ? currencyOf(country) : null;
  if (!currency || currency === 'USD') return DOLLARS;
  const r = (await db.query<{ rate: number }>('SELECT rate FROM fx_rates WHERE currency = $1 AND at > $2', [currency, new Date(now.getTime() - B.rates.goodForHours * HOUR).toISOString()]))[0];
  return r ? { currency, rate: Number(r.rate) } : DOLLARS;
}

/**
 * Twice a day: asks each connected partner for the currencies of the countries where it takes payments. The first partner
 * of a country answers for it; the next fills what it doesn't know. A rate that jumps too far while the last one is still
 * good is not believed: the last one stays until it is too old, and then the new one counts.
 */
export async function refreshRates(ctx: AppContext): Promise<{ kept: number; doubted: string[]; failed: string[] }> {
  const p = { db: ctx.db, vault: ctx.vault, environment: ctx.environment, fetch: ctx.fetch, siteOrigin: ctx.siteOrigin };
  const now = ctx.now();
  const rows = await ctx.db.query<{ countries: string[] }>('SELECT countries FROM connections WHERE environment = $1 AND last_test_ok = true', [ctx.environment]);
  const wanted = new Map<string, string[]>();
  for (const country of [...new Set(rows.flatMap((r) => r.countries))].sort()) {
    const currency = currencyOf(country);
    if (!currency || currency === 'USD') continue;
    // People are paid in their own money too, so the partners that pay out are asked as well.
    const partners = [...new Set([...(await payingIn(p, country)), ...(await payingOutIn(p, country))])];
    if (partners.length) wanted.set(currency, [...new Set([...(wanted.get(currency) ?? []), ...partners])]);
  }
  const was = new Map((await ctx.db.query<{ currency: string; rate: number; at: string | Date }>('SELECT currency, rate, at FROM fx_rates')).map((r) => [r.currency, r]));
  // Asked less often than the clock looks, so a restart or a partner that was down is caught up within the hour.
  for (const [c, r] of was) if (now.getTime() - new Date(r.at).getTime() < B.rates.askEveryHours * HOUR) wanted.delete(c);
  const out = { kept: 0, doubted: [] as string[], failed: [] as string[] };
  while (wanted.size) {
    const partnerId = [...wanted.values()][0]![0]!;
    const asks = [...wanted].filter(([, ids]) => ids.includes(partnerId)).map(([c]) => c);
    let got = new Map<string, number>();
    try {
      got = (await (await payPartner(p, partnerId))?.rates?.(asks)) ?? got;
    } catch {
      out.failed.push(partnerId);
    }
    for (const c of asks) {
      const rate = got.get(c);
      if (rate === undefined) {
        const rest = wanted.get(c)!.filter((x) => x !== partnerId);
        if (rest.length) wanted.set(c, rest);
        else wanted.delete(c);
        continue;
      }
      wanted.delete(c);
      const before = was.get(c);
      const good = before && now.getTime() - new Date(before.at).getTime() < B.rates.goodForHours * HOUR;
      if (good && Math.abs(rate / Number(before.rate) - 1) > B.rates.doubtShare) {
        out.doubted.push(c);
        continue;
      }
      await ctx.db.query('INSERT INTO fx_rates (currency, rate, source, at) VALUES ($1, $2, $3, $4) ON CONFLICT (currency) DO UPDATE SET rate = $2, source = $3, at = $4', [c, rate, partnerId, now.toISOString()]);
      out.kept += 1;
    }
  }
  return out;
}
