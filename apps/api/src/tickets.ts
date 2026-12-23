/**
 * Places in something that happens live are one kind of thing in the checkout (`ticket`), with one price source, but
 * more than one session sells them: YuhExplore's sessions (`exs_…`) and YuhEvents' tickets. Each says which ids are its
 * own; everything else about paying is the checkout's.
 *
 *   sellTickets('exs_', { price: async (ctx, id, buyerId) => …, paid: async ({ tx, order }) => … });
 */
import { onPaid, onPrice, priceSource, type PaidHandler, type PriceSource } from './entitlements';

const sellers = new Map<string, { price: PriceSource; paid: PaidHandler }>();
let open = false;
const sellerOf = (id: string) => [...sellers].find(([prefix]) => id.startsWith(prefix))?.[1];

/** Safe to call again (a second server in one process). Where something else already sells tickets, it stays with that. */
export function sellTickets(prefix: string, seller: { price: PriceSource; paid: PaidHandler }): void {
  sellers.set(prefix, seller);
  if (open || priceSource('ticket')) return;
  open = true;
  onPrice('ticket', async (ctx, id, buyerId) => (await sellerOf(id)?.price(ctx, id, buyerId)) ?? { refuse: 'This can’t be bought yet.', code: 'notOpenYet' });
  onPaid('ticket', async (e) => {
    const s = sellerOf(e.order.id);
    if (!s) throw new Error(`Nobody sells ${e.order.id}`);
    await s.paid(e);
  });
}
