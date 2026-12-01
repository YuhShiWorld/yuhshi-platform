import { gift, giving, type Gift } from '@yuhshi/registers/gifts';

/** Which picture to show: the 3-second gift moment, the still (lists and galleries) or the Lite still. */
export type GiftArtVersion = 'moment' | 'still' | 'lite';
export type GiftTheme = 'light' | 'dark';

const key = {
  moment: { light: 'light', dark: 'dark' },
  still: { light: 'stillLight', dark: 'stillDark' },
  lite: { light: 'liteLight', dark: 'liteDark' },
} as const;

/** Path of a gift picture inside this package, e.g. `assets/art/wingspark-still-dark.svg`. */
export function giftArtPath(id: string, theme: GiftTheme, version: GiftArtVersion): string {
  const g: Gift = gift(id);
  return `assets/art/${g.art[key[version][theme]]}`;
}

/**
 * Picture for a place in the app. Lists and galleries show the still and play the moment
 * only on tap (L25); Lite mode always shows the Lite still; reduced motion never plays the moment.
 */
export function giftArtFor(
  id: string,
  opts: { theme: GiftTheme; place: 'list' | 'moment'; lite?: boolean; reducedMotion?: boolean },
): string {
  if (opts.lite) return giftArtPath(id, opts.theme, 'lite');
  const playing = opts.place === 'moment' && !opts.reducedMotion;
  return giftArtPath(id, opts.theme, playing ? 'moment' : 'still');
}

export type SoundName = keyof typeof giving.sounds;

/** The two files of a sound: AAC for iPhone and older Android, Opus for the web and newer Android. */
export function soundPaths(name: SoundName): { aac: string; opus: string } {
  const files = giving.sounds[name].files;
  const aac = files.find((f) => f.endsWith('.m4a'));
  const opus = files.find((f) => f.endsWith('.ogg'));
  if (!aac || !opus) throw new Error(`Sound ${name} needs both formats`);
  return { aac: `assets/sounds/${aac}`, opus: `assets/sounds/${opus}` };
}

/** The sound a gift plays: its collection's sound. */
export function giftSound(id: string): { aac: string; opus: string } {
  return soundPaths(gift(id).sound as SoundName);
}
