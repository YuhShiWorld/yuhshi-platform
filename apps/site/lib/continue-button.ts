/**
 * The official "Continue with YuhShi" button (registers/continue.v1.json button): one style sheet that companies link
 * from yuhshi.com/brand/continue-with-yuhshi.css, made only from YuhShi's own values (@yuhshi/tokens), so the button is
 * the same everywhere. The test writes it and fails when the file in public/ has drifted.
 */
import { control, darkTheme, fontFamily, lightTheme, space } from '@yuhshi/tokens';

export function continueButtonCss(): string {
  const font = fontFamily.primary.map((f) => (f.includes(' ') ? `"${f}"` : f)).join(', ');
  return `/* Continue with YuhShi: the official button. Do not change it; see https://yuhshi.com/developers/button */
.continue-with-yuhshi {
  position: relative; box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; gap: ${space.sm}px;
  min-height: ${control.height}px; padding: ${space.xs}px ${control.buttonPaddingInline}px; border-radius: ${control.radius}px;
  font: 600 16px/1.25 ${font}; text-decoration: none; cursor: pointer; max-width: 100%; text-align: center;
  color: ${lightTheme.text.primary}; background: ${lightTheme.background.card}; border: ${control.borderWidth}px solid ${lightTheme.border.default};
}
.continue-with-yuhshi img { width: 20px; height: 20px; flex: none; }
.continue-with-yuhshi .dark-emblem { display: none; }
.continue-with-yuhshi:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
.continue-with-yuhshi.full { display: flex; width: 100%; }
.continue-with-yuhshi.round { width: ${control.height}px; padding: 0; border-radius: 50%; }
.continue-with-yuhshi.round span { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.continue-with-yuhshi.dark { color: ${darkTheme.text.primary}; background: ${darkTheme.background.card}; border-color: ${darkTheme.border.default}; }
.continue-with-yuhshi.dark .light-emblem { display: none; }
.continue-with-yuhshi.dark .dark-emblem { display: inline; }
@media (prefers-color-scheme: dark) {
  .continue-with-yuhshi.auto { color: ${darkTheme.text.primary}; background: ${darkTheme.background.card}; border-color: ${darkTheme.border.default}; }
  .continue-with-yuhshi.auto .light-emblem { display: none; }
  .continue-with-yuhshi.auto .dark-emblem { display: inline; }
}
`;
}

/** The words on the button in each language YuhShi has words for. */
export const buttonWords: Record<string, string> = { en: 'Continue with YuhShi', ar: 'المتابعة باستخدام YuhShi' };

/** The HTML a company pastes in, for a full-width or round button in light, dark or the device's own theme. */
/** `base`: where the emblems come from; the button page itself uses its own site, companies use yuhshi.com. */
export function buttonHtml(o: { href: string; theme: 'light' | 'dark' | 'auto'; shape: 'full' | 'round' | 'inline'; lang?: string; base?: string }): string {
  const base = o.base ?? 'https://yuhshi.com';
  const words = buttonWords[o.lang ?? 'en'] ?? buttonWords.en!;
  const cls = ['continue-with-yuhshi', o.theme, o.shape === 'inline' ? '' : o.shape].filter(Boolean).join(' ');
  return `<a class="${cls}" href="${o.href}"${o.lang && o.lang !== 'en' ? ` lang="${o.lang}" dir="${o.lang === 'ar' ? 'rtl' : 'ltr'}"` : ''}><img class="light-emblem" src="${base}/brand/yuhshi-emblem-light.svg" alt=""><img class="dark-emblem" src="${base}/brand/yuhshi-emblem-dark.svg" alt=""><span>${words}</span></a>`;
}
