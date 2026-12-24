/** The lines of a Swap Game drawing, the same on the screen and in the picture that is sent. */
/** One line: its colour, and its points as x, y, x, y… with 0 to 1 across the paper (both ways by its width). */
export type Line = { colour: string; at: number[] };

/** One line as an SVG path at a width: a dot where the pen only touched. */
export function linePath(line: Line, width: number): string {
  const p = line.at.map((v) => Math.round(v * width * 10) / 10);
  if (p.length < 4) return `M${p[0]} ${p[1]}l0.1 0`;
  let d = `M${p[0]} ${p[1]}`;
  for (let i = 2; i < p.length; i += 2) d += `L${p[i]} ${p[i + 1]}`;
  return d;
}
