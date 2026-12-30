import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { company, ORIGIN, siteFolder } from '@yuhshi/registers';
import { BlogWords, JsonLd } from '../../../../components/Blog';
import styles from '../../../../components/company.module.css';
import { PAGE } from '../../../../components/Learn';
import page from '../../../../components/learn.module.css';
import { Mail } from '../../../../components/Mail';
import { PublicPage } from '../../../../components/PublicPage';
import { away } from '../../../../lib/addresses';
import { dateOf } from '../../../../lib/blog';
import { mailbox, storyOne, storyPath, WORD } from '../../../../lib/company';
import { cardOf } from '../../../../lib/card-link';

export const dynamic = 'force-dynamic';
type Props = { params: Promise<{ lang: string; story: string }> };
const load = async (slug: string) => (WORD.test(slug) ? storyOne(slug) : { status: 404, data: null });

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang, story } = await params;
  const x = (await load(story))?.data?.item;
  if (!x) return { metadataBase: new URL(ORIGIN), title: `Newsroom · ${company.name}`, robots: { index: false } };
  const url = `${ORIGIN}${storyPath(x.slug, 'en')}`;
  return { metadataBase: new URL(ORIGIN), title: `${x.title} · ${company.name} newsroom`, description: x.summary, alternates: { canonical: url }, openGraph: { type: 'article', siteName: company.name, title: x.title, description: x.summary, url, images: cardOf(url), locale: lang, publishedTime: x.shownAt } };
}

/** One story in the newsroom: the last approved words. Written in English, the binding one. */
export default async function StoryPage({ params }: Props) {
  const { lang, story } = await params;
  const r = await load(story);
  if (r && r.status !== 200 && !away(r)) notFound();
  const x = r?.data?.item;
  if (!x) return <PublicPage pageId="press" className={PAGE} lang={lang} title="Newsroom"><p className="notice" role="status">This story can’t be shown right now. Try again in a moment.</p></PublicPage>;
  const days = dateOf(x.shownAt, lang);
  const changed = x.changedAt ? dateOf(x.changedAt, lang) : null;
  return (
    <PublicPage pageId="press" className={PAGE} lang={lang} title={x.title} inside>
      <div className={`${page.page} ${styles.page}`} {...(lang === 'en' ? {} : { lang: 'en', dir: 'ltr' })}>
        <p className="blog-meta"><time dateTime={x.shownAt}>{days}</time>{changed ? <> · Updated <time dateTime={x.changedAt!}>{changed}</time></> : null}</p>
        <p className="lead">{x.summary}</p>
        <BlogWords words={x.words} lang={lang} />
        {x.post ? <p><a href={`${siteFolder(lang)}/blog/${x.post}`}>Read more in YuhBlog</a></p> : null}
        <h2>About YuhShi</h2>
        <p>{company.summary} {company.productOf}</p>
        {mailbox('press') ? <p>Journalists can write to <Mail id="press" />.</p> : null}
      </div>
      <JsonLd data={{ '@context': 'https://schema.org', '@type': 'NewsArticle', headline: x.title, description: x.summary, url: `${ORIGIN}${storyPath(x.slug, 'en')}`, inLanguage: 'en', datePublished: x.shownAt, dateModified: x.changedAt ?? x.shownAt, author: { '@id': `${ORIGIN}/#organization` }, publisher: { '@id': `${ORIGIN}/#organization` } }} />
    </PublicPage>
  );
}
