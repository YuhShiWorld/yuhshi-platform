/**
 * YuhShi color primitives — Human Spectrum + Color Fusion.
 * Source of truth: YuhShi Master Blueprint, Part XVI (Color) and §15.8 (Text colors).
 * Do not change values without owner approval.
 */

/** Official brand palette (§16.2). Use for fills, graphics and illustration. */
export const brand = {
  /** YuhShi Spirit — Electric Indigo. Primary brand signature. */
  spirit: '#5141D7',
  /** YuhShi Human — Living Teal. Connection and exchange. */
  human: '#20C6B2',
  /** YuhShi Pulse — Warm Coral. Friendship and emotion. */
  pulse: '#FF705E',
  /** YuhShi Horizon — Discovery Amber. Missions and discovery. */
  horizon: '#F5B942',
  /** YuhShi Orbit — Global Blue. Languages and learning. */
  orbit: '#4389F5',
  /** YuhShi Universe — Deep Neutral. Foundation. */
  universe: '#25283A',
} as const;

/** Signature fusion gradient stops (§16.4). */
export const fusion = {
  indigo: '#5141D7',
  violet: '#7860E8',
  teal: '#20C6B2',
} as const;

/** The YuhShi Orbit save ring (owner, 2026-12-10, LOCKED): track, burst sparks and the spark's glow. */
export const saveRingColor = {
  trackOnStage: 'rgba(255,255,255,0.22)',
  trackOnLight: 'rgba(81,65,215,0.14)',
  spark: '#FFFFFF',
  /** On light screens the spark is Spirit indigo, so it stays clear against white. */
  sparkOnLight: '#5141D7',
  sparkGlow: '#20C6B2',
  burst: ['#A69AFF', '#20C6B2'],
  lite: '#5141D7',
} as const;

/** Neutral foundation (§16.8). */
export const neutral = {
  white: '#FFFFFF',
  softCanvas: '#F6F7FB',
  cloudGrey: '#E9ECF4',
  borderGrey: '#D5D9E5',
  mutedSlate: '#70768A',
  deepUniverse: '#25283A',
} as const;

/** Dark theme surfaces (§16.8). */
export const dark = {
  background: '#171923',
  surface: '#222534',
  card: '#272A3B',
  border: '#36394B',
  /** Brand fill in dark mode. Text on it must be #17192A (white fails contrast). */
  brand: '#8577FF',
} as const;

/**
 * Premium Fusion viewing colours (owner, 2026-12-03: "transform how YuhShi looks while maintaining its colors"). No
 * new colours: glass is the Universe ink and white at set strengths, and the solid fallback is the theme's card.
 * Viewing follows the person's theme (owner, 2026-12-03: "Everything should be shown in their respective themes"):
 * `cinemaDark` in the dark theme, `cinemaLight` in the light theme. Pick one with `cinemaFor(scheme)` (`useCinema()`
 * in `@yuhshi/ui`). Ink on glass keeps at least 4.5:1 over any video because the glass and scrims are strong enough.
 */
/**
 * Universe Night (owner, 2026-12-08, Hybrid Premium Layout V1): the deeper shade of the official dark navy behind
 * video, live, exchanges and the camera in the dark theme, so pictures keep their colour depth. Not a new brand colour:
 * Deep Universe (#25283A) darkened, used only as the immersive stage.
 */
export const stage = {
  night: '#0E0F17',
  /** A shade of the stage's own night at the top of a story, so the progress segments, the name and the buttons read on any picture (the YuhYarn player). */
  topShadeImage: 'linear-gradient(180deg, rgba(14, 15, 23, 0.62) 0%, rgba(14, 15, 23, 0.28) 55%, rgba(14, 15, 23, 0) 100%)',
  topShadeTint: 'rgba(14, 15, 23, 0.4)',
} as const;

export const cinemaDark = {
  background: stage.night,
  glass: 'rgba(23, 25, 42, 0.42)',
  glassStrong: 'rgba(23, 25, 42, 0.72)',
  glassBorder: 'rgba(255, 255, 255, 0.18)',
  glassSolid: dark.card,
  scrim: 'rgba(23, 25, 42, 0.88)',
  ink: '#FFFFFF',
  inkSoft: 'rgba(255, 255, 255, 0.82)',
  /** Dims the stage behind a sheet. */
  veil: 'rgba(23, 25, 42, 0.35)',
  /** Living Teal as a see-through chip (the country chip over video). */
  tealGlass: 'rgba(32, 198, 178, 0.28)',
  tealGlassBorder: 'rgba(32, 198, 178, 0.6)',
  /** Pulse coral as a see-through fill: the chosen tile in the ＋ Live panel (approved ＋ Create design). */
  pulseGlass: 'rgba(255, 112, 94, 0.16)',
  /** Scrims over the top and bottom of a video (web); phones use the plain tints below them. */
  scrimTopImage: 'linear-gradient(180deg, rgba(23, 25, 42, 0.55) 0%, rgba(23, 25, 42, 0) 22%)',
  scrimBottomImage: 'linear-gradient(0deg, rgba(23, 25, 42, 0.88) 0%, rgba(23, 25, 42, 0.53) 22%, rgba(23, 25, 42, 0) 48%)',
  /** The bottom shade sized to the words over a playing video (NEW UPDATE, 2026-12-22): only as tall as they are. */
  scrimZoneImage: 'linear-gradient(0deg, rgba(23, 25, 42, 0.88) 0%, rgba(23, 25, 42, 0.6) 45%, rgba(23, 25, 42, 0) 100%)',
  scrimTopTint: 'rgba(23, 25, 42, 0.33)',
  scrimBottomTint: 'rgba(23, 25, 42, 0.6)',
  /** The Fusion midpoint as a soft light (radial menu centre). */
  glow: 'rgba(120, 96, 232, 0.45)',
  /** A chosen control on glass (sound on, captions on, Even volume on): Spirit, see-through. */
  selected: 'rgba(81, 65, 215, 0.78)',
  /**
   * A light rim and a dark halo round a control drawn straight over the video with nothing behind it (the controls
   * circle, owner 2026-12-11: "should put into consideration different video colors so it does not stay invisible"):
   * the rim shows on dark pictures, the halo and dark glass on bright ones, both on busy ones.
   */
  rim: 'rgba(255, 255, 255, 0.62)',
  halo: 'rgba(23, 25, 42, 0.55)',
} as const;

export type CinemaColors = { readonly [K in keyof typeof cinemaDark]: string };

/** Light-theme viewing: soft canvas around the video, white glass with Universe text over it. */
export const cinemaLight: CinemaColors = {
  background: neutral.softCanvas,
  glass: 'rgba(255, 255, 255, 0.78)',
  glassStrong: 'rgba(255, 255, 255, 0.9)',
  glassBorder: 'rgba(37, 40, 58, 0.16)',
  glassSolid: neutral.white,
  scrim: 'rgba(255, 255, 255, 0.9)',
  ink: '#17192A',
  inkSoft: '#555B6E',
  veil: 'rgba(37, 40, 58, 0.28)',
  tealGlass: 'rgba(255, 255, 255, 0.8)',
  tealGlassBorder: 'rgba(20, 126, 113, 0.7)',
  pulseGlass: 'rgba(255, 112, 94, 0.14)',
  scrimTopImage: 'linear-gradient(180deg, rgba(246, 247, 251, 0.9) 0%, rgba(246, 247, 251, 0) 24%)',
  scrimBottomImage: 'linear-gradient(0deg, rgba(246, 247, 251, 0.96) 0%, rgba(246, 247, 251, 0.82) 24%, rgba(246, 247, 251, 0) 50%)',
  scrimZoneImage: 'linear-gradient(0deg, rgba(246, 247, 251, 0.96) 0%, rgba(246, 247, 251, 0.82) 45%, rgba(246, 247, 251, 0) 100%)',
  scrimTopTint: 'rgba(246, 247, 251, 0.7)',
  scrimBottomTint: 'rgba(246, 247, 251, 0.86)',
  glow: 'rgba(120, 96, 232, 0.3)',
  selected: 'rgba(81, 65, 215, 0.85)',
  rim: 'rgba(255, 255, 255, 0.85)',
  halo: 'rgba(37, 40, 58, 0.4)',
};

/** The viewing colours for a theme. */
export function cinemaFor(scheme: 'light' | 'dark'): CinemaColors {
  return scheme === 'dark' ? cinemaDark : cinemaLight;
}

/** Dark viewing colours, for what is always drawn on video itself (saved and shared files). Screens use `cinemaFor`. */
export const cinema = cinemaDark;

/**
 * Captions over video (owner, 2026-12-11: "Pure white text with shadow background", YouTube style). The same in both
 * themes, like every major player, so they read the same over any picture: pure white words with no box, edged by a
 * neutral black shadow in two layers (a tight dark edge and a wide faint halo), and the creator's key words in YuhShi
 * Living Teal (owner, 2026-12-11: "Change the yellow color in the caption to another YuhShi that fits well with all
 * video colors"; teal stays clear on purple, red, white and night pictures, where light indigo and coral fade). The
 * shadow is black, never tinted: a coloured or navy shadow shows as a colour cast over warm skin and sunsets and
 * disappears over its own colour. White keeps at least 4.5:1 against the edge and against the halo alone over a white
 * picture; key words keep 4.5:1 against the edge over any picture, their own colour included (tokens test).
 */
export const captionColors = {
  ink: '#FFFFFF',
  /** The tight edge right round each letter. */
  edge: 'rgba(0, 0, 0, 0.9)',
  /** The wide soft halo behind the words: the shadow background. */
  halo: 'rgba(0, 0, 0, 0.6)',
  /** A key word the creator marked: YuhShi Living Teal (occasional, never flashing). */
  key: brand.human,
} as const;

/** Functional state fills (§16.9). Never the only signal — pair with label or icon. */
export const state = {
  success: '#16A34A',
  error: '#DC4545',
  warning: '#E7A321',
  info: '#4389F5',
} as const;

/**
 * Text YuhYarn cards (MVP2 decision 5, owner 2026-12-16: words on a colour card): the brand palette only, each card
 * with the ink that passes AA for normal-size words on every part of it (tokens.test.ts checks). Fusion runs from
 * Spirit to violet (never to teal, where white words would fail).
 */
export const textCards = {
  spirit: { fill: brand.spirit, ink: '#FFFFFF' },
  fusion: { fill: fusion.indigo, fillTo: fusion.violet, ink: '#FFFFFF' },
  universe: { fill: brand.universe, ink: '#FFFFFF' },
  human: { fill: brand.human, ink: '#17192A' },
  pulse: { fill: brand.pulse, ink: '#17192A' },
  horizon: { fill: brand.horizon, ink: '#17192A' },
  orbit: { fill: brand.orbit, ink: '#17192A' },
} as const;
export type TextCardId = keyof typeof textCards;

/** Official text colors (§15.8, owner decision 2026-11-27). */
export const text = {
  light: {
    primary: '#17192A',
    secondary: '#555B6E',
    /** 4.47:1 on white — nonessential or large text only. Use `secondary` for essential small text. */
    muted: '#70778A',
    link: '#5141D7',
  },
  dark: {
    primary: '#F7F8FC',
    secondary: '#B6BCD0',
    muted: '#929AB2',
    link: '#A69AFF',
  },
} as const;

/**
 * Text-safe shades (§16.10). Use when a supporting or functional color
 * is used for text or small icons. Each meets 4.5:1 on its theme's surfaces.
 */
export const textSafe = {
  light: {
    human: '#147E71',
    pulse: '#C2412F',
    horizon: '#8F6410',
    orbit: '#2F6AD0',
    success: '#11813B',
    error: '#C93636',
    warning: '#946710',
    info: '#2F6AD0',
  },
  dark: {
    human: '#20C6B2',
    pulse: '#FF705E',
    horizon: '#F5B942',
    orbit: '#5494F6',
    success: '#17AA4D',
    error: '#E47070',
    warning: '#E7A321',
    info: '#5494F6',
  },
} as const;

/** Answer and Decline on a call coming in (owner, 2026-12-25): always with their word and icon, plain white on both. */
export const callColors = { answer: textSafe.light.success, decline: textSafe.light.error, ink: '#FFFFFF' } as const;

/**
 * White words on colour (owner, 2026-12-09: "text stays white on coloured background"; then "medium shades, plain
 * white", agreed). Each brand colour keeps its bright official hex for dots, rings, icons, borders and illustrations
 * (no words on it). Where white words sit on a colour, the colour goes one step deeper, no further than needed:
 * - `card`: large bold words only (24 px, or 19 px and bold): white passes 3:1 (WCAG large text).
 * - `button`: any words, buttons included: white passes 4.5:1.
 * Coral has no button shade on purpose: deep enough for small words it turns alarm red, so coral carries large bold
 * words only. Blue and light indigo already pass 3:1 at their bright hex.
 */
export const onColour = {
  spirit: { card: '#5141D7', button: '#5141D7' },
  lightIndigo: { card: '#8577FF', button: '#6A58FF' },
  human: { card: '#17A493', button: '#128275' },
  pulse: { card: '#FF5742', button: null },
  horizon: { card: '#C48406', button: '#9C6904' },
  orbit: { card: '#4389F5', button: '#126CF8' },
  success: { card: '#12A749', button: '#0F863B' },
  warning: { card: '#C28510', button: '#9D6B0D' },
  info: { card: '#4389F5', button: '#126CF8' },
} as const;

export type Hex = `#${string}`;
