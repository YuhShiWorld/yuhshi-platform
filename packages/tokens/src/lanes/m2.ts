/** Shared part values of build session M2 (YuhDrop, calls and the editor), joined into `parts` (rule 14). Only session M2 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself. */
export const m2Parts = {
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
} as const;
