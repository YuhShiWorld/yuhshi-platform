import rightsRegister from '../../../registers/rights.v1.json';

/**
 * The copyright check (owner, 2026-12-10; registers/rights.v1.json): how sound is fingerprinted and matched, the free
 * rights registry, where the check runs and the fixes people can make. Read by @yuhshi/sound-print, the server and the app.
 */
export const rights = rightsRegister;
export type RightsKind = keyof typeof rights.registry.kinds;
export type SoundFix = 'mute' | 'replace' | 'cut' | 'replaceAll';

/** A matching section of a sound, in its own seconds, as the server sends it. */
export interface SoundSection {
  from: number;
  to: number;
  song: string;
  title: string;
  artist: string;
  kind: RightsKind;
}

/** Sections that still need a fix (library songs are cleared and never block). */
export const blocking = (sections: readonly SoundSection[]) => sections.filter((s) => s.kind !== 'library');
