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
  day: {
    sky: '#0B0C18', skyImage: 'radial-gradient(120% 70% at 50% 0%, #2A1F6E 0%, #151433 45%, #0B0C18 100%)',
    twinkles: ['#FFFFFF', '#BFB6FF', '#7FF0DF', '#FFC08A'], twinkleMs: 3200,
    title: '#FFFFFF', titleImage: 'linear-gradient(90deg, #B9AEFF, #FFFFFF 35%, #7FF0DF 70%, #FFC08A)', edge: '#7FF0DF',
    main: '#5141D7', mainImage: 'linear-gradient(100deg, #5141D7 0%, #6A50DF 60%, #0F8577 100%)',
    glass: 'rgba(255, 255, 255, 0.06)', glassLine: 'rgba(255, 255, 255, 0.14)', tileImage: 'linear-gradient(180deg, #2B2170, #17163A)',
    track: 'rgba(255, 255, 255, 0.14)', trackImage: 'linear-gradient(90deg, #FF8A3D, #20C6B2 50%, #7860E8)', trackHeight: 14, knob: 22,
    ray: '#BFB6FF', rayOpacity: 0.1, raysMs: 30_000,
    globe: { sea: ['#3A2F8F', '#120F33'], edge: '#4B3FB0', dot: '#BFB6FF', halo: '#7860E8', route: ['#20C6B2', '#FFFFFF', '#FF8A3D'], white: '#FFFFFF' }, globeSize: 292, routeMs: 3000, pulseMs: 2400,
    ink: '#17192A', stamp: 220, stampSmall: 72, badge: 26,
    twoColumns: 860, sideBySide: 560, heroMin: 420,
  },
} as const;
