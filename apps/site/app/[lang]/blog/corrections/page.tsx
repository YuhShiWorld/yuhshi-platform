import type { Metadata } from 'next';
import { company, ORIGIN, siteFolder } from '@yuhshi/registers';
import { blog } from '@yuhshi/registers/blog';
import { BlogFrame } from '../../../../components/Blog';
import { blogCorrections, dateOf } from '../../../../lib/blog';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  return { metadataBase: new URL(ORIGIN), title: `Corrections · ${blog.name.product} · ${company.name}`, alternates: { canonical: `${ORIGIN}${siteFolder(lang)}/blog/corrections` } };
}

/** Every post changed after publishing, with the date and what changed (B25). */
export default async function Corrections({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  const r = await blogCorrections();
  const list = r?.data?.corrections;
  return (
    <BlogFrame lang={lang} title="Corrections">
      <p className="lead">Every {blog.name.product} post changed after it was published, newest first.</p>
      {!list ? (
        <p className="notice" role="status">This list can’t be reached right now. Try again in a moment.</p>
      ) : list.length ? (
        <ul className="blog-list">
          {list.map((c) => (
            <li key={c.slug} className="blog-card" data-part="card">
              <a href={`${siteFolder(lang)}/blog/${c.slug}`}>{c.title}</a>
              <p className="blog-meta">{dateOf(c.at, lang)} · {c.note}</p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="notice">No corrections so far.</p>
      )}
    </BlogFrame>
  );
}
