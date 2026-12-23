/**
 * YuhMarket and YuhStore at the one checkout (../entitlements.ts, session M5): what an item or an app costs this buyer,
 * what happens once it is paid, and when the seller's part is ready. Prices are worked out here and never taken from
 * the app; the item is given in the payment's own transaction, or not at all.
 */
import type { Db } from '@yuhshi/db';
import { ecosystemPrices } from '@yuhshi/contracts';
import { readSaleId, shareOf, type SaleWay } from '@yuhshi/registers/market';
import { periodEnd } from '@yuhshi/registers/billing';
import { CantGive, entitlements, onPaid, onPrice, type PaidOrder } from '../entitlements';
import { fulfilSale, listingOf, salePrice } from '../modules/market';
import { appOf, appSalePrice, fulfilApp } from '../modules/store';
import type { AppContext } from '../server';
import { onOrderMoney, type OrderMoney } from './orders';

/** The payment's own transaction as this module's database: what is given is kept together with the payment. */
const within = (ctx: AppContext, tx: Db): AppContext => ({ ...ctx, db: { ...tx, transaction: (fn) => fn(tx) } });

onPrice('listing', async (ctx, id, buyerId) => {
  const sale = readSaleId(id);
  const p = sale && (await salePrice(ctx.db, sale.listingId, sale.way, buyerId));
  if (!sale || !p) return { refuse: 'This item can’t be bought right now.' };
  const l = await listingOf(ctx.db, sale.listingId);
  const picture = l?.live?.pictures[0];
  return {
    title: p.title,
    amountMinor: p.amount,
    sellerId: p.sellerId,
    sellerShare: shareOf(sale.way),
    option: WAY[sale.way],
    ...(picture ? { picture: `/v1/market/items/${sale.listingId}/pictures/${picture}?w=320` } : {}),
    ...(sale.way === 'monthly' ? { renews: true } : {}),
  };
});
/** How it is sold, said under its name at the checkout and in YuhCart. */
const WAY: Record<SaleWay, string> = { once: 'Bought once', personal: 'Personal licence', commercial: 'Commercial licence', extended: 'Extended licence', monthly: 'Monthly pack' };

const paid = (ctx: AppContext, tx: Db, o: PaidOrder, monthly: boolean) => ({ ctx: within(ctx, tx), buy: { userId: o.userId, amount: o.amountMinor, currency: o.currency, paymentRef: o.orderId, sellerGets: o.sellerMinor, until: monthly ? periodEnd(o.paidAt, 'monthly') : null } });
onPaid('listing', async ({ ctx, tx, order }) => {
  const sale = readSaleId(order.id);
  // Taken off sale in the last second: the money goes back by itself.
  const l = sale && (await listingOf(tx, sale.listingId));
  if (!sale || !l?.live || l.taken_down_at || l.state === 'removed') throw new CantGive('This item was taken off sale just before you paid.');
  const p = paid(ctx, tx, order, sale.way === 'monthly');
  await fulfilSale(p.ctx, { ...p.buy, listingId: sale.listingId, way: sale.way });
});

onPrice('app', async (ctx, id, buyerId) => {
  const p = await appSalePrice(ctx.db, id, buyerId);
  if (!p) return { refuse: 'This app can’t be bought right now.' };
  return { title: p.title, amountMinor: p.amount, sellerId: p.sellerId, sellerShare: (100 - ecosystemPrices.dev.appSales.sharePercent) / 100, ...(p.renews ? { renews: true } : {}) };
});
onPaid('app', async ({ ctx, tx, order }) => {
  const a = await appOf(tx, order.id);
  if (!a?.live || a.off_at) throw new CantGive('This app was switched off just before you paid.');
  const p = paid(ctx, tx, order, a.live.price.way === 'monthly');
  await fulfilApp(p.ctx, { ...p.buy, appId: a.id });
});

/** An order that was received makes the seller's part ready. Money going back needs the partner's refund door (M5). */
const KIND = { app: 'app', service: null } as const;
export const orderMoney: OrderMoney = {
  release: async (ctx, o) => {
    const kind = o.kind in KIND ? KIND[o.kind as keyof typeof KIND] : 'listing';
    if (!kind || !o.payment_ref) return false;
    try {
      await entitlements(ctx).creditSeller({ userId: o.seller_id, kind, id: o.payment_ref, amount: o.seller_gets, currency: o.currency });
      return true;
    } catch {
      return false;
    }
  },
  refund: async () => false,
};
/** Joins the two when the server starts (not when this file loads, so neither waits for the other). */
export function marketMoneyModule() {
  onOrderMoney(orderMoney);
  return async () => undefined;
}
