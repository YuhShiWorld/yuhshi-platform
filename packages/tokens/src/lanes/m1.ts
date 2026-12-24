/** Shared part values of build session M1 (YuhChat and talking), joined into `parts` (rule 14). Only session M1 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself. */
export const m1Parts = {
  /** YuhChat (owner approved, 2026-12-23): bubbles, and the YuhYarn's small picture (9:16) a reply sits under. */
  chat: {
    bubbleRadius: 18, bubbleShare: '80%', bubbleInline: 14, bubbleBlock: 9, gap: 8, face: 40, header: 60,
    picture: { width: 78, height: 128, radius: 12 }, sticker: 60, flag: 46, mediaMax: 260,
  },
  /**
   * Replying to a YuhYarn: the dim over the picture, the 8 quick reactions (4 in a row, 60-point touch area), how a
   * reaction flies up with its Orbit spark, the note with Undo, and the Ask sticker.
   */
  yarnReply: {
    dim: 0.62, tile: 60, sticker: 54, flag: 46, flagRing: 2, columns: 4, gapRow: 14, gapColumn: 8, inline: 26, /* screens shorter than this show them in one row */ oneRowBelow: 640,
    fly: { size: 58, rise: 420, ms: 1250, swell: 1.25, spark: 20 },
    note: { bottom: 76, minHeight: 44 },
    ask: { inline: '11%', top: '36%', topOnText: '58%', topSmall: '46%', topOnTextSmall: '71%', radius: 22, option: 46, optionRadius: 14 },
  },
  /** Message signs, "the bridge" (owner approved, 2026-12-23): sizes, and the quiet times each sign moves in. */
  signs: { bridge: 30, sheet: 44, spark: 14, bell: 16, tab: 14, ring: 48, face: 32, faceSmall: 28, changeMs: 200, breatheMs: 1400, sparkMs: 2400, turnMs: 1600 },
  /** Permissions (owner approved, 2026-12-08): the icon tiles in the Fusion colours, the blocked card over a call, and the word beside a browser's own question. */
  permission: { tile: 52, tileRow: 36, radius: 16, radiusRow: 12, icon: 24, iconRow: 20, card: { bottom: 176, maxWidth: 440 }, beside: { from: 768, start: 380, top: 24, width: 400, arrow: 12 }, dot: 8 },
  /**
   * The YuhShi emblem as a profile picture (owner, 2026-12-24: "a little bigger to fill in without crop"): its share of
   * the circle's width, and how far it moves down (of its height) so its own shape, not its box, sits in the middle.
   * Above 0.9 the wings would come within a hair of the edge.
   */
  emblemFace: { share: 0.84, drop: 0.12 },
  /** YuhLive Support (owner approved, 2026-12-24): the small line for each change in a chat, and the ring while someone is found. */
  liveSupport: { lineShare: '92%', icon: 16, ring: 3, ringOut: 5, dot: 8, header: 60, littleBelow: { width: 320, height: 520 } },
} as const;
