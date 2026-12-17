/**
 * GIF partners (owner, 2026-12-17: "Add all free partners. No paid", then "Only free and no ads"): KLIPY only, free
 * and without ads (its Ads API is never called). GIPHY is out (its API is paid and its free SDK shows sponsored GIFs);
 * Tenor's API closed on 30 June 2026.
 * YuhShi's server asks the partner on people's behalf, with an opaque id that is not their YuhShi id, so the partner
 * never learns who searches; the safe content filter is always on, and YuhShi's own blocked words apply before any
 * search leaves YuhShi.
 */
export type Gif = { partner: string; id: string; title: string; preview: { url: string; width: number; height: number }; full: { url: string; width: number; height: number } };

export interface GifPartner {
  id: string;
  /** The words shown beside the partner's GIFs ("Powered by KLIPY"). */
  credit: string;
  /** Hosts its GIF files come from; a sent GIF must come from one of them. */
  hosts: string[];
  search(q: string, o: { locale: string; page: number; perPage: number; customer: string }): Promise<Gif[]>;
  trending(o: { locale: string; page: number; perPage: number; customer: string }): Promise<Gif[]>;
}

type Fetch = (url: string, init?: { headers?: Record<string, string> }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

/** One file of a result: the smallest size and format that is wide enough, from KLIPY's `file`/`files` sizes. */
function pick(files: unknown, want: 'small' | 'large'): { url: string; width: number; height: number } | null {
  if (!files || typeof files !== 'object') return null;
  const sizes = want === 'small' ? ['sm', 'xs', 'md', 'hd'] : ['md', 'hd', 'sm', 'xs'];
  const formats = ['webp', 'gif', 'mp4'];
  const f = files as Record<string, Record<string, { url?: unknown; width?: unknown; height?: unknown }> | undefined>;
  for (const s of sizes) {
    for (const k of formats) {
      const x = f[s]?.[k];
      if (x && typeof x.url === 'string' && /^https:\/\//.test(x.url)) return { url: x.url, width: Number(x.width) || 0, height: Number(x.height) || 0 };
    }
  }
  return null;
}

/** KLIPY results as YuhShi GIFs; anything without a safe https file is left out. */
export function klipyResults(body: unknown): Gif[] {
  const data = (body as { data?: { data?: unknown[] } })?.data?.data;
  if (!Array.isArray(data)) return [];
  const out: Gif[] = [];
  for (const r of data as Array<Record<string, unknown>>) {
    const files = r.file ?? r.files;
    const preview = pick(files, 'small');
    const full = pick(files, 'large');
    const id = typeof r.slug === 'string' ? r.slug : typeof r.id === 'number' || typeof r.id === 'string' ? String(r.id) : null;
    if (!id || !preview || !full || !/^[A-Za-z0-9_-]{1,120}$/.test(id)) continue;
    out.push({ partner: 'klipy', id, title: typeof r.title === 'string' ? r.title.slice(0, 120) : '', preview, full });
  }
  return out;
}

export function klipyGifs(o: { apiKey: string; fetch: Fetch }): GifPartner {
  const base = `https://api.klipy.com/api/v1/${encodeURIComponent(o.apiKey)}/gifs`;
  const ask = async (path: string, q: Record<string, string | number>) => {
    const qs = new URLSearchParams(Object.entries({ ...q, rating: 'pg' }).map(([k, v]) => [k, String(v)]));
    const r = await o.fetch(`${base}/${path}?${qs}`);
    if (!r.ok) throw new Error(`KLIPY answered ${r.status}`);
    return klipyResults(await r.json());
  };
  return {
    id: 'klipy',
    credit: 'Powered by KLIPY',
    hosts: ['static.klipy.com', 'media.klipy.com', 'klipy.com'],
    search: (q, x) => ask('search', { q, page: x.page, per_page: x.perPage, customer_id: x.customer, locale: x.locale }),
    trending: (x) => ask('trending', { page: x.page, per_page: x.perPage, customer_id: x.customer, locale: x.locale }),
  };
}

/** For tests and the preview: a few GIFs from a test host, found by their titles. */
export function testGifs(): GifPartner {
  const all: Gif[] = ['Happy dance', 'Hello wave', 'Party time', 'Thank you', 'So good', 'Wow'].map((title, i) => ({
    partner: 'test',
    id: `test-${i}`,
    title,
    preview: { url: `https://gifs.test.yuhshi.com/${i}-sm.webp`, width: 200, height: 150 },
    full: { url: `https://gifs.test.yuhshi.com/${i}.webp`, width: 480, height: 360 },
  }));
  return {
    id: 'test',
    credit: 'Powered by TEST',
    hosts: ['gifs.test.yuhshi.com'],
    async search(q) {
      const t = q.toLowerCase();
      return all.filter((g) => g.title.toLowerCase().split(' ').some((w) => w.startsWith(t)));
    },
    async trending() {
      return all;
    },
  };
}
