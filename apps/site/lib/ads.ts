import { publicFetch } from './addresses';

/**
 * YuhShi's public Ads Library (registers/ads.v1.json library): every ad running now or in the last 90 days, who runs it,
 * since when and where. Never a count, a price, who saw it or anything about anyone.
 */
export type LibraryAd = {
  id: string;
  by: string;
  format: string;
  headline: string;
  words: string;
  lang: string;
  since: string;
  running: boolean;
  countries: string[];
  /** Left out, when it shows everywhere else. */
  countriesOut?: string[];
  places: string[];
  picture: string | null;
  video: string | null;
  host: string | null;
};

/** The words of the search, of at most 80 letters; a country only as its two-letter code. */
export function libraryQuery(q: { q?: string; country?: string; cursor?: string }): string {
  const p = new URLSearchParams();
  const words = (q.q ?? '').trim().slice(0, 80);
  if (words) p.set('q', words);
  if (q.country && /^[A-Z]{2}$/.test(q.country)) p.set('country', q.country);
  if (q.cursor && /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(q.cursor)) p.set('cursor', q.cursor);
  return p.size ? `?${p}` : '';
}
export const libraryList = (q: { q?: string; country?: string; cursor?: string }) => publicFetch<{ ads: LibraryAd[]; next: string | null }>(`/v1/public/ads${libraryQuery(q)}`);

/** An ad's id as the API writes it (adv_ and 26 letters of a ULID). */
export const isAdId = (id: string) => /^adv_[0-9A-HJKMNP-TV-Z]{26}$/.test(id);

const FORMAT: Record<string, string> = {
  photo: 'Photo', video: 'Video', carousel: 'Carousel', collection: 'Collection', slideshow: 'Slideshow', boost: 'Boosted YuhGlint', shop: 'Shop', lead: 'Form', message: 'Conversation', yarn: 'Between YuhYarns', instream: 'In a long video',
  glint: 'Sponsored YuhGlint', vista: 'Wide video', listing: 'YuhMarket listing', event: 'YuhEvent', lesson: 'YuhLesson or YuhShi Course', app: 'YuhStore app', service: 'YuhWork service', experience: 'YuhExplore experience',
  post: 'Post', window: 'Country window', search: 'Search', break: 'Between matches', mission: 'Mission', today: 'Phrase of the day sponsor', letter: 'YuhLetter sponsor',
};
const PLACE: Record<string, string> = {
  home: 'YuhHome', sets: 'YuhVids', watch: 'YuhVista', end: 'End of a set', yarns: 'Between YuhYarns', instream: 'Inside long videos', market: 'YuhMarket', events: 'YuhEvents', learn: 'YuhLearn', store: 'YuhStore', work: 'YuhWork', explore: 'YuhExplore',
  kin: 'YuhKin', space: 'YuhSpace', country: 'Country pages', search: 'Search', hop: 'YuhHop', missions: 'YuhMissions', today: 'YuhWorld today', letter: 'YuhLetter',
};
export const formatWord = (f: string) => FORMAT[f] ?? 'Ad';
export const placeWords = (places: string[]): string[] => places.map((p) => PLACE[p]).filter((p): p is string => !!p);
