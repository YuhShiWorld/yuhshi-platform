import { TAGLINE } from '@yuhshi/contracts';
import { addresses, company, href, ORIGIN, pageHead } from '@yuhshi/registers';

/** /llms.txt: what YuhShi is and its public pages, for AI readers (Address Framework §7). From the registers alone; nothing people publish is listed here. */
export async function GET() {
  const pages = addresses.pages.filter((p) => p.status === 'live' && p.indexable && p.id !== 'home').map((p) => ({ head: pageHead(p.id), url: `${ORIGIN}${href(p.id)}` }));
  const text = `# ${company.name}\n\n> ${TAGLINE} ${pageHead('home').description}\n\n## Pages\n\n${pages.map((p) => `- [${p.head.title}](${p.url}): ${p.head.description}`).join('\n')}\n\n## More\n\n- [Every public page](${ORIGIN}/sitemap.xml)\n`;
  return new Response(text, { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
}
