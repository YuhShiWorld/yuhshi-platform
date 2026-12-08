import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { I18nManager, useColorScheme } from 'react-native';
import { cinemaFor, darkTheme, lightTheme, type CinemaColors, type ColorTheme } from '@yuhshi/tokens';

export type { CinemaColors };

export type ThemePreference = 'system' | 'light' | 'dark';

export interface YuhshiTheme {
  colors: ColorTheme;
  scheme: 'light' | 'dark';
  /** Right-to-left reading direction (Arabic, Hebrew, Urdu…): mirrored icons and layout. */
  rtl: boolean;
}

const ThemeContext = createContext<YuhshiTheme>({ colors: lightTheme, scheme: 'light', rtl: false });

export function resolveScheme(preference: ThemePreference, system: string | null | undefined): 'light' | 'dark' {
  if (preference !== 'system') return preference;
  return system === 'dark' ? 'dark' : 'light';
}

export interface ThemeProviderProps {
  /** Follows the device by default; users can force light or dark in settings. */
  preference?: ThemePreference;
  /** The reading direction of the chosen language. Defaults to the platform's (I18nManager on phones). */
  direction?: 'ltr' | 'rtl';
  children: ReactNode;
}

export function ThemeProvider({ preference = 'system', direction, children }: ThemeProviderProps) {
  const system = useColorScheme();
  const scheme = resolveScheme(preference, system);
  const rtl = direction ? direction === 'rtl' : I18nManager.isRTL;
  const value = useMemo<YuhshiTheme>(
    () => ({ scheme, rtl, colors: scheme === 'dark' ? darkTheme : lightTheme }),
    [scheme, rtl],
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
  const value = useMemo<YuhshiTheme>(() => ({ scheme: 'dark', rtl: outer.rtl, colors: darkTheme }), [outer.rtl]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}
