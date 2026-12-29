/**
 * YuhMarket, YuhStore and YuhWork at the one checkout (../entitlements.ts, session M5): what an item, an app or a stage
 * of work costs this buyer, and what happens once it is paid. Prices are worked out here and never taken from
 * the app; the item is given in the payment's own transaction, or not at all.
 */
import type { Db } from '@yuhshi/db';
import { ecosystemPrices, isId } from '@yuhshi/contracts';
import { readSaleId, shareOf, type SaleWay } from '@yuhshi/registers/market';
import type { PayKind } from '@yuhshi/registers/billing';
import { teamItem } from '@yuhshi/registers/store';
import { CantGive, onPaid, onPrice, type PaidOrder } from '../entitlements';
import { fulfilSale, listingOf, salePrice } from '../modules/market';
import { appOf, appSalePrice, fulfilApp } from '../modules/store';
import { fulfilStage, stagePrice } from '../modules/work';
import { orgById } from '../orgs';
import { askPrice, fulfilAsk } from './licences';
import type { AppContext } from '../server';
import { givePlaces, placesPrice } from '../store/team';

/** The payment's own transaction as this module's database: what is given is kept together with the payment. */
const within = (ctx: AppContext, tx: Db): AppContext => ({ ...ctx, db: { ...tx, transaction: (fn) => fn(tx) } });

onPrice('listing', async (ctx, id, buyerId) => {
  // A licence of its own, at the price its maker named (licences.ts).
  if (isId(id, 'licenceAsk')) {
    const p = await askPrice(ctx.db, id, buyerId, ctx.now());
    return p ? { title: p.title, option: 'Licence of its own', amountMinor: p.amount, sellerId: p.sellerId, sellerShare: shareOf('commercial') } : { refuse: 'This licence can’t be bought any more.', why: 'gone' };
  }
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

/** What renews runs until the day the checkout worked out, time already paid for included, at every renewal alike. */
const paid = (ctx: AppContext, tx: Db, o: PaidOrder) => ({ ctx: within(ctx, tx), buy: { userId: o.userId, amount: o.amountMinor, currency: o.currency, paymentRef: o.orderId, sellerGets: o.sellerMinor, until: o.until ?? null } });
onPaid('listing', async ({ ctx, tx, order }) => {
  if (isId(order.id, 'licenceAsk')) {
    // It ran out, or the item went, in the last second: the money goes back by itself.
    if (!(await askPrice(tx, order.id, order.userId, ctx.now(), true))) throw new CantGive('This licence can no longer be bought.', 'gone');
    await fulfilAsk(tx, ctx.now(), { askId: order.id, holderId: order.userId, amount: order.amountMinor, currency: order.currency, paymentRef: order.orderId, sellerGets: order.sellerMinor });
    return;
  }
  const sale = readSaleId(order.id);
  // Taken off sale in the last second: the money goes back by itself.
  const l = sale && (await listingOf(tx, sale.listingId));
  if (!sale || !l?.live || l.only_licence || l.taken_down_at || l.state === 'removed') throw new CantGive('This item was taken off sale just before you paid.');
  const p = paid(ctx, tx, order);
  await fulfilSale(p.ctx, { ...p.buy, listingId: sale.listingId, way: sale.way });
});

const APP_SHARE = (100 - ecosystemPrices.dev.appSales.sharePercent) / 100;
onPrice('app', async (ctx, id, buyerId) => {
  const team = teamItem(id);
  const p = await appSalePrice(ctx.db, team?.appId ?? id, buyerId);
  if (!p) return { refuse: 'This app can’t be bought right now.' };
  // Places for the people of a business: one payment for all of them (../store/team.ts).
  if (team) {
    const t = await placesPrice(ctx, team, buyerId);
    if ('refuse' in t) return t;
    return { title: `${p.title}, ${t.org.name}`, option: team.n === 1 ? '1 place' : `${team.n} places`, amountMinor: p.amount * team.n, sellerId: p.sellerId, sellerShare: APP_SHARE, ...(p.renews ? { renews: true } : {}) };
  }
  return { title: p.title, amountMinor: p.amount, sellerId: p.sellerId, sellerShare: APP_SHARE, ...(p.renews ? { renews: true } : {}) };
});
onPaid('app', async ({ ctx, tx, order }) => {
  const team = teamItem(order.id);
  const a = await appOf(tx, team?.appId ?? order.id);
  if (!a?.live || a.off_at) throw new CantGive('This app was switched off just before you paid.');
  const p = paid(ctx, tx, order);
  if (team) {
    const org = await orgById(tx, team.orgId);
    if (!org || org.owner_id !== order.userId) throw new CantGive('The business changed just before you paid.');
    await givePlaces(p.ctx.db, order.paidAt, a, team, p.buy);
    return;
  }
  await fulfilApp(p.ctx, { ...p.buy, appId: a.id });
});

/**
 * A stage of a YuhWork quote: accepted and paid in one step, held until the buyer has looked at the delivery. Never in
 * YuhCart (`billing.cart.never`). It is sold as soon as the checkout knows the kind (registers/billing.v1.json kinds).
 */
const WORK = 'work' as PayKind;
onPrice(WORK, async (ctx, id, buyerId) => {
  const p = await stagePrice(ctx.db, id, buyerId, ctx.now());
  if (!p) return { refuse: 'This part of the work can’t be paid right now.' };
  return { title: p.title, option: p.option, amountMinor: p.amount, sellerId: p.sellerId, sellerShare: p.sellerShare };
});
onPaid(WORK, async ({ ctx, tx, order }) => {
  // The quote ran out, or it was paid twice, in the last second: the money goes back by itself.
  if (!(await stagePrice(tx, order.id, order.userId, ctx.now()))) throw new CantGive('This part of the work can no longer be paid.', 'gone');
  await fulfilStage(within(ctx, tx), { userId: order.userId, stageId: order.id, amount: order.amountMinor, currency: order.currency, paymentRef: order.orderId, sellerGets: order.sellerMinor });
});

/** Reading this file is what joins it to the checkout. Where an order's money goes after that is `onOrderMoney` (session M5, modules/pay-desk.ts). */
export function marketMoneyModule() {
  return async () => undefined;
}
