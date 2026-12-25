/** Shared part values of build session M4 (YuhLearn and YuhExplore), joined into `parts` (rule 14). Only session M4 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself. */
export const m4Parts = {
  /**
   * YuhLearn: a lesson or course in a list is a picture at 16:9 (`thumb` wide) beside its words, stacked where room is
   * short (`stackBelow`); the lesson's player keeps the video's shape up to `playerShare` of the window's height.
   * Plain numbers on the 4-point grid: this file is read before `space` and `radius` exist.
   */
  learn: { thumb: 144, thumbRadius: 12, stackBelow: 300, playerShare: 0.56, playerMin: 180, progress: 4 },
  /**
   * YuhShi Day (Master Blueprint L37, the approved boards): one night sky with quiet twinkles, the globe, the title's
   * gradient and glass cards. `edge` is the small line over a title; `ink` the year on the stamp's white. The loops are
   * ambient (they never answer a tap) and stop with reduced motion.
   */
  passport: {
    /** Inviting friends (registers/invites.v1.json): the passport's covers. White lines read on every one. */
    width: 168, small: 72, covers: {
      plain: { from: '#5141D7', to: '#2A1F6E', line: '#FFFFFF', soft: '#BFB6FF' }, dawn: { from: '#5B2A86', to: '#C2482E', line: '#FFFFFF', soft: '#FFC08A' },
      sky: { from: '#0B1E3F', to: '#2B2170', line: '#FFFFFF', soft: '#7FF0DF' }, waves: { from: '#0B5E57', to: '#123B66', line: '#FFFFFF', soft: '#7FF0DF' }, weave: { from: '#7A2E1D', to: '#3A1B52', line: '#FFFFFF', soft: '#F5B942' },
      /** The covers everyone has in YuhPassport (registers/passport.v1.json), beside the plain one. */
      teal: { from: '#147E71', to: '#0B4540', line: '#FFFFFF', soft: '#9BE8DC' }, coral: { from: '#C2412F', to: '#6E1F2A', line: '#FFFFFF', soft: '#FFC3B8' },
      amber: { from: '#8F6410', to: '#4D330A', line: '#FFFFFF', soft: '#FBDD9A' }, blue: { from: '#2F6AD0', to: '#173A78', line: '#FFFFFF', soft: '#BAD3FF' }, violet: { from: '#7860E8', to: '#3B2A8C', line: '#FFFFFF', soft: '#D9D1FF' },
    },
  },
  /** Swap Games (registers/swap-games.v1.json): the drawing paper (4:3), its colour dots, and the moment card (4:5) shared at the end. */
  swap: { paperAspect: 4 / 3, paperMax: 420, dot: 28, cardMax: 320, cardAspect: 4 / 5, cardFlag: 64, cardFlagSmall: 44, cardSmallBelow: 300, card: { from: '#2A1F6E', middle: '#5141D7', to: '#0B5E57', ink: '#FFFFFF', soft: '#BFB6FF', line: '#7FF0DF' } },
  /** Asking the room and watch parties (registers/live-moments.v1.json): the glass card's share of the room at most, and the shared video's. */
  liveMoments: { cardMax: 520, cardShare: '45%', videoShare: 0.42, videoShareBeside: 0.6, videoMin: 120, besideFrom: 900, gameFlag: 56 },
  /** YuhDuet (registers/duets.v1.json): the frame's corners, the shape below which both start side by side, and the width of its tools. */
  duet: { radius: 16, besideBelow: 0.8, toolsMax: 480 },
  /** Lenses (registers/lenses.v1.json): what stands behind a lens's small picture, and the someone in a background's. */
  lens: { person: '#FFFFFF', back: '#3A3266', backImage: 'linear-gradient(160deg, #5B527F, #2A2547)' },
  /** Wings (registers/turn-wings.v1.json): a gesture's size in a turn and in the list, and how long it plays, once (the prompt timing). */
  wings: { size: 48, tile: 40, tileMin: 140, playMs: 1400 },
  /** Spin the World and the world quiz (registers/world-games.v1.json): the globe, the flag that lands on it, and a question's flag. */
  worldGames: { globe: 220, globeSmall: 160, flag: 96, askFlag: 120, flickMs: 90 },
  day: {
    sky: '#0B0C18', skyImage: 'radial-gradient(120% 70% at 50% 0%, #2A1F6E 0%, #151433 45%, #0B0C18 100%)',
    twinkles: ['#FFFFFF', '#BFB6FF', '#7FF0DF', '#FFC08A'], twinkleMs: 3200,
    title: '#FFFFFF', titleImage: 'linear-gradient(90deg, #B9AEFF, #FFFFFF 35%, #7FF0DF 70%, #FFC08A)', edge: '#7FF0DF',
    main: '#5141D7', mainImage: 'linear-gradient(100deg, #5141D7 0%, #6A50DF 60%, #0F8577 100%)',
    glass: 'rgba(255, 255, 255, 0.06)', glassLine: 'rgba(255, 255, 255, 0.14)', tileImage: 'linear-gradient(180deg, #2B2170, #17163A)',
    track: 'rgba(255, 255, 255, 0.14)', trackImage: 'linear-gradient(90deg, #FF8A3D, #20C6B2 50%, #7860E8)', trackHeight: 14, knob: 22,
    ray: '#BFB6FF', rayOpacity: 0.1, raysMs: 30_000,
    /** The slow ring round the emblem on the day (L37): its size against the logo's height, its line, one turn. The emblem itself never changes. */
    ring: { size: 1.5, line: 0.055, ms: 24_000, colours: ['#5141D7', '#7860E8', '#20C6B2', '#FF8A3D'] },
    globe: { sea: ['#3A2F8F', '#120F33'], edge: '#4B3FB0', dot: '#BFB6FF', halo: '#7860E8', route: ['#20C6B2', '#FFFFFF', '#FF8A3D'], white: '#FFFFFF' }, globeSize: 292, routeMs: 3000, pulseMs: 2400,
    ink: '#17192A', stamp: 220, stampSmall: 72, badge: 26,
    twoColumns: 860, sideBySide: 560, heroMin: 420,
  },
} as const;
