// Test stand-ins for Expo modules that only make sense on a device or in a real browser.
export const StatusBar = () => null;
export function useFonts(): [boolean, Error | null] {
  return [true, null];
}
export const Figtree_400Regular = 1;
export const Figtree_500Medium = 2;
export const Figtree_600SemiBold = 3;
export const Figtree_700Bold = 4;
