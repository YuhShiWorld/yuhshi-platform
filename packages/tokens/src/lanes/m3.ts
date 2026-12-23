/** Shared part values of build session M3 (YuhMarket, YuhStore and YuhWork), joined into `parts` (rule 14). Only session M3 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself. */
export const m3Parts = {
  /**
   * YuhMarket (approved preview, 2026-12-09): cards with a coloured picture `thumb` high and the category at its foot, 2
   * across on phones, 3 and then 4 as the page widens; an item's preview `view` high (`viewWide` from `wideFrom`), zoomed
   * `zoom` times; and one colour for each group, dark enough for white words at any size (4.5:1).
   */
  market: {
    gap: 12, thumb: 108, thumbRadius: 12, cardPadding: 10, threeFrom: 480, fourFrom: 640, oneBelow: 260,
    view: 260, viewWide: 340, wideFrom: 560, zoom: 1.8, wave: 70, waveBar: 4, waveBars: 40, thumbSmall: 72,
    colors: { books: '#7A4FD6', 'music-audio': '#147E71', 'art-photos': '#C2477A', video: '#B4541A', templates: '#3567C9', design: '#5141D7', software: '#2E6F5E', culture: '#9A5B14', courses: '#6B4BC4', apps: '#24615A' },
  },
} as const;
