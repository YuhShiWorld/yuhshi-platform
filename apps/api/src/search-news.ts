/**
 * Tells search engines about pages that are new, changed or gone (Address Framework §7; registers/addresses.v1.json
 * searchNews). It reads yuhshi.com's own sitemap, which holds only pages anyone may find, so nothing private can slip out,
 * and no part of YuhShi has to remember to call it.
 */
import addresses from '../../../registers/addresses.v1.json';
import type { AppContext } from './server';

const S = addresses.searchNews;
const plain = (x: string) => x.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'");

/** The addresses in a sitemap, each with its last change where it says one. */
export function readSitemap(xml: string, origin: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const [, one] of xml.matchAll(/<url>([\s\S]*?)<\/url>/g)) {
    const url = plain(/<loc>([^<]+)<\/loc>/.exec(one!)?.[1]?.trim() ?? '');
    if (url === origin || url.startsWith(`${origin}/`)) out.set(url, /<lastmod>([^<]+)<\/lastmod>/.exec(one!)?.[1]?.trim() ?? '');
  }
  return out;
}

export async function tellSearchEngines(ctx: AppContext): Promise<number> {
  if (ctx.environment !== 'live') return 0;
  const res = await ctx.httpFetch(`${ctx.siteOrigin}/sitemap.xml`);
  if (!res.ok) return 0;
  const now = readSitemap(await res.text(), ctx.siteOrigin);
  // An empty sitemap is a fault, never a reason to say that everything is gone.
  if (!now.size) return 0;
  const told = new Map((await ctx.db.query<{ url: string; changed: string }>('SELECT url, changed FROM search_told')).map((r) => [r.url, r.changed]));
  const news = [...[...now].filter(([url, changed]) => told.get(url) !== changed).map(([url]) => url), ...[...told.keys()].filter((url) => !now.has(url))].slice(0, S.atOnce);
  if (!news.length) return 0;
  const host = new URL(ctx.siteOrigin).host;
  const sent = await ctx.httpFetch(S.to, { method: 'POST', headers: { 'content-type': 'application/json; charset=utf-8' }, body: JSON.stringify({ host, key: S.key, keyLocation: `${ctx.siteOrigin}/${S.key}.txt`, urlList: news }) });
  // Not taken: nothing is written down, so the next hour tries again.
  if (!sent.ok) return 0;
  const [kept, gone] = [news.filter((u) => now.has(u)), news.filter((u) => !now.has(u))];
  if (kept.length) await ctx.db.query('INSERT INTO search_told (url, changed) SELECT * FROM unnest($1::text[], $2::text[]) ON CONFLICT (url) DO UPDATE SET changed = EXCLUDED.changed', [kept, kept.map((u) => now.get(u)!)]);
  if (gone.length) await ctx.db.query('DELETE FROM search_told WHERE url = ANY($1::text[])', [gone]);
  return news.length;
}
