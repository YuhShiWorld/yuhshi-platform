/** Shared part values of build session M2 (YuhDrop, calls and the editor), joined into `parts` (rule 14). Only session M2 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself. */
export const m2Parts = {
  /** The maintenance page (registers/maintenance.v1.json): the bridge's width, the page's, and one calm crossing. */
  maintenance: { art: 320, width: 480, crossMs: 5000 },
  /**
   * Text on pictures and videos (open build list B11): the colour dots under the picture (a 44-point touch area round
   * each), the chosen dot's ring, the bin's size at the picture's foot, and the height of the emoji and sticker panel.
   */
  textOnPicture: {
    dot: 26,
    dotHit: 36,
    dotRing: 2,
    pickerHeight: 340,
    guide: 1,
    chosenEdge: 1.5,
  },
  /**
   * YuhShi Day in YuhStudio (Master Blueprint L37, the Day's "studio" part): the Day frame and the Day stickers, as
   * shares of the picture's shorter side so they look the same on every size. The frame sits outside the mark's places
   * (`mark.signature.insetOf*`), and its globe and words break the line at the top and foot, where the mark never goes.
   */
  dayStudio: {
    inset: 0.022,
    line: 0.011,
    corner: 0.045,
    globe: 0.13,
    words: 0.026,
    wordsPad: 0.6,
    tile: 76,
    tileBasis: 140,
    tileGap: 8,
  },
} as const;
