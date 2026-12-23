/**
 * Semantic color themes. Components use these roles, never raw hex values.
 * Source: Master Blueprint §15.8, §16.8–16.10.
 */
import { brand, dark, fusion, neutral, onColour, state, text, textSafe } from './color';

export type Fill = { fill: string; cardFill: string; bright: string; onFill: string; text: string };

export interface ColorTheme {
  name: 'light' | 'dark';
  /**
   * `canvas` is the page behind cards in clean mode (Hybrid Premium Layout V1, owner 2026-12-08): the soft canvas in
   * light, the main dark background in dark. `main` stays for full-bleed surfaces such as sheets and editors.
   */
  background: { main: string; secondary: string; card: string; canvas: string };
  /** Card lift: a whisper of shadow in light, none in dark (the border carries the edge). */
  elevation: { card: string };
  border: {
    /** Separators and outlines (decorative). */
    default: string;
    /** Subtle dividers. */
    subtle: string;
    /** Input and control outlines — meets 3:1 for meaningful UI boundaries. */
    control: string;
  };
  text: { primary: string; secondary: string; muted: string; link: string };
  /**
   * Each colour role (owner, 2026-12-09, white words on colour): `fill` carries any white words (buttons, checks,
   * chips; 4.5:1); `cardFill` carries large bold white words only (3:1); `bright` is the official colour for dots,
   * rings, icons and graphics, never under words; `onFill` is always white.
   */
  brand: Fill;
  connection: Fill;
  /** Coral carries large bold words only: its `fill` is the card shade (see `onColour`). */
  pulse: Fill & { largeWordsOnly: true };
  horizon: Fill;
  orbit: Fill;
  state: {
    success: Fill;
    /** Destructive buttons use `solidFill` so white text passes 4.5:1. */
    error: Fill & { solidFill: string };
    warning: Fill;
    info: Fill;
  };
  /**
   * A main button that is switched on (Keep up to Keeping up): a soft wash of Spirit with Spirit words and a Spirit
   * edge, so it reads as the same button, on, on the page and on cards in both themes (owner, 2026-12-23: "almost
   * white and not proper").
   */
  selected: { fill: string; text: string; edge: string };
  fusion: readonly [string, string, string];
}

const WHITE = neutral.white;
const C = onColour;

export const lightTheme: ColorTheme = {
  name: 'light',
  background: { main: neutral.white, secondary: neutral.softCanvas, card: neutral.white, canvas: neutral.softCanvas },
  elevation: { card: '0px 2px 8px rgba(23, 25, 42, 0.05)' },
  border: { default: neutral.borderGrey, subtle: neutral.cloudGrey, control: text.light.muted },
  text: { ...text.light },
  brand: { fill: C.spirit.button, cardFill: C.spirit.card, bright: brand.spirit, onFill: WHITE, text: brand.spirit },
  connection: { fill: C.human.button, cardFill: C.human.card, bright: brand.human, onFill: WHITE, text: textSafe.light.human },
  pulse: { fill: C.pulse.card, cardFill: C.pulse.card, bright: brand.pulse, onFill: WHITE, text: textSafe.light.pulse, largeWordsOnly: true },
  horizon: { fill: C.horizon.button, cardFill: C.horizon.card, bright: brand.horizon, onFill: WHITE, text: textSafe.light.horizon },
  orbit: { fill: C.orbit.button, cardFill: C.orbit.card, bright: brand.orbit, onFill: WHITE, text: textSafe.light.orbit },
  state: {
    success: { fill: C.success.button, cardFill: C.success.card, bright: state.success, onFill: WHITE, text: textSafe.light.success },
    error: { fill: textSafe.light.error, cardFill: state.error, bright: state.error, solidFill: textSafe.light.error, onFill: WHITE, text: textSafe.light.error },
    warning: { fill: C.warning.button, cardFill: C.warning.card, bright: state.warning, onFill: WHITE, text: textSafe.light.warning },
    info: { fill: C.info.button, cardFill: C.info.card, bright: state.info, onFill: WHITE, text: textSafe.light.info },
  },
  selected: { fill: '#E4E0FA', text: brand.spirit, edge: brand.spirit },
  fusion: [fusion.indigo, fusion.violet, fusion.teal],
};

export const darkTheme: ColorTheme = {
  name: 'dark',
  background: { main: dark.background, secondary: dark.surface, card: dark.card, canvas: dark.background },
  elevation: { card: 'none' },
  border: { default: dark.border, subtle: dark.border, control: text.dark.muted },
  text: { ...text.dark },
  brand: { fill: C.lightIndigo.button, cardFill: C.lightIndigo.card, bright: dark.brand, onFill: WHITE, text: text.dark.link },
  connection: { fill: C.human.button, cardFill: C.human.card, bright: brand.human, onFill: WHITE, text: textSafe.dark.human },
  pulse: { fill: C.pulse.card, cardFill: C.pulse.card, bright: brand.pulse, onFill: WHITE, text: textSafe.dark.pulse, largeWordsOnly: true },
  horizon: { fill: C.horizon.button, cardFill: C.horizon.card, bright: brand.horizon, onFill: WHITE, text: textSafe.dark.horizon },
  orbit: { fill: C.orbit.button, cardFill: C.orbit.card, bright: brand.orbit, onFill: WHITE, text: textSafe.dark.orbit },
  state: {
    success: { fill: C.success.button, cardFill: C.success.card, bright: state.success, onFill: WHITE, text: textSafe.dark.success },
    error: { fill: textSafe.light.error, cardFill: state.error, bright: state.error, solidFill: textSafe.light.error, onFill: WHITE, text: textSafe.dark.error },
    warning: { fill: C.warning.button, cardFill: C.warning.card, bright: state.warning, onFill: WHITE, text: textSafe.dark.warning },
    info: { fill: C.info.button, cardFill: C.info.card, bright: state.info, onFill: WHITE, text: textSafe.dark.info },
  },
  selected: { fill: '#2E2A5C', text: '#C9C2FF', edge: text.dark.link },
  fusion: [fusion.indigo, fusion.violet, fusion.teal],
};

export const themes = { light: lightTheme, dark: darkTheme } as const;
