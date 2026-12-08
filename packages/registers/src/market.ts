// YuhMarket categories, sale ways, previews and watermarks (owner, 2026-12-08 and 2026-12-09). Its own entry point so
// the app's first download stays small: market screens load it when they open.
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
