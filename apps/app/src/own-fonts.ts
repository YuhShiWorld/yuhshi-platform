/**
 * YuhShi's own Noto for the scripts a person reads (Font Blueprint; @yuhshi/fonts), on the web only: phones draw other
 * scripts with their own fonts. The browser fetches just the pieces a screen shows and keeps them for good.
 */
import { fontFor, fontStyles, lightFontStyles } from '@yuhshi/fonts';

/** `reads`: the language YuhShi is in first, then the ones the person says they understand. */
export function loadOwnFonts(reads: readonly string[], light: boolean): void {
  if (typeof document === 'undefined' || !document.head) return;
  const own = reads[0] ? fontFor(reads[0]) : null;
  if (own) document.documentElement.style.setProperty('--yh-font-own', `"${own}"`);
  else document.documentElement.style.removeProperty('--yh-font-own');
  for (const href of light ? lightFontStyles(reads) : fontStyles(reads)) {
    if (document.head.querySelector(`link[href="${href}"]`)) continue;
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    document.head.append(link);
  }
}
