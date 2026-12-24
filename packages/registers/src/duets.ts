// YuhDuet (registers/duets.v1.json; Master Blueprint L23): the rules, and where the two pictures sit.
import register from '../../../registers/duets.v1.json';

export const duets = register;
export type DuetLayout = 'beside' | 'stacked';
export type Box = { x: number; y: number; w: number; h: number };

/** From this shape a first video is wide: it is shown whole, one above the other. */
const WIDE = 1.15;
export const layoutsFor = (aspect: number): DuetLayout[] => (aspect >= WIDE ? ['stacked'] : ['beside', 'stacked']);

/** The finished picture's size and both people's places in it: always the same size, the first video on the left or on top. */
export function duetFrame(aspect: number, layout: DuetLayout): { width: number; height: number; first: Box; you: Box } {
  const L = register.layouts;
  const beside = layout === 'beside' && aspect < WIDE;
  const { width, height } = aspect >= WIDE ? L.wide : beside ? L.beside : L.stacked;
  const w = beside ? width / 2 : width;
  const h = beside ? height : height / 2;
  return { width, height, first: { x: 0, y: 0, w, h }, you: { x: beside ? w : 0, y: beside ? 0 : h, w, h } };
}

/** The part of a picture that fills a box without stretching it. */
export function cover(vw: number, vh: number, box: { w: number; h: number }): Box {
  const k = Math.max(box.w / vw, box.h / vh);
  const w = box.w / k;
  const h = box.h / k;
  return { x: (vw - w) / 2, y: (vh - h) / 2, w, h };
}
