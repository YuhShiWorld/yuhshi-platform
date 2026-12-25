/**
 * Epidemic Sound's Partner Content API (registers/music.v1.json sources.epidemic), asked only by YuhShi's server. The key
 * is a bearer token from the vault; every call names the person with a code made for them (x-partner-user-id), never
 * who they are. Tracks that can only be heard (isPreviewOnly) are left out, so whatever is shown can be used.
 */
import { music, trackKey, type PartnerTrack } from '@yuhshi/registers/music';

const E = music.sources.epidemic;
export type MusicFetch = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown>; arrayBuffer(): Promise<ArrayBuffer>; headers: { get(name: string): string | null } }>;

export interface MusicEvent {
  customer: string;
  at: string;
  trackId: string;
  type: 'trackPreviewed' | 'trackDownloaded';
}

export interface MusicPartner {
  id: 'epidemic';
  credit: string;
  search(o: { term: string; mood: string | null; page: number; customer: string }): Promise<{ tracks: PartnerTrack[]; more: boolean }>;
  /** A short-lived HLS address to listen to a track before using it. */
  hear(id: string, customer: string): Promise<{ url: string; expires: string }>;
  /** The track's MP3, fetched only when a person adds it: a link that lasts until `expires`. */
  use(id: string, customer: string): Promise<{ url: string; expires: string }>;
  report(events: MusicEvent[]): Promise<void>;
}

type Raw = {
  id?: unknown;
  title?: unknown;
  mainArtists?: unknown;
  featuredArtists?: unknown;
  length?: unknown;
  moods?: unknown;
  images?: unknown;
  isExplicit?: unknown;
  isPreviewOnly?: unknown;
};

const strings = (x: unknown): string[] => (Array.isArray(x) ? x.filter((s): s is string => typeof s === 'string' && !!s.trim()).map((s) => s.trim().slice(0, 80)) : []);
const https = (x: unknown): string | null => (typeof x === 'string' && /^https:\/\/[^\s]+$/.test(x) ? x : null);

/** Epidemic Sound tracks as YuhShi keeps them; anything unusable or oddly shaped is left out. */
export function epidemicTracks(body: unknown): PartnerTrack[] {
  const list = (body as { tracks?: unknown })?.tracks;
  if (!Array.isArray(list)) return [];
  const out: PartnerTrack[] = [];
  for (const r of list as Raw[]) {
    if (typeof r.id !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(r.id)) continue;
    if (r.isPreviewOnly === true || typeof r.title !== 'string' || !r.title.trim()) continue;
    const seconds = Number(r.length);
    if (!Number.isFinite(seconds) || seconds <= 0) continue;
    const moods = Array.isArray(r.moods) ? (r.moods as Array<{ name?: unknown }>).map((m) => (typeof m?.name === 'string' ? m.name.trim().toLowerCase() : '')).filter(Boolean) : [];
    const images = (r.images ?? {}) as Record<string, unknown>;
    out.push({
      key: trackKey('epidemic', r.id),
      source: 'epidemic',
      title: r.title.trim().slice(0, 120),
      artists: [...strings(r.mainArtists), ...strings(r.featuredArtists)].slice(0, 4),
      seconds: Math.round(seconds),
      mood: moods[0] ?? null,
      cover: https(images.S) ?? https(images.M) ?? https(images.default),
      explicit: r.isExplicit === true,
    });
  }
  return out;
}

export function epidemicSound(o: { apiKey: string; fetch: MusicFetch; base?: string }): MusicPartner {
  const base = o.base ?? E.base;
  const headers = (customer?: string): Record<string, string> => ({ accept: 'application/json', authorization: `Bearer ${o.apiKey}`, ...(customer ? { 'x-partner-user-id': customer } : {}) });
  const get = async (path: string, customer: string) => {
    const r = await o.fetch(`${base}${path}`, { headers: headers(customer) });
    if (!r.ok) throw new Error(`Epidemic Sound answered ${r.status}`);
    return r.json();
  };
  const link = (body: unknown) => {
    const b = body as { url?: unknown; expires?: unknown };
    const url = https(b?.url);
    if (!url || typeof b.expires !== 'string') throw new Error('Epidemic Sound sent no link');
    return { url, expires: b.expires };
  };
  return {
    id: 'epidemic',
    credit: E.credit,
    async search({ term, mood, page, customer }) {
      const limit = term ? E.search.limit : E.browse.limit;
      const q = new URLSearchParams({ limit: String(limit), offset: String((Math.max(1, page) - 1) * limit) });
      if (term) q.set('term', term.slice(0, E.search.termMax));
      if (mood) q.append('mood', mood);
      const body = await get(`${term ? E.search.path : E.browse.path}?${q}`, customer);
      const tracks = epidemicTracks(body);
      return { tracks, more: !!(body as { links?: { next?: unknown } })?.links?.next };
    },
    hear: async (id, customer) => link(await get(E.hear.path.replace('{id}', encodeURIComponent(id)), customer)),
    use: async (id, customer) => link(await get(`${E.use.path.replace('{id}', encodeURIComponent(id))}?format=${E.use.format}&quality=${E.use.quality}`, customer)),
    async report(events) {
      if (!events.length) return;
      const body = { events: events.map((e) => ({ userId: e.customer, timestamp: e.at, userConnected: false, analyticsEvent: { trackId: e.trackId, type: e.type, ...(e.type === 'trackDownloaded' ? { format: E.use.format, quality: E.use.quality } : {}) } })) };
      const r = await o.fetch(`${base}${E.report.path}`, { method: 'POST', headers: { ...headers(), 'content-type': 'application/json' }, body: JSON.stringify(body) });
      if (!r.ok) throw new Error(`Epidemic Sound answered ${r.status}`);
    },
  };
}
