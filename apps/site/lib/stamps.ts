/** Stamps on yuhshi.com: the passport's own five inks (parts.passportPage), as CSS variables a page sets once. */
import { parts } from '@yuhshi/tokens';
import { placeStampSvg } from '@yuhshi/registers/passport';
import { iconSvg, type IconName } from '@yuhshi/icons';

const P = parts.passportPage;
export const STAMP_INKS = P.inks.light.map((_, i) => `var(--ink-${i})`);
export const STAMP_FONT = 'var(--font-figtree), sans-serif';
export const stampOf = (code: string) => ({ __html: placeStampSvg({ code, kind: 'cultural-exchange', inks: STAMP_INKS, size: 104, font: STAMP_FONT }) });
/** Both themes' values; home.module.css says which one stands where. Paper is paper in the dark too. */
export const passportVars = Object.fromEntries([
  ...P.inks.light.map((c, i) => [`--ink-light-${i}`, c]),
  ...P.inks.dark.map((c, i) => [`--ink-dark-${i}`, c]),
  ['--night', P.night.dark.ground],
  ['--night-dot', P.map.dark.dot],
]) as React.CSSProperties;
/** An icon beside words that say the same: a screen reader passes it by. */
export const quietIcon = (name: IconName) => ({ __html: iconSvg(name).replace(/role="img" aria-label="[^"]*"/, 'aria-hidden="true"').replace(/<title>.*?<\/title>/, '') });
