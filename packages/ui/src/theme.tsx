import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AccessibilityInfo, I18nManager, Platform, useColorScheme } from 'react-native';
import { cinemaFor, darkTheme, highContrastThemes, lightTheme, parts, type CinemaColors, type ColorTheme } from '@yuhshi/tokens';

export type { CinemaColors };

export type ThemePreference = 'system' | 'light' | 'dark';

export interface YuhshiTheme {
  colors: ColorTheme;
  scheme: 'light' | 'dark';
  /** Stronger words, lines and edges (Settings › Display, or the device's own setting). */
  contrast?: boolean;
  /** More room between letters, words and lines, for easier reading. */
  roomy?: boolean;
  /** Right-to-left reading direction (Arabic, Hebrew, Urdu…): mirrored icons and layout. */
  rtl: boolean;
  /** The reader's language, so menus sort A–Z the way its readers expect (rule "menu-order"). */
  lang: string;
  /** The words of the menu search every long chooser gets (rule "menu-order"), in the reader's language. */
  menuWords?: { search: string; empty: (query: string) => string; pinned?: string; pin?: string; unpin?: string; hardToFind?: string; onHardToFind?: (where: string, query: string) => void };
  /** The words of the eye that shows and hides private details (rule "show-hide"), in the reader's language. */
  hideWords?: { show: string; hide: string; hidden: string };
  /** The words above what a button still needs (rule "before-sending"). */
  needWords?: { error: string; attention: string; warning: string; seen: string; go: string };
  /** The person's own pins in long menus (up to 3 a menu), kept by the app. */
  menuPins?: { of: (menu: string) => readonly string[]; set: (menu: string, values: string[]) => void };
}

const ThemeContext = createContext<YuhshiTheme>({ colors: lightTheme, scheme: 'light', rtl: false, lang: 'en' });

export function resolveScheme(preference: ThemePreference, system: string | null | undefined): 'light' | 'dark' {
  if (preference !== 'system') return preference;
  return system === 'dark' ? 'dark' : 'light';
}

export interface ThemeProviderProps {
  /** Follows the device by default; users can force light or dark in settings. */
  preference?: ThemePreference;
  contrast?: 'auto' | 'on' | 'off';
  roomy?: boolean;
  /** The reading direction of the chosen language. Defaults to the platform's (I18nManager on phones). */
  direction?: 'ltr' | 'rtl';
  /** The reader's language (menus sort by its rules). */
  lang?: string;
  menuWords?: { search: string; empty: (query: string) => string; pinned?: string; pin?: string; unpin?: string; hardToFind?: string; onHardToFind?: (where: string, query: string) => void };
  hideWords?: YuhshiTheme['hideWords'];
  needWords?: YuhshiTheme['needWords'];
  menuPins?: YuhshiTheme['menuPins'];
  children: ReactNode;
}

/** The device's own wish for more contrast: the browser's or phone's setting, followed as it changes. */
function useDeviceContrast(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (Platform.OS === 'web') {
      const q = typeof window !== 'undefined' ? window.matchMedia?.('(prefers-contrast: more)') : undefined;
      if (!q) return;
      const read = () => setOn(q.matches);
      read();
      q.addEventListener?.('change', read);
      return () => q.removeEventListener?.('change', read);
    }
    const info = AccessibilityInfo as unknown as { isHighTextContrastEnabled?: () => Promise<boolean>; isDarkerSystemColorsEnabled?: () => Promise<boolean> };
    void (Platform.OS === 'ios' ? info.isDarkerSystemColorsEnabled?.() : info.isHighTextContrastEnabled?.())?.then(setOn, () => undefined);
  }, []);
  return on;
}

export function ThemeProvider({ preference = 'system', contrast = 'auto', roomy = false, direction, lang = 'en', menuWords, hideWords, needWords, menuPins, children }: ThemeProviderProps) {
  const system = useColorScheme();
  const scheme = resolveScheme(preference, system);
  const rtl = direction ? direction === 'rtl' : I18nManager.isRTL;
  const device = useDeviceContrast();
  const high = contrast === 'on' || (contrast === 'auto' && device);
  const value = useMemo<YuhshiTheme>(
    () => ({ scheme, rtl, lang, menuWords, hideWords, needWords, menuPins, contrast: high, roomy, colors: high ? highContrastThemes[scheme] : scheme === 'dark' ? darkTheme : lightTheme }),
    [scheme, high, roomy, rtl, lang, menuWords, hideWords, needWords, menuPins],
  );
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): YuhshiTheme {
  return useContext(ThemeContext);
}

/** Viewing colours (video, its controls and the end of a set) for the person's theme. */
export function useCinema(): CinemaColors {
  return cinemaFor(useContext(ThemeContext).scheme);
}

/**
 * On the video itself (owner, 2026-12-03: "everything being solid white except for the bottom bar"): the controls,
 * names and words drawn over a playing video are white on dark scrims in both themes, like the picture they sit on.
 * Sheets, panels and screens around the video keep the person's theme.
 */
export function OnVideo({ children }: { children: ReactNode }) {
  const outer = useContext(ThemeContext);
  const value = useMemo<YuhshiTheme>(() => ({ scheme: 'dark', rtl: outer.rtl, lang: outer.lang, menuWords: outer.menuWords, hideWords: outer.hideWords, needWords: outer.needWords, menuPins: outer.menuPins, colors: darkTheme }), [outer]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

/**
 * How bright the picture under on-video icons and words is (NEW UPDATE, owner 2026-12-18): icons and labels over a
 * video are plain bold white with no background, and their shadow grows over a bright picture. The player says so
 * with `BrightPicture`; everything drawn on the video reads `useOnVideoShadow`.
 */
const BrightContext = createContext(false);
export function BrightPicture({ bright, children }: { bright: boolean; children: ReactNode }) {
  return <BrightContext.Provider value={bright}>{children}</BrightContext.Provider>;
}
export function useBrightPicture(): boolean {
  return useContext(BrightContext);
}
/** The shadow for a plain white icon (`icon`) and for plain white words (`text`) over the current picture. */
export function useOnVideoShadow(): { icon: object; text: object } {
  const bright = useContext(BrightContext);
  return useMemo(
    () => ({
      icon:
        Platform.OS === 'web'
          ? ({ filter: bright ? parts.rail.iconShadowStrong : parts.rail.iconShadow } as object)
          : { shadowColor: '#17192A', shadowOpacity: bright ? 0.9 : 0.65, shadowRadius: bright ? 6 : 3, shadowOffset: { width: 0, height: 1 } },
      text: bright ? parts.rail.textShadowStrong : parts.rail.textShadow,
    }),
    [bright],
  );
}
