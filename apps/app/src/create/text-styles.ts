import { brand, themes } from '@yuhshi/tokens';
import type { TextItem } from './edits';

/** Text in the editor: three looks from the theme colours, the same on the web and on phones. */
export const TEXT_STYLES: Record<TextItem['style'], { ink: string; box: string }> = {
  light: { ink: themes.dark.text.primary, box: themes.dark.background.card },
  dark: { ink: themes.light.text.primary, box: themes.light.background.main },
  brand: { ink: brand.spirit, box: themes.light.background.main },
};
