/** Shared part values of build session M5 (plans, money and the Console), joined into `parts` (rule 14). Only session M5 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself. */
export const m5Parts = {
  /**
   * YuhBusiness (approved boards, 2026-12-08): the business's square mark; tiles 2 across on phones and 4 from `fourFrom`,
   * 1 where a phone is very narrow or the text very large; each tile's icon on its own soft square.
   */
  business: { mark: 60, markRadius: 16, icon: 44, iconRadius: 14, gap: 12, tilePadding: 12, fourFrom: 640, oneBelow: 280 },
  /**
   * YuhAds (approved boards, 2026-12-08): the "Ad" mark, dark in both themes so it reads on any picture; a search ad's
   * square picture; the campaign list turns into a table from `tableFrom`; a check's round mark.
   */
  ads: { mark: '#17192A', markText: '#FFFFFF', markRadius: 6, markLine: 'rgba(255, 255, 255, 0.35)', square: 72, squareRadius: 12, tableFrom: 640, check: 26, seenMs: 1000, lookMs: 500 },
} as const;
