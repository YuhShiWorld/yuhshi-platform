/**
 * @yuhshi/brand: the official logo, emblem and wordmark (Master Blueprint 16.15) and the rules that pick
 * one for each place and size. Code names the place (a surface), never a file. Import a drawing with
 * `@yuhshi/brand/svg/<kind>-<variant>` so an app downloads only the logos it shows.
 */
import { aspects } from './aspects';
import { forSurface, MIN_LOGO_WIDTH_PX, SMALL_EMBLEM_MAX_PX, type Kind, type Options, type Surface, type Theme, type Variant } from './rules';

export * from './rules';
export { aspects };

export type LogoName = keyof typeof aspects;

/**
 * The logo for a place at a given height, with its exact width. A full logo narrower than 96 px becomes
 * the emblem; 24 px and below becomes the small emblem (logo-files.md).
 */
export function logoAt(surface: Surface, theme: Theme, heightPx: number, opts: Options = {}): { name: LogoName; kind: Kind; variant: Variant; width: number; height: number } {
  const first = forSurface(surface, theme, Math.round(heightPx * aspects[`logo-${theme}` as LogoName]), opts);
  let kind = first.kind;
  if (kind === 'logo' && heightPx * aspects[`logo-${first.variant}` as LogoName] < MIN_LOGO_WIDTH_PX) kind = 'emblem';
  if (heightPx <= SMALL_EMBLEM_MAX_PX && kind !== 'wordmark') kind = 'emblem-small';
  const name = `${kind}-${first.variant}` as LogoName;
  return { name, kind, variant: first.variant, width: Math.round(heightPx * aspects[name] * 10) / 10, height: heightPx };
}

/**
 * Clear space around a full logo, in pixels, from its height: 0.84 x cap height (logo-files.md). The cap
 * height of the wordmark is about 0.405 of the full logo's height, so the clear space is about a third of it.
 */
export function clearSpace(logoHeightPx: number): number {
  return Math.round(logoHeightPx * 0.405 * 0.84);
}
