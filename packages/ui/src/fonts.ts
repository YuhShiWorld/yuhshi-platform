import { Platform } from 'react-native';
import { fontFamily, type Weight } from '@yuhshi/tokens';

/**
 * Figtree font family names as registered by @expo-google-fonts/figtree.
 * Native platforms need one family per weight; web uses the CSS stack with fontWeight.
 * Phones draw other scripts with their own fonts; on the web YuhShi's own Noto comes from `@yuhshi/fonts` (Font Blueprint §15.4).
 */
export const figtreeFamilies: Record<Weight, string> = {
  400: 'Figtree_400Regular',
  500: 'Figtree_500Medium',
  600: 'Figtree_600SemiBold',
  700: 'Figtree_700Bold',
  800: 'Figtree_800ExtraBold',
};

/**
 * On the web the family is a CSS stack: Figtree, then the font of the reader's own language (`--yh-font-own`, set by the
 * app, so a Han sign is drawn the way their country writes it), then every other Noto, and at last the device's own sans-serif.
 */
const WEB_FALLBACK = `var(--yh-font-own, "Noto Sans"), ${fontFamily.primary.slice(1).filter((f) => f.startsWith('Noto')).map((f) => `"${f}"`).join(', ')}, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;

export function fontFamilyFor(weight: Weight): string {
  return Platform.OS === 'web' ? `${figtreeFamilies[weight]}, ${WEB_FALLBACK}` : figtreeFamilies[weight];
}
