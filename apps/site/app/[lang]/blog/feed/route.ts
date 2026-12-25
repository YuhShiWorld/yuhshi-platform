import { ORIGIN, siteFolder } from '@yuhshi/registers';
import { blog } from '@yuhshi/registers/blog';
import { blogList } from '../../../../lib/blog';

export const dynamic = 'force-dynamic';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The YuhBlog feed (Atom), whole or for one topic, per language (B25). */
export async function GET(req: Request, { params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  const topic = new URL(req.url).searchParams.get('topic');
  const r = await blogList({ topic: topic && /^[a-z0-9-]{1,40}$/.test(topic) ? topic : undefined });
  if (!r?.data) return new Response('Unavailable', { status: 503 });
  const self = `${ORIGIN}${siteFolder(lang)}/blog/feed${topic ? `?topic=${topic}` : ''}`;
  const posts = r.data.posts.slice(0, blog.feeds.size);
  const updated = posts[0]?.updatedAt ?? posts[0]?.publishedAt ?? new Date(0).toISOString();
  const xml = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="${esc(lang)}">
  <title>${esc(blog.name.product)}</title>
  <id>${esc(self)}</id>
  <link rel="self" href="${esc(self)}"/>
  <link href="${esc(`${ORIGIN}${siteFolder(lang)}/blog`)}"/>
  <updated>${esc(updated)}</updated>
${posts
  .map((p) => `  <entry>
    <title>${esc(p.title)}</title>
    <id>${esc(`${ORIGIN}${siteFolder(lang)}/blog/${p.slug}`)}</id>
    <link href="${esc(`${ORIGIN}${siteFolder(lang)}/blog/${p.slug}`)}"/>
    <published>${esc(p.publishedAt ?? updated)}</published>
    <updated>${esc(p.updatedAt ?? p.publishedAt ?? updated)}</updated>
    <author><name>${esc(p.author)}</name></author>
    <summary>${esc(p.summary)}</summary>
  </entry>`)
  .join('\n')}
</feed>
`;
  return new Response(xml, { headers: { 'content-type': 'application/atom+xml; charset=utf-8', 'cache-control': 'public, max-age=600' } });
}
