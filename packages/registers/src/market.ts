// YuhMarket categories, sale ways, previews and watermarks (owner, 2026-12-08 and 2026-12-09). Its own entry point so
// the app's first download stays small: market screens load it when they open.
import { creatorShares } from '@yuhshi/contracts';
import marketRegister from '../../../registers/market.v1.json';

export const market = marketRegister;
export type MarketGroup = (typeof marketRegister.groups)[number];
export type MarketCategory = MarketGroup['categories'][number];
export type PreviewKind = keyof typeof marketRegister.previews.byKind;
export type PreviewAction = 'view' | 'zoom' | 'download' | 'play';

/** Every category, in tab order. */
export function marketCategories(): MarketCategory[] {
  return marketRegister.groups.flatMap((g) => g.categories);
}

/** One category by id, with its group; throws for an id that is not in the register. */
export function marketCategory(id: string): { group: MarketGroup; category: MarketCategory } {
  for (const group of marketRegister.groups) {
    const category = group.categories.find((c) => c.id === id);
    if (category) return { group, category };
  }
  throw new Error(`Unknown YuhMarket category: ${id}`);
}

/**
 * Whether a preview shows the YuhShi mark with the author's @username (owner, 2026-12-09). Paid and free items are
 * always clean. A preview not paid for is clean at normal size and marked on zoom or download; audio carries its
 * spoken tag whenever it plays.
 */
export function previewMarked(opts: { kind: PreviewKind; action: PreviewAction; paid: boolean; free: boolean }): boolean {
  if (opts.paid || opts.free) return false;
  const markOn: readonly string[] = marketRegister.previews.byKind[opts.kind].markOn;
  return markOn.includes(opts.action);
}

/** Where a search for something sold elsewhere should lead, or null when YuhMarket sells it. */
export function elsewhereFor(what: string): string | null {
  return marketRegister.elsewhere.find((e) => e.what === what.toLowerCase())?.goesTo ?? null;
}

export type SaleWay = 'once' | 'personal' | 'commercial' | 'extended' | 'monthly';
/** What each way of selling costs, in US dollar cents. An item is free, or has at least one price. */
export type Prices = { free?: true } & Partial<Record<SaleWay, number>>;
export const SALE_WAYS: readonly SaleWay[] = ['once', 'personal', 'commercial', 'extended', 'monthly'];

/** The order kind a way of selling makes (registers/orders.v1.json). */
export function orderKindOf(way: SaleWay): 'file' | 'licence' | 'subscription' {
  return way === 'once' ? 'file' : way === 'monthly' ? 'subscription' : 'licence';
}

/** The ways a category may be sold, in the register's order. */
export function waysFor(categoryId: string): SaleWay[] {
  const kinds = marketCategory(categoryId).category.kinds as readonly string[];
  return SALE_WAYS.filter((w) => kinds.includes(orderKindOf(w)));
}

export type PriceProblem = 'none' | 'way' | 'low' | 'high' | 'order' | 'both';
/** What is wrong with an item's prices, or null: allowed ways only, within the limits, wider licences never cheaper. */
export function priceProblem(categoryId: string, prices: Prices): PriceProblem | null {
  const P = marketRegister.listing.price;
  const set = SALE_WAYS.filter((w) => prices[w] !== undefined);
  if (prices.free) return set.length ? 'both' : null;
  if (!set.length) return 'none';
  const allowed = waysFor(categoryId);
  for (const w of set) {
    const c = prices[w]!;
    if (!allowed.includes(w)) return 'way';
    if (!Number.isInteger(c) || c < P.minCents) return 'low';
    if (c > P.maxCents) return 'high';
  }
  const ladder = (['personal', 'commercial', 'extended'] as const).map((w) => prices[w]).filter((c): c is number => c !== undefined);
  return ladder.some((c, i) => i > 0 && c < ladder[i - 1]!) ? 'order' : null;
}

/** The lowest price, for the card; null when it is free. */
export function fromPrice(prices: Prices): number | null {
  const all = SALE_WAYS.map((w) => prices[w]).filter((c): c is number => c !== undefined);
  return prices.free || !all.length ? null : Math.min(...all);
}

/** What the one checkout is asked for: the item and the way it is bought, `lst_…:commercial`. */
export const saleId = (listingId: string, way: SaleWay): string => `${listingId}:${way}`;
export function readSaleId(id: string): { listingId: string; way: SaleWay } | null {
  const [listingId, way, more] = id.split(':');
  return listingId && way && more === undefined && (SALE_WAYS as readonly string[]).includes(way) ? { listingId, way: way as SaleWay } : null;
}

/** What the seller keeps of a price, by how it is sold (creatorShares, never more than 90%). The server decides; the app shows the same sum. */
export function keptOf(amount: number, way: SaleWay): number {
  return Math.floor(amount * creatorShares.market[marketRegister.keeps[orderKindOf(way)] as 'digitalFiles' | 'monthlyPacks']);
}

/** Endings a category's files may have. */
export function fileTypesFor(categoryId: string): readonly string[] {
  return marketRegister.files.types[marketCategory(categoryId).category.preview as PreviewKind];
}
