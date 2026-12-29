/** Where everyone's picture goes in a call and in a YuhDrop. */
/** Equal tiles: the number of columns that gives every picture the most room in this space (portrait 3:4 tiles). */
export function gridColumns(count: number, width: number, height: number): number {
  let best = 1;
  let bestSide = 0;
  for (let c = 1; c <= Math.max(1, count); c++) {
    const rows = Math.ceil(count / c);
    const side = Math.min(width / c, ((height / rows) * 3) / 4);
    if (side > bestSide + 0.5) {
      best = c;
      bestSide = side;
    }
  }
  return best;
}

/** The smallest a picture may be (its narrow side); below it the pictures scroll instead of shrinking. */
export const TILE_MIN = 72;

/**
 * Everyone's picture the same size: the columns that give each the most room, never taller than 3:4 and never smaller
 * than TILE_MIN across. When they can't all fit (10 people on a small phone at 200% text), they keep that size and the
 * pictures' space scrolls.
 */
export function tileLayout(count: number, width: number, height: number, gap: number) {
  let cols = gridColumns(count, width, height);
  let rows = Math.max(1, Math.ceil(count / cols));
  let w = (width - gap * (cols - 1)) / cols;
  let h = Math.min((height - gap * (rows - 1)) / rows, (w * 4) / 3);
  if (w >= TILE_MIN && h >= TILE_MIN) return { cols, w, h, scroll: false };
  cols = Math.max(1, Math.min(count, Math.floor((width + gap) / (TILE_MIN + gap))));
  rows = Math.ceil(count / cols);
  w = (width - gap * (cols - 1)) / cols;
  h = Math.max(TILE_MIN, Math.min((w * 4) / 3, (height - gap * (rows - 1)) / rows));
  return { cols, w, h, scroll: rows * h + gap * (rows - 1) > height + 1 };
}
