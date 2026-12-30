/**
 * Layout tokens: spacing, radii, touch targets, motion.
 * Owner-approved 2026-11-27 (Master Blueprint §16.16): 4-point spacing grid, rounded radii,
 * 44/48 touch targets, gentle motion. Components use these names, never raw numbers.
 */

import { m1Parts } from './lanes/m1';
import { m2Parts } from './lanes/m2';
import { m3Parts } from './lanes/m3';
import { m4Parts } from './lanes/m4';
import { m5Parts } from './lanes/m5';

/** 4-point spacing scale, in px (web) / dp (native). */
export const space = {
  none: 0,
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
  huge: 48,
  giant: 64,
} as const;

/** Corner radii. Rounded, friendly corners echo the emblem and wordmark. */
export const radius = {
  sm: 8,
  md: 12,
  lg: 16,
  /** Premium Fusion cards (owner, 2026-12-03: 18–24 px for cards). */
  card: 20,
  xl: 24,
  full: 9999,
} as const;

/** Minimum touch target (WCAG 2.5.5 / platform guidelines). Never smaller, at any icon size. */
export const touchTarget = { min: 44, comfortable: 48 } as const;

/** Icon sizes (YuhShi UI icons are drawn on a 24 grid). */
/** `xs` is the small mark beside a footnote caption (video details, My videos); it grows with the text size where used. */
export const iconSize = { xs: 16, sm: 20, md: 24, lg: 28, xl: 32 } as const;

/** Stroke width of control borders and focus rings. */
export const borderWidth = { hairline: 1, control: 1.5, focus: 2 } as const;

/**
 * Motion durations in ms, at YouTube's pace (owner, 2026-12-17: "Should be fast like YouTube and speed in this regard
 * should be that of YouTube as a standard across the entire YuhShi ecosystem"). Taps answer at once; small changes take
 * about a tenth of a second; sheets, panels, the pushed-up video and screen changes about a fifth, opening on the
 * `enter` curve and closing a step quicker on `exit`. Nothing that moves or changes size takes longer than `maxShift`
 * (rule "speed"); only the brief expressive moments (a reaction stamp, a Fusion Moment) and prompts (`promptTiming`,
 * which hold to be read) last longer. With reduced motion on, use `motion.reduced` (0) for decorative movement;
 * essential state changes cross-fade instead of moving.
 */
export const motion = {
  instant: 0,
  fast: 100,
  standard: 150,
  emphasized: 200,
  /** Panels and sheets opening, the pushed-up video, the emoji and sticker panel (YouTube's ~200 ms). */
  panel: 200,
  /** Panels and sheets closing: a step quicker than opening, as YouTube's do. */
  panelOut: 160,
  /** Screen changes and the move between clean and immersive mode. */
  screen: 200,
  /** Brief, optional expressive moments such as a stamp reaction (not a shift). */
  expressive: 400,
  /** Fusion Moment and passport milestones only (E3). */
  celebration: 900,
  /** The press-in of a tap. */
  press: 100,
  /** The longest anything may take to move, open, close or change size (rule "speed"). */
  maxShift: 250,
  reduced: 0,
} as const;

/**
 * Motion curves (Hybrid Premium Layout V1, owner 2026-12-08). `micro` for taps and small feedback; `mode` for screen
 * changes and the move between clean and immersive mode. `bezier` holds the same curves as numbers for native
 * animation.
 */
export const easing = {
  micro: 'cubic-bezier(0.2, 0, 0, 1)',
  mode: 'cubic-bezier(0.22, 1, 0.36, 1)',
  /** Something arriving (a sheet or panel opening, the video moving up): fast at first, settling gently. */
  enter: 'cubic-bezier(0, 0, 0.2, 1)',
  /** Something leaving (a sheet closing): gathers speed and is gone. */
  exit: 'cubic-bezier(0.4, 0, 1, 1)',
  bezier: { micro: [0.2, 0, 0, 1], mode: [0.22, 1, 0.36, 1], enter: [0, 0, 0.2, 1], exit: [0.4, 0, 1, 1] },
} as const;

/**
 * One control shape for the whole ecosystem (owner, 2026-12-01: "the same through the entire YuhShi ecosystem").
 * Every button, text box, username box and select in the app, staff console and public site uses these values,
 * so a box and the buttons beside it always share height, corners and edge. A field is its label (label.control),
 * the box, then its hint or error (meta.footnote), one fieldGap apart; fields and buttons in a form are groupGap apart.
 */
export const control = {
  height: touchTarget.comfortable,
  /** Half the height: a pill on one line that stays a rounded box when large text wraps. */
  radius: radius.xl,
  borderWidth: borderWidth.control,
  paddingInline: space.lg,
  /** Start padding when a picture sits at the start of the box (a country's flag): padding, the picture, padding. */
  paddingInlineWithIcon: space.lg * 2 + iconSize.md,
  /** Side padding of a button's label. */
  buttonPaddingInline: space.xl,
  /**
   * Small buttons are YouTube's size (owner, 2026-12-17: "They should be YouTube size"): 36 high like Subscribe,
   * Like, Share and Save, 16 at the sides, 14-point words, an 18 icon. The finger still gets 44: the touch area
   * reaches 4 past each edge (WCAG 2.2 target size is met by the 36 itself).
   */
  heightSmall: 36,
  buttonPaddingInlineSmall: space.lg,
  buttonIconSmall: 18,
  touchReachSmall: 4,
  fieldGap: space.sm,
  /** Lines a box for longer words shows before it scrolls, starting at the top. */
  multilineLines: 3,
  groupGap: space.lg,
  label: 'label.control',
  hint: 'meta.footnote',
} as const;

/**
 * The one rule for every shared part of YuhShi (owner, 2026-12-01: "Everything in the entire YuhShi ecosystem should
 * be styled from one rule so everything is the same where applicable"). The app (@yuhshi/ui), the staff console and
 * the public site draw each part only from these values (CSS variables --yh-<part>-<value> on the web). A part that
 * appears in more than one place never gets its own corners, padding or spacing; tests refuse it.
 */
/**
 * One timing for every prompt on screen (owner, 2026-12-11: "last at most same time like the reaction stamp. That should
 * be the standard time for all prompts ... except otherwise based on the prompt and its relevance"): in, hold, out, about
 * 1.4 s in all. With reduced motion a prompt shows still for `reducedMs`. Only prompts that wait for an answer (Undo, the
 * Data Saver tip with its buttons, Tap for sound) or teach once (the first-time guides) stay longer.
 */
export const promptTiming = { inMs: 220, holdMs: 900, outMs: 280, reducedMs: 1200 } as const;
/** How long a prompt is on screen, from the first frame to the last. */
export const promptMs = promptTiming.inMs + promptTiming.holdMs + promptTiming.outMs;

export const parts = {
  control,
  /** Cards and grouped panels; a titled section is one card of rows (Hybrid Premium Layout V1). */
  card: { radius: radius.card, padding: space.lg, gap: space.sm, border: borderWidth.hairline },
  /** Hero panels and media on clean screens (the Start card, Passport, video tiles): a step rounder than cards. */
  hero: { radius: radius.xl, padding: space.xl, gap: space.md },
  /** Easier reading (Settings › Display): lines, letters and words get this much more room (WCAG 1.4.12 sets the direction). */
  roomy: { line: 1.2, letter: 0.03, word: 0.12 },
  /**
   * YuhPassport (registers/passport.v1.json): the size of a stamp on its page and in its sheet, the Fusion Moment's, the
   * sky's height, how near a tap must be to a star, and the map's and the sky's own colours in each theme. A place of up
   * to `ringUpTo` dots gets a ring once it is met, so a small country is seen as well as a large one.
   */
  passportPage: {
    stamp: 104, stampBig: 148, cover: 92, coverChoice: 56, moment: 52, momentBig: 220, sky: 240, starReach: 34, ringUpTo: 4, closer: 320,
    /** Living pages (C6): a stamp comes down from `from` times its size, one every `gap` ms for the first `atMost`; its ring of ink spreads to `ring`. A page turns in by `turn` degrees from `slide` points. */
    living: { from: 1.5, gap: 50, atMost: 5, ring: 1.35, turn: 24, slide: 28 },
    inks: { light: ['#5141D7', '#147E71', '#C2412F', '#8F6410', '#2F6AD0'], dark: ['#A69AFF', '#20C6B2', '#FF8E7E', '#F5B942', '#7FAEF7'] },
    map: { light: { dot: '#C9CEE0', lit: ['#5141D7', '#147E71', '#C2412F'] }, dark: { dot: '#474D66', lit: ['#A69AFF', '#20C6B2', '#FF8E7E'] } },
    night: { light: { ground: '#ECEBFB', dust: '#C4BFEF', line: '#B3ADDE' }, dark: { ground: '#14152B', dust: '#4A4C78', line: '#5C5F92' } },
    card: { max: 320, aspect: 4 / 5, from: '#1B1640', to: '#0E2B3D', ink: '#FFFFFF', soft: '#CFCBF5', line: '#7FF0DF' },
  },
  /** The press-in of every tappable part: a slight scale for a tactile feel, never with reduced motion. */
  press: { scale: 0.96, duration: motion.press },
  /**
   * Two moods, one language (owner, 2026-12-08): clean mode for browsing and reading, immersive mode for video,
   * live, exchanges and the camera. The change between them takes `duration` on the mode curve; instant with
   * reduced motion.
   */
  mood: { duration: motion.screen },
  /** Notices, banners and status messages. */
  notice: { radius: radius.lg, paddingBlock: space.md, paddingInline: space.lg, gap: space.sm, accent: 4 },
  /** Status chips and pills ("All sent", "Live", "Needs a second approval"). */
  /**
   * Minimal controls (owner, 2026-12-09: "minimal, sliders and filter tabs, as big platforms do"): one slider in place
   * of − and + rows, a tab-style choice for 2–4 options, a swipeable row of options or previews, and a tool bar where
   * one tool opens at a time.
   */
  slider: { track: 4, thumb: 24, thumbBorder: 2, hit: touchTarget.comfortable, centreMark: 10 },
  segmented: { radius: radius.full, pad: 3, minHeight: touchTarget.comfortable },
  optionRow: { gap: space.sm, preview: 64, previewRadius: radius.md, chipMinHeight: touchTarget.min },
  toolBar: { item: 64, icon: 24, gap: space.xxs, radius: radius.md },
  chip: { radius: radius.full, paddingBlock: space.xxs, paddingInline: space.sm, gap: space.xs, label: 'label.control' },
  /** List rows and choices. */
  /** Show and hide (owner, 2026-12-25): the eye's touch area, and how many dots stand in for a hidden detail, whatever its length. */
  showHide: { touch: touchTarget.comfortable, dots: 6 },
  row: { minHeight: touchTarget.comfortable, paddingBlock: space.md, paddingInline: space.lg, gap: space.md },
  /** Tabs and navigation items. */
  tab: { minHeight: touchTarget.comfortable, paddingInline: space.lg, indicator: 3, label: 'label.navigation' },
  /** Page edges and rhythm: phone edge, widest edge, space between sections and between items in a section. */
  page: { edge: space.lg, edgeTight: space.sm, edgeWide: space.xxxl, sectionGap: space.xxl, stackGap: space.lg, readingWidth: 640, maxWidth: 1280 },
  /**
   * Compact layout (owner, 2026-12-02): below 360 CSS px (a small phone, browser zoom or very large text) every
   * side space steps down to edgeTight so words keep the width: page edges, row and card insides. The top bar
   * stays one row; below statusWordsFrom the sync status shows its icon only (its words stay for screen readers and
   * in Storage), so a long title in any language keeps the row.
   */
  compact: { below: 360, edge: space.sm, rowInline: space.sm, cardPadding: space.sm, minContentShare: 0.88, statusWordsFrom: 480 },
  /** Option tiles (the avatar maker's parts and colours): round, at least a comfortable touch target. */
  tile: { size: 56, wideWidth: 120, wideHeight: 56, wideRadius: radius.md, radius: radius.full, gap: space.sm, selectedBorder: borderWidth.focus },
  /** The profile header: the picture sits over the cover's lower start corner, ringed in the page colour. */
  profileHeader: { avatarSize: 72, overlap: 40, ring: 4 },
  /** A tick box for statements a person confirms one by one (legal notices); the row matches a choice. */
  check: { box: 24, radius: 6 },
  /** Keyboard focus ring. */
  focus: { width: borderWidth.focus, offset: 2 },
  /**
   * Premium Fusion (owner, 2026-12-03). See-through "glass" controls over video and the floating tab bar. Glass turns
   * solid on Lite, on low-end phones and when a person asks for less transparency; text on glass always sits on
   * enough tint to stay readable (contrast guard).
   */
  glass: { blur: 16, fillAlpha: 0.42, borderAlpha: 0.18, radius: radius.full, size: touchTarget.comfortable },
  /** The floating tab bar on phones: inset from the edges, rounded, glass over the page. */
  navBar: { inset: space.md, radius: radius.xl, blur: 18, minHeight: 68, createWidth: 56, createHeight: 40, tile: 66, tileRadius: 22, tileGap: 6 },
  /**
   * HOME (owner, 2026-12-19, LOCKED): YuhHome's rows. Three card sizes only (tall, wide and the YuhYarn card), a fine
   * 1 px see-through edge on every card (`edgeLight`, `edgeDark`), the label on a card (`label`, `labelBig` at large
   * text), the logo's height, how far a row rises into view, and when someone counts as new (`newDays`, `newKeepUps`).
   */
  home: { tall: { width: 140, height: 236 }, wide: { width: 280, height: 158 }, yarn: { width: 94, height: 164 }, cardRadius: radius.lg, /** YuhMarket's card: the picture's height on the tall card, and the icon where there is none. */ marketPicture: 140, marketIcon: 44, label: 14, labelBig: 20, logo: 32, rise: 8, newDays: 7, newKeepUps: 5, refreshMinutes: 5, clocks: 6, people: 6, edgeLight: 'rgba(23, 25, 42, 0.18)', edgeDark: 'rgba(255, 255, 255, 0.24)', mineLowLight: '#EEECFB', mineLowDark: '#2E2A5C' },
  /**
   * The ＋ create button (NEW UPDATE, owner 2026-12-18): a Spirit tile with Human and Pulse edges peeking `edge` out on
   * each side, TikTok's structure in YuhShi's colours, with corners of `radius` and a bold ＋ of `icon`.
   */
  createButton: { edge: 3, radius: radius.md, icon: 26 },
  /**
   * ＋ Create as a camera (owner, 2026-12-09): the record button and its ring (its tiles and pills are passThrough), the glass
   * panels (YuhShi, Live) above the mode strip, and the 9:16 column on wide screens.
   */
  /**
   * Pass-through screens (owner, 2026-12-11: "Use same clean pass through menu format as that of the YuhGlint screen
   * ... This clean pass through design should be the standard for YuhHop, YuhPub, YuhGo and G-YuhGo"): every
   * full-screen picture (the ＋ camera, every call) draws its menus straight over the picture with nothing boxing them
   * in: a bare close at the top start, dark glass pills with an icon and a word (Add sound, the person, Keep up) at the
   * top, glass tiles with the word under them at the bottom, and soft scrims top and bottom for readability.
   */
  /**
   * A screen's main action among its sibling buttons (owner, 2026-12-11: "Make the botton same as the others but since it
   * is the main botton, make it bold like the YuhShi button under +", then "That should the rule in similar cases"): it
   * keeps the same shape, glass and colour as its siblings; only its word is bold and one step larger, as YuhShi is in
   * the ＋ camera's mode row. `label` maps the siblings' text style to the main one's.
   */
  mainAction: { weight: '700', label: { 'meta.footnote': 'body.secondary', 'label.control': 'body.primary' } } as const,
  /**
   * YuhCheck (MVP2 6.6, owner 2026-12-16): the check-in pill in live conversations. Dark glass like the pass-through
   * pills, one card wide at most, with the time left to answer as a thin line along its foot.
   */
  yuhCheck: { radius: radius.lg, paddingBlock: space.sm, paddingInline: space.md, gap: space.xs, maxWidth: 420, wordsMin: 160, timeLine: 2 },
  passThrough: { pillRadius: radius.full, pillPaddingInline: space.sm, pillPaddingBlock: space.xxs, pillGap: space.xs, tile: 48, tileRadius: radius.md, gap: space.sm, barMinHeight: touchTarget.min },
  /**
   * A call coming in (owner, 2026-12-25; registers/calls.v1.json incoming): the banner over the page in use (full width
   * on phones, `banner` centred on tablets, `bannerDesk` at the top end from `deskFrom`), and the full screen with
   * YuhShi's orbit round the picture, smaller where the screen is short.
   */
  incoming: { banner: 440, bannerDesk: 400, deskFrom: 1024, radius: radius.xl + space.xs, face: 52, picture: 160, pictureShort: 88, orbits: [196, 244, 292], spark: 12, action: 68, actionsMax: 420, shortBelow: 640, glow: 10, /** One slow turn of the orbit: decoration, never something that moves into place. */ turnMs: 9000, swipe: 200, buttonMin: 136 },
  camera: { record: 76, recordInner: 60, ring: 4, panelRadius: radius.xl, panelMaxWidth: 520, columnRatio: 9 / 16, modeGap: space.lg, countdown: 120 },
  /**
   * The zones over a playing video, minimal like Facebook's Reels (owner, 2026-12-22: "Make the zones minimal ... This
   * should be applicable through YuhShi ecosystem"), one setting for every player: the rail's icons `rail.icon` with no
   * gap between their 44-point touch areas, sitting low just above the words; the words zone (name and Keep up, the
   * caption on `captionLines` lines with "… more", the line, More like this) packed with `gap` between its parts; the
   * words take at most `infoShare` of the stage's height (`infoShareShort` on short screens), so the zones scale with the
   * screen; the bottom shade reaches only `scrimPad` above them. Sideways (a stage under `sidewaysBelow` high and at least
   * `sidewaysFrom` times as wide: full screen on its side, phones held sideways) the words, More like this and the
   * reactions share one row under the line, fading `sidewaysFadeMs` into play and back with a tap.
   */
  /** A video's kind on a page (under a wide video, on cards' pages): a small outlined badge in Spirit, never the title's look. */
  kindBadge: { padX: space.sm, padY: space.xxs, spacing: 0.4 },
  videoZones: { gap: space.xs, railGap: 0, rowGap: space.sm, captionLines: 2, infoShare: 0.38, infoShareShort: 0.3, scrimPad: space.xl, sidewaysFrom: 1.3, sidewaysBelow: 600, sidewaysTagFrom: 900, sidewaysSimilarFrom: 600, sidewaysWordsMin: 200, similarFromTall: 300, sidewaysFadeMs: 3000 },
  /**
   * The YuhYarn player (owner, 2026-12-23): progress segments `segment` high and `segmentGap` apart on a white track at
   * `trackAlpha`, the Orbit spark `spark` wide riding the playing one; the picture `face` in its ring (`ring` wide with
   * `ringGap` inside); the place chip `chip` high; the comment pill and the two actions `pill` high. On computers the
   * YuhYarn sits at `ratio` with a peek of the people before and after, `peekAlpha` dim and `peekScale` small.
   */
  yarn: { segment: 3, segmentGap: 4, trackAlpha: 0.3, face: 36, ring: 2, ringGap: 2, chip: 28, pill: 46, edge: 10, ratio: 9 / 16, peekAlpha: 0.35, peekScale: 0.84, deskFrom: 768, turnDegrees: 14, wideRadius: 14, closeDrag: 0.2, topShade: 148, thread: 2 },
  /** The player's action rail: one side, the side of the hand that holds the phone, mirrored in right-to-left. */
  rail: {
    button: 52,
    gap: space.md + space.xxs,
    edge: space.sm + space.xxs,
    /**
     * Icon-only actions over the video (owner, 2026-12-03, like the TikTok rail): solid white icons, no circle and no
     * word, with a soft Universe shadow so they stay clear over bright pictures. The word is still read out.
     */
    icon: 28,
    iconShadow: 'drop-shadow(0px 1px 2px rgba(23, 25, 42, 0.65)) drop-shadow(0px 0px 6px rgba(23, 25, 42, 0.35))',
    /** Over a bright picture the shadow grows (NEW UPDATE, owner 2026-12-18), so plain white stays readable. */
    iconShadowStrong: 'drop-shadow(0px 1px 2px rgba(23, 25, 42, 0.85)) drop-shadow(0px 0px 8px rgba(23, 25, 42, 0.6))',
    textShadowStrong: { textShadowColor: 'rgba(23, 25, 42, 0.9)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 6 },
    /** Icons over a video are drawn bolder than the 1.75 of the set. */
    boldStroke: 2.25,
    /** A picture brighter than this (0 to 1, from the sampled frame) gets the strong shadow. */
    brightFrom: 0.62,
    textShadow: { textShadowColor: 'rgba(23, 25, 42, 0.65)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 3 },
  },
  /**
   * Player feedback (owner, 2026-12-10: "Just show the symbols … the standard across the entire YuhShi ecosystem"):
   * the glyph of what just happened on a frosted disc while the YuhShi orbit ring traces once round it, then fades;
   * a calm play disc while paused; the orbit turning while waiting for the network; a pill with symbol + number
   * for holding an edge, speed and volume. Never words on screen; screen readers hear them instead.
   */
  /**
   * The reaction seal (owner, 2026-12-10: option A, "Orbit seal", then "Size is perfect … centered … auto sizes"): one
   * glass chip centred across the video, the reaction's glyph centred in a 40-point orbit ring that traces once, its
   * word beside it; the chip as wide as its word; just above the captions and name; about 1.4 s.
   */
  reactionSeal: { ring: 40, ringWidth: 2.5, glyph: 20, traceMs: 520, ...promptTiming, fromBottom: 0.3 },
  /**
   * On-screen prompts (owner, 2026-12-11: "shown in a minimal way that does not crowd the screen"): one line on a small
   * glass chip, an optional symbol before the words, just above the name and captions (or `fromBottom` of the video
   * when everything is hidden), centred, never over faces in the middle. Timing from `promptTiming`; the full sentence
   * goes to screen readers.
   */
  prompt: { ...promptTiming, glyph: 18, fromBottom: 0.22, maxWidth: 420 },
  /**
   * YuhShi Lite's mark (owner approved, 2026-12-23): a small tag with no background, only its border in Fusion light, and a bold Lite in the colour of the wordmark,
   * at the foot of the wordmark with its bottom edge on the letters' baseline. Shares are of the logo's height; the
   * word is never smaller than `minWord` so it stays readable beside a small header logo. The same values draw the
   * tag on saved videos (`registers/create.v1.json` `mark.endCard.lite.word`).
   */
  /** All of YuhShi (owner, 2026-12-23): the tiles in Search. `across` by room: very little, a phone, wide. */
  places: { tile: 128, art: 48, gap: space.sm, across: { small: 2, phone: 3, wide: 5 }, smallBelow: 330, largeText: 1.4 },
  liteTag: { text: 'Lite', word: 0.24, minWord: 10, gap: 0.13, wordTop: 0.1826, wordBottom: 0.754, height: 1.7, padX: 0.62, corner: 0.3, line: 0.075, minLine: 1.5, fill: 'none' },
  playPulse: { box: 84, disc: 68, glyph: 30, ring: 3, rest: 64, restGlyph: 26, showMs: 420, reducedMs: 420, waitAfterMs: 500, restAfterMs: 650, spinMs: 1100, spinReducedMs: 3000 },
  /**
   * The controls circle (owner, 2026-12-03; every phone from 2026-12-10, never the old panel): a regular circle with
   * short labels, a compact one (small phones, short video areas, large text) with icons only. Controls glide out
   * with a small stagger; slide to a control and let go, or tap; it fades by itself after autoCloseMs untouched.
   * Lock: hold the lock disc for unlockMs to unlock, the orbit ring filling as you hold.
   */
  /**
   * The volume ring (owner, 2026-12-11: "make the volume a circular ring round the middle enclosing the pause play
   * button, starting from bottom with 0 round to bottom again with 100"; the hold and slide on Sound and the slide along
   * the edge removed, "it does not work well"). In the controls circle, a ring `gap` points outside Play and Pause,
   * `ring` points thick, fills clockwise from the bottom (0) all the way round to the bottom again (100), with a `knob`
   * at the level. Touch it anywhere within `reach` points outside Play and Pause, or drag round it; it never jumps
   * from full to silent across the bottom. Mouse and trackpad: click or drag the ring, or the wheel over it in
   * `wheelStep`s. Keyboard and TV: + and −, M, and Up and Down while the ring has focus, in `step`s. Sound in the
   * circle only turns sound on or off. iPhone and iPad browsers let a page turn sound only on or off, so there is no
   * ring there. So it reads as volume (owner, 2026-12-11: "make the volume level be noticed and recognised"): a
   * `mark` point speaker sits under the ring where 0 and 100 meet, and while the ring turns Play and Pause shows the
   * speaker (`readoutIcon`) and the level as a number, for the one prompt timing after it settles.
   */
  /**
   * The volume ring. `levels`: the marks at 25, 50 and 75 round the ring (owner: "levels as 25, 50, 75 so it is easy to
   * figure out"); a drag within `snap` of one settles on it with a tick, and + and −, Up and Down and screen readers go
   * from level to level (0, 25, 50, 75, 100). `tick`: each mark's size across.
   */
  volume: { step: 0.25, wheelStep: 0.05, levels: [0.25, 0.5, 0.75], snap: 0.03, tick: 6, ring: 4, gap: 8, knob: 14, reach: 34, mark: 14, readoutIcon: 16 },
  /** The controls circle, a little tighter (owner, 2026-12-11: "The circle is a little too wide"), the volume ring inside it. */
  controlsCircle: { centre: 76, button: 48, buttonCompact: 42, radiusMin: 110, radiusMax: 132, radiusShare: 0.31, compactRadiusMin: 92, compactShare: 0.3, compactBelowWidth: 340, compactBelowHeight: 480, compactFontScale: 1.5, labelWidth: 76, stagger: 18, aimFrom: 28, aimReach: 44, aimScale: 1.16, autoCloseMs: 5000, speedHoldMs: 450, unlockDisc: 56, unlockMs: 700 },
  /** Grouped rows in a sheet (More): rounded, hairline separators, a gap between groups; round shortcuts above. */
  group: { radius: radius.lg, gap: space.sm, shortcut: 52, shortcutGap: space.xs },
  /** Cinematic viewing: scrims keep words and controls readable over any picture. */
  cinema: { scrimTop: 0.55, scrimBottom: 0.88, sheetRadius: 28 },
  /**
   * Captions over video (owner, 2026-12-11: "Standard Clean Captions", "2 lines only, minimal and clean. Pure white text
   * with shadow background"): Figtree semibold in pure white with no box, a tight black edge (`edgeRadius`, `edgeOffset`
   * down) and a wide faint black halo (`haloRadius`), centred low over the video, one language, at most two lines (rows
   * balanced, at most `maxLineChars` of the register each), stepping down one size before a third line is needed;
   * bigger on wide screens (from `wideFrom` and `largeFrom` points of caption room). Each word appears in its place as
   * it is said, over `wordFadeMs` (at once with reduced motion); words never move, bounce, flash or change colour. `charEm` estimates the width of a
   * character to balance rows before they are drawn. When the player's details are hidden, captions sit `fromBottom` of
   * the video's height above the bottom edge.
   */
  caption: { edgeRadius: 2, edgeOffset: 1, haloRadius: 10, rowGap: 0, wordFadeMs: 120, wideFrom: 560, largeFrom: 960, roomShare: 0.92, charEm: 0.55, fromBottom: 0.06 },
  /**
   * Long lists drop down (owner, 2026-12-10: "Long lists like this should be minimised with a drop menu across the entire
   * YuhShi ecosystem"): a choice of 5 or more options without hints to read first shows as one field with the current
   * choice; tapping it opens the list in place, and picking closes it. Lists of more than 20 open with a search box
   * (owner, 2026-12-10: all 247 places and 122 languages listed, with honest readiness, never hidden).
   */
  // Menus over 10 items open with a search (menu-order, owner 2026-12-18; was over 20).
  choice: { menuFrom: 5, searchFrom: 11 },
  /** Choosing a day or a time (`DayPick`, `TimePick`; owner, 2026-12-29): hours in a row, fewer at very large text, and how faint a day that can't be chosen is. */
  dayPick: { hours: 6, hoursWide: 3, months: 3, years: 5, yearsWide: 3, off: 0.38 },
  /**
   * One gesture setting for every swipe and drag in YuhShi (owner, 2026-12-10: "as sensitive as that of YouTube … applied
   * to all screen gestures"): a release at 0.3 points per ms, or past 20% of the item (at most 120 points), completes it;
   * the gesture starts after 6 points; the other direction needs 1.5 times as much movement to count. After keyboard use,
   * the screen goes back to pointer use just after a tap or click lands, or 400 ms after a swipe ends, never mid-press.
   */
  gesture: { flick: 0.3, share: 0.2, maxDistance: 120, start: 6, give: 0.25, axisRatio: 1.5, pointerSettleMs: 400 },
  /**
   * The on-screen keyboard (owner, 2026-12-10: "the text field should stay above the keyboard area at all times ... across
   * the entire YuhShi ecosystem ... across all devices"): the field being typed in keeps at least `gap` points clear of
   * the keyboard and of its scrolling area's edges; anything covering less than `minInset` points is not a keyboard (a
   * phone's own bars, a toolbar). It moves as the keyboard opens, not after (owner, 2026-12-11: "it should appear at the
   * top of the keyboard the same time with the Keyboard"): on a touch screen, before the device has shown how tall its
   * keyboard is, room is made for `expectedShare` of the screen's height (`expectedShareWide` when it is turned on its
   * side), never over `expectedMax` points, the moment a field is focused. Where the device never says (a page shown
   * inside another app's window, owner's screenshot, 2026-12-11), that room stays while the field is typed in. The button that comes
   * right after the field (owner, 2026-12-11: "the action button that is needed right after should show up same time
   * with the input or tect field. For search or selection, the same sense should apply") comes up with it: a button
   * starting within `actionReach` points below the field (or below its suggestions) and in line with it.
   * While someone types on a touch screen, bottom bars step aside and what is typed in sits on the keyboard `dock`
   * points clear of it, the same space as the comments' docked writing bar and every sheet's bottom (owner, 2026-12-11:
   * "should be same as that of the Comment ... through out the entire YuhShi ecosystem").
   */
  // putAwayTouchMs: a field left with nothing touched this long before (ms) means the keyboard was put away (NEW UPDATE).
  keyboard: { gap: space.lg, minInset: 80, expectedShare: 0.412, expectedShareWide: 0.6, expectedMax: 440, actionReach: 120, dock: space.sm, putAwayTouchMs: 400, outerCheckMs: 250, /* the view is put back once more when the room has grown back after the keyboard */ viewBackMs: 260 },
  /**
   * The docked writing bar (owner, 2026-12-11: comments "same style like that of Facebook ... the text field
   * automatically position itself above the keyboard ... across the entire YuhShi ecosystem"): wherever people write
   * to each other (comments and replies), one bar sits on the keyboard: "Replying to Name · Cancel", a pill box that
   * grows to `maxLines` lines, then the tools and Send. The label never vanishes: inside the empty box, and a small line
   * at the top of the box once there are words. Comments above it: avatar, name · time, words, a row of small actions,
   * replies folded under "View N replies" and indented by `threadIndent`. Panels (Add, stickers, emoji) open in the
   * keyboard's place: the keyboard's height, never under `panelMin` or over `panelMaxShare` of the screen, on touch
   * screens, `panelDesk` on computers; `panelGrip` is the swipe-down grip's height.
   */
  /**
   * One thread design wherever people write to people (owner, 2026-12-17: "The overall look should be that of
   * YouTube ... the comments connected lines"): YuhComments, lesson questions, reviews. The avatar column carries a
   * thin line down to curved elbows into "N replies" and each opened reply, in the writer's hue at `lineOpacity`.
   * Words clamp at `clampLines` with Read more; the list dims to `dimWhileTyping` while the bar is in use.
   */
  thread: { sparkSize: 16, sparkHalo: 1.5, sparkMs: 2000, sparkTwinkles: 3, sparkSwell: 1.7, sparkTurn: 45, avatar: 36, replyAvatar: 26, gap: 12, rowPaddingTop: 12, rowPaddingBottom: 4, line: 2, lineOpacity: 0.55, elbowRadius: 14, replyIndent: 38, toggleIndent: 48, toggleHeight: 40, action: 40, actionGap: 22, clampLines: 4, dimWhileTyping: 0.35, chipPaddingInline: 8, chipHeight: 20, peek: 260 },
  /**
   * The pushed-up video while YuhComments are open (owner, 2026-12-17, YouTube): on upright phones the video keeps the
   * top `share` of the screen, `typing` while the keyboard is up, `panel` with the emoji and sticker panel open; on
   * wide screens the comments sit beside the video in a panel `sideWidth` wide and the video keeps its full height.
   */
  /** The creator's search chips (owner, 2026-12-17): the display name up to `nameMax` letters, else the @username. */
  searchChips: { nameMax: 24, topicsMax: 4 },
  commentsStage: { share: 0.3, typing: 0.22, panel: 0.14, sideWidth: 420, wideFrom: 900 },
  /**
   * How a video fills the screen (owner, 2026-12-17: "video ... should fill screen like this"): an upright video covers
   * the whole stage edge to edge when that crops at most `coverLoss` of it (a 9:16 video on almost every phone, like
   * Shorts and Reels); otherwise it shows whole, on a soft glow of its own picture (`glowBlur`, `glowOpacity`).
   */
  videoFill: { coverLoss: 0.22, glowBlur: 40, glowOpacity: 0.6 },
  /**
   * Scrubbing the progress line (owner, 2026-12-17: "Scrub preview"): the line grows from `line` to `lineDragging` under
   * the finger and a small picture of that moment, `preview` wide, rides above it with the time; the video moves there
   * when the finger lets go.
   */
  /** The picture of a sound of your own (NOTICE): its height, and the room between its lines. */
  tone: { wave: 72, gap: 2 },
  /** The mini player above the bottom bar (YouTube's): the picture's width; its height follows the video. */
  /**
   * The floating player (owner, 2026-12-23; registers/video.v1.json `floating`): a window over any YuhShi screen that
   * keeps the video's shape. Widths per shape on phones, larger from `largeFrom` (tablets and computers); it snaps to
   * the nearest side `margin` clear of the edges and of the safe places; its buttons hide after `buttonsMs`; a swipe off its side closes it (the one gesture setting). The corner handle is `handle` wide with a 44-point touch area.
   */
  floating: { upright: { min: 120, max: 270, start: 150 }, wide: { min: 200, max: 366, start: 240 }, largeFrom: 768, largeScale: 1.5, margin: 12, radius: 14, buttonsMs: 3500, handle: 22, line: 3, step: 40, smallBelow: 200, /* safe places: controls a settled window moves aside for, looked for this often */ clearIcons: ['report', 'send', 'wallet'], asideMs: 400 },
  miniPlayer: { width: 112, floatingWidth: 400, narrowWidth: 64, wrapBelow: 320 },
  scrub: { line: 3, lineDragging: 6, /* the playhead's Orbit spark, one for every player (`ProgressSpark`) */ knob: 14, knobDragging: 22, sparkGlow: 5, sparkSwell: 1.25, twinkleMs: 1400, /* a hold on a side seeks: back this many seconds each step, forward at this speed */ holdBackSeconds: 0.5, holdBackEveryMs: 250, holdRate: 2, holdSide: 0.3, preview: 104, previewEveryMs: 120 },
  /**
   * A wide video on an upright screen opens as a page (owner, 2026-12-17: "Vertical videos show up just like in YouTube
   * with all the rest details and other videos ... with option for full screen that automatically turns around"): from
   * `wideFrom` (width over height) the video sits across the top, at most `maxAspect` wide for its height, with the
   * details and `listSize` more videos under it; cards' pictures are `thumbWidth` beside their words on phones. A video
   * strip shorter than `overlayMin` points (times the text size) keeps its line across the whole foot, its buttons at the
   * top corner and its kind under the picture (200% text, small phones), so nothing overlaps. On touch screens the
   * kind and buttons fade `toolsMs` after the start or a tap while it plays, leaving only the line (YouTube's). In dark theme the video's colours glow `glowBelow` points past the strip.
   * Under the video (NEW UPDATE, 2026-12-22): up to `hashtagsShown` hashtags in one small line above a two-line title;
   * the actions share the width as one bar with their names under them from `actionWordsFrom` points wide; the list
   * goes on `listSize` at a time as you scroll, with no Previous or Next buttons.
   */
  watchPage: { wideFrom: 1.15, maxAspect: 2.4, listSize: 10, hashtagsShown: 3, actionWordsFrom: 360, thumbWidth: 144, wordsMin: 150, overlayMin: 168, toolsMs: 2500, glowBelow: 160, commentsShown: 3, commentsEveryMs: 5000, shelfTall: 120, shelfWide: 220, moreWithin: 600 },
  /**
   * The emoji and sticker picker (owner, 2026-12-17, Facebook's): tabs across the top (Search, Recent, Emoji, a tab per
   * sticker group), mood chips that scroll sideways, a grid of `columns` rounded tiles on soft tints with the name
   * under the art, and a pop-up `deskWidth` × `deskHeight` above the bar on computers. Holding a sticker shows it
   * `peek` large after `peekMs`. Emoji are WhatsApp's size (owner, 2026-12-22: "It should follow the WhatsApp sizing
   * across the different categories"): `emoji` points in cells at least `emojiCell` wide, `emojiPerRow` across on phones
   * and more across on wider panels at the same size, the same in every group, Recent and search; they grow with the
   * text size up to `emojiGrowMax`. All groups scroll as one grid under a row of group icons (`groupIcon`), headers
   * pinned, drawn `emojiGroupsAhead` groups at a time. Stickers and GIFs keep their grid of `columns`.
   */
  picker: { columns: 4, gap: 10, tileRadius: 20, artShare: 0.58, tab: 48, tabHeight: 40, tabRadius: 14, chip: 40, chipPaddingInline: 18, deskWidth: 388, deskHeight: 420, tallShare: 0.78, peekMs: 380, peek: 260, popShadow: '0 12px 40px rgba(11, 12, 26, 0.35)', peekRadius: 40, recentMax: 24, emojiShare: 0.55, emoji: 32, emojiCell: 44, emojiPerRow: 8, emojiGrowMax: 1.2, emojiGroupsAhead: 2, groupIcon: 22, nameSize: 10, nameLine: 13, tabArt: 30, tabArtRadius: 9, tabIcon: 22, chipIcon: 18 },
  /**
   * YuhShi's own animated stickers (owner, 2026-12-17: "no GIF partner"): each sticker moves in a short loop by its
   * group (a wave, a beat, a bounce …), half a `cycleMs` out and back, then rests `restMs`. With reduced motion it plays
   * once and stops; on Lite and Data Saver it stays still. An ambient loop, not a move (rule "speed").
   */
  stickerLoop: { cycleMs: 900, restMs: 1300, turn: 12, lift: 6, swell: 0.12 },
  // A pasted link's preview card (owner, 2026-12-18: "preview size same as that of Facebook"; registers/link-previews.v1.json):
  // as wide as the message up to 500, a 1.91:1 picture across the top, or a 96 square at the start of a compact row.
  linkPreview: { maxWidth: 500, wideAspect: 1.91, compactImage: 96, compactRoomFactor: 3, radius: radius.md, padding: space.md, gap: space.xxs, titleLines: 2, descriptionLines: 1, border: borderWidth.hairline, writingGap: space.xs },
  composer: { radius: radius.xl, me: 34, quick: 44, quickGlyph: 28, toolsLingerMs: 1500, /* a lifted bar checks that it fits under its section's top once it has settled */ fitCheckMs: 80, paddingInline: space.lg, paddingBlock: space.sm, maxLines: 5, gap: space.xs, toolGap: space.sm, label: 'meta.footnote', avatar: 40 as const, replyAvatar: 32 as const, reactionTile: 72, reactionIcon: iconSize.sm, sticker: 96, stickerPick: 56, emojiPick: 44, mediaMax: 320, panelMin: 260, /* the least a panel keeps where its section is too short for more */ panelLeast: 164, panelMaxShare: 0.5, panelDesk: 340, panelGrip: 32, threadIndent: 40 + space.sm, itemGap: space.lg },
  /**
   * The YuhShi Orbit save ring (owner, 2026-12-10, LOCKED): round the Save icon while a copy is made, no words on screen.
   * Geometry in a 52-unit box; Fusion gradient arc from the top (anticlockwise in right-to-left), the Orbit spark on its
   * leading end, a swell and eight sparks at the end, a gradient tick, then everything fades.
   */
  saveRing: { box: 52, radius: 23, stroke: 3, strokeSwell: 4.5, sparkSize: 7, iconDim: 0.45, easeMs: 240, burst: 8, burstMs: 550, swellMs: 280, holdMs: 1100, fadeMs: 260, announceAt: [25, 50, 75, 100] },
  /**
   * Pull-up sheets (owner, 2026-12-03): extras such as attachments, cards, emoji, platform lists and video actions
   * sit one tap away in a sheet, so the main action (Send, Post, Save) always stays in view. One part for every
   * sheet in the app, console and site.
   *
   * One standard height, YouTube's (owner, 2026-12-11: "Use the same height used by YouTube and make it the standard
   * across the entire YuhShi ecosystem and none goes above that height"). No sheet or pop-up panel reaches above one
   * line on the screen, the line where YouTube's own panels stop:
   * - upright phones and tablets: under a full-width 16:9 video below the top safe area (`frame`), the way YouTube
   *   opens comments and the description under its player (about 68–71% of a phone screen, 55–59% of a tablet);
   * - sideways screens and computers: the panel is as tall as YouTube's player beside it, two thirds of the screen
   *   (`wideShare`); video panels on wide screens sit beside the video at the end side instead, as YouTube's do.
   * With the keyboard open the sheet ends where the keyboard starts and keeps the same top line, so it gets shorter
   * and its content scrolls; it never climbs above the line, but keeps at least `minHeight` points (or the whole room
   * when there is less) so the field being typed in and its suggestions stay in view (rule "keyboard").
   */
  // maxWidth: on wide screens a bottom sheet keeps a reading width, centred, instead of stretching across a desktop.
  sheet: { radius: 28, handleWidth: 40, handleHeight: 5, frame: 9 / 16, wideShare: 2 / 3, minHeight: 240, gap: space.md, maxWidth: 640 },
  // Each build session's own parts.
  ...m1Parts,
  ...m2Parts,
  ...m3Parts,
  ...m4Parts,
  ...m5Parts,
} as const;
