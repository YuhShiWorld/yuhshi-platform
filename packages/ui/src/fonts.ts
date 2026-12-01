import { Platform } from 'react-native';
import type { Weight } from '@yuhshi/tokens';

/**
 * Figtree font family names as registered by @expo-google-fonts/figtree.
 * Native platforms need one family per weight; web uses the CSS stack with fontWeight.
 * Non-Latin scripts fall back to the system's Noto fonts automatically (Font Blueprint §15.4).
 */
export const figtreeFamilies: Record<Weight, string> = {
  400: 'Figtree_400Regular',
  500: 'Figtree_500Medium',
  600: 'Figtree_600SemiBold',
  700: 'Figtree_700Bold',
  800: 'Figtree_800ExtraBold',
};

/** On the web the family is a CSS stack, so Arabic and other scripts Figtree lacks fall back to a sans-serif system font, never a serif. */
const WEB_FALLBACK = 'system-ui, -apple-system, "Segoe UI", "Noto Sans", "Noto Sans Arabic", Roboto, sans-serif';

export function fontFamilyFor(weight: Weight): string {
  return Platform.OS === 'web' ? `${figtreeFamilies[weight]}, ${WEB_FALLBACK}` : figtreeFamilies[weight];
}
