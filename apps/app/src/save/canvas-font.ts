/**
 * A canvas font in YuhShi's own type. The app loads Figtree under one family name per weight (Figtree_600SemiBold…),
 * so asking a canvas for "Figtree" found nothing and saved videos and pictures fell back to the device's own font
 * (found 2026-12-22). This asks for the loaded face by its real name, at its own weight so nothing is faux-bolded; where
 * it is not loaded the old list still applies.
 */
const FIG: Record<number, string> = { 400: 'Figtree_400Regular', 500: 'Figtree_500Medium', 600: 'Figtree_600SemiBold', 700: 'Figtree_700Bold' };
export function canvasFont(weight: number | string, px: number): string {
  const rest = 'Figtree, "Noto Sans", "Noto Sans Arabic", sans-serif';
  const face = FIG[Number(weight)];
  try {
    if (face && typeof document !== 'undefined' && document.fonts?.check(`${px}px ${face}`)) return `normal ${px}px ${face}, ${rest}`;
  } catch {
    // An old browser without the fonts list: the plain list below.
  }
  return `${weight} ${px}px ${rest}`;
}
