/**
 * Prices shown anywhere in the money the person pays in, the same as the checkout will say (registers/billing.v1.json
 * rates): give it US cents, get the words. In US dollars until the rate is known, offline, and where there is none.
 *
 *   const price = useLocalPrice();
 *   price(1999)   // "₦30,404"
 */
import { useEffect, useState } from 'react';
import { formatMoney } from '@yuhshi/registers';
import { DOLLARS, inLocal, type LocalMoney } from '@yuhshi/registers/billing';
import type { Api } from './api';
import { useApp } from './context';
import { price as asPrice } from './text-breaks';

const KEEP = 60 * 60_000;
/** One answer for a signed-in person and their country, shared by every price on every screen. */
let kept: { api: Api; country: string | null; at: number; money: Promise<LocalMoney | null>; is: LocalMoney } | null = null;

export function useLocalPrice(): (usdCents: number) => string {
  const { w, session, country } = useApp();
  const mine = kept?.api === session.api && kept.country === country ? kept : null;
  const [money, setMoney] = useState<LocalMoney>(mine?.is ?? DOLLARS);
  useEffect(() => {
    if (kept?.api !== session.api || kept.country !== country || Date.now() - kept.at > KEEP) {
      const k = { api: session.api, country, at: Date.now(), is: DOLLARS, money: session.api.get<LocalMoney>('/v1/pay/rate').then((r) => (r.ok ? { currency: r.data.currency, rate: r.data.rate } : null)) };
      kept = k;
      void k.money.then((m) => {
        if (m) k.is = m;
        // No answer: asked again the next time a price is shown.
        else if (kept === k) kept = null;
      });
    }
    let on = true;
    void kept.money.then((m) => on && setMoney(m ?? DOLLARS));
    return () => {
      on = false;
    };
  }, [session, country]);
  return (cents) => asPrice(formatMoney(inLocal(cents, money), money.currency, w.lang as never));
}
