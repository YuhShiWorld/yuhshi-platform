/** Shared part values of build session M4 (YuhLearn and YuhExplore), joined into `parts` (rule 14). Only session M4 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself. */
export const m4Parts = {
  /**
   * YuhLearn: a lesson or course in a list is a picture at 16:9 (`thumb` wide) beside its words, stacked where room is
   * short (`stackBelow`); the lesson's player keeps the video's shape up to `playerShare` of the window's height.
   * Plain numbers on the 4-point grid: this file is read before `space` and `radius` exist.
   */
  learn: { thumb: 144, thumbRadius: 12, stackBelow: 300, playerShare: 0.56, playerMin: 180, progress: 4 },
} as const;
