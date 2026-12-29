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
  /**
   * YuhStore (approved preview, 2026-12-08): an app's icon in a list and on its page, 2 rows across where each has
   * `cardMin`, and a colour for each kind of app under its first letters until it has an
   * icon, dark enough for white words (4.5:1).
   */
  store: {
    icon: 52, iconLarge: 76, iconRadius: 14, cardMin: 300, gap: 12, picture: 220,
    colors: { learning: '#5141D7', calls: '#147E71', business: '#3567C9', tools: '#9A5B14' },
  },
  /**
   * YuhWork (approved layout, 2026-12-08): the person's picture on a card and on the service page; cards 1 across on
   * phones, 2 from `twoFrom` and 3 from `threeFrom`; an example picture's height; how wide a message may be.
   */
  work: { avatar: 48, avatarLarge: 64, gap: 12, twoFrom: 560, threeFrom: 660, picture: 200, thumb: 108, message: 0.86 },
  /** A person's profile (rule "profiles"): how wide their newest videos start and how wide they may get; upright 3 across on a phone. */
  personPage: { upright: 96, uprightMost: 180, wide: 150, wideMost: 320 },
} as const;
