/** Search engines hear about new, changed and removed pages, from the public sitemap alone. */
import { expect, it } from 'vitest';
import { migrate, pgliteDb } from '@yuhshi/db';
import { readSitemap, tellSearchEngines } from '../src/search-news';

const map = (pages: Record<string, string>) => `<urlset>${Object.entries(pages).map(([p, at]) => `<url><loc>https://yuhshi.com${p}</loc>${at ? `<lastmod>${at}</lastmod>` : ''}</url>`).join('')}</urlset>`;

it('reads only yuhshi.com’s own addresses', () => {
  const xml = '<url><loc>https://yuhshi.com/market?a=1&amp;b=2</loc></url><url><loc>https://yuhshi.com.example/x</loc></url>';
  expect([...readSitemap(xml, 'https://yuhshi.com').keys()]).toEqual(['https://yuhshi.com/market?a=1&b=2']);
});

it('tells what is new, changed or gone, once, and only on the live service', async () => {
  const db = await pgliteDb();
  await migrate(db);
  let pages: Record<string, string> = { '/': '', '/blog/hello': '2026-12-25' };
  let up = true;
  const sent: string[][] = [];
  const httpFetch = async (url: string, init?: RequestInit) => {
    if (url.endsWith('/sitemap.xml')) return new Response(map(pages));
    if (!up) return new Response('', { status: 503 });
    sent.push((JSON.parse(String(init!.body)) as { urlList: string[] }).urlList.map((u) => u.slice('https://yuhshi.com'.length)));
    return new Response('');
  };
  const ctx = (environment: string) => ({ db, environment, siteOrigin: 'https://yuhshi.com', httpFetch }) as never;
  expect(await tellSearchEngines(ctx('test'))).toBe(0);
  up = false;
  expect(await tellSearchEngines(ctx('live'))).toBe(0);
  up = true;
  for (const next of [pages, pages, { '/': '', '/blog/hello': '2026-12-26' }, { '/': '' }, {}]) {
    pages = next;
    await tellSearchEngines(ctx('live'));
  }
  expect(sent).toEqual([['/', '/blog/hello'], ['/blog/hello'], ['/blog/hello']]);
}, 30_000);
