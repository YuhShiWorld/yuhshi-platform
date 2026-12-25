/** Shared part values of build session M5 (plans, money and the Console), joined into `parts` (rule 14). Only session M5 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself. */
export const m5Parts = {
  /**
   * YuhBusiness (approved boards, 2026-12-08): the business's square mark; tiles 2 across on phones and 4 from `fourFrom`,
   * 1 where a phone is very narrow or the text very large; each tile's icon on its own soft square.
   */
  business: { mark: 60, markRadius: 16, icon: 44, iconRadius: 14, gap: 12, tilePadding: 12, fourFrom: 640, oneBelow: 280 },
  /**
   * YuhAds (approved boards, 2026-12-08): the "Ad" mark, dark in both themes so it reads on any picture; a search ad's
   * square picture; a finished step's and a check's washes; a choice's card line; how wide the drawing of a place gets; the shade behind a sponsored YuhGlint's words, so they read on a bright picture; the campaign list turns into a table from `tableFrom`; a check's round mark.
   */
  ads: { mark: '#17192A', markText: '#FFFFFF', markRadius: 6, markLine: 'rgba(255, 255, 255, 0.35)', square: 72, squareRadius: 12, tableFrom: 640, check: 26, doneWash: 'rgba(22, 163, 74, 0.08)', wrongWash: 'rgba(220, 38, 38, 0.1)', pickLine: 2, previewMax: 420, glintPreview: 260, footShade: 'linear-gradient(0deg, rgba(14, 15, 23, 0.82) 0%, rgba(14, 15, 23, 0.6) 65%, rgba(14, 15, 23, 0) 100%)', footTint: 'rgba(14, 15, 23, 0.5)', seenMs: 1000, breakWaitMs: 1500, lookMs: 500 },
  /**
   * YuhCampaign (approved boards, 2026-12-08): tabs with a line under the chosen one; the business's place on a brief's
   * card; cards 2 and 3 across from these widths; what is to post turns into a table from `tableFrom`; a video to look at.
   */
  campaign: { tabLine: 2, brand: 70, mark: 36, gap: 12, twoFrom: 560, threeFrom: 860, tableFrom: 520, still: 200, stillWide: 320, say: 0.86 },
  /**
   * YuhInsights (approved boards, 2026-12-08): the chart's height, the widest a bar gets, its rounded top, the gap between
   * bars, how much the other bars step back while one is read; the two charts side by side from `twoFrom`; the reports as
   * a table from `tableFrom`; a point of a survey's 1 to 5.
   */
  insights: { chart: 160, barMax: 24, barRadius: 4, barGap: 2, back: 0.4, track: 10, twoFrom: 640, tableFrom: 560, point: 48 },
  /** Talent and testing: a picture of what people try, side by side until it is tapped, then as wide as the card; and as small ones while it is written. */
  talent: { picture: 130, pictureMax: 260, thumb: 120 },
} as const;
