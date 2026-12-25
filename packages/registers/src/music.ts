// Music from partners (registers/music.v1.json): which sources Add sound lists, and how a partner track is named.
import register from '../../../registers/music.v1.json';

export const music = register;
export type PartnerSource = 'epidemic' | 'pixabay';
export type MusicSource = 'yuhshi' | PartnerSource;
export const partnerSources = register.order.filter((s): s is PartnerSource => s === 'epidemic' || s === 'pixabay');
/** The words beside a partner's tracks ("Music from Epidemic Sound"). */
export const creditOf = (s: PartnerSource): string => register.sources[s].credit;

/** A partner track as YuhShi keeps it: the key is `{source}:{id}`, so the source is never guessed. */
export interface PartnerTrack {
  key: string;
  source: PartnerSource;
  title: string;
  artists: string[];
  seconds: number;
  mood: string | null;
  cover: string | null;
  explicit: boolean;
}

export const trackKey = (source: PartnerSource, id: string) => `${source}:${id}`;

/** The source and the partner's own id from a key, or null when it isn't one of ours. */
export function readTrackKey(key: string): { source: PartnerSource; id: string } | null {
  const m = /^([a-z]+):([A-Za-z0-9_-]{1,80})$/.exec(key);
  if (!m || !(partnerSources as readonly string[]).includes(m[1]!)) return null;
  return { source: m[1] as PartnerSource, id: m[2]! };
}

/** How a track is credited wherever it shows: "Title · Artist", the artists joined as the reader's language joins them. */
export function trackLine(t: { title: string; artists: string[] }, lang = 'en'): string {
  const who = t.artists.length ? new Intl.ListFormat(lang, { style: 'short', type: 'conjunction' }).format(t.artists) : '';
  return who ? `${t.title} · ${who}` : t.title;
}

/** Whether a Pixabay address is a music page, or the track's file, on Pixabay's own hosts. */
export const pixabayPage = (url: string) => new RegExp(register.sources.pixabay.pagePattern).test(url);
export const pixabayFile = (url: string) => new RegExp(register.sources.pixabay.filePattern).test(url);
