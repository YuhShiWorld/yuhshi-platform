import type { Metadata } from 'next';
import { TAGLINE } from '@yuhshi/contracts';
import { company, href, names } from '@yuhshi/registers';
import styles from '../../../components/company.module.css';
import { PAGE } from '../../../components/Learn';
import page from '../../../components/learn.module.css';
import { Mail } from '../../../components/Mail';
import { LogoFiles } from '../../../components/LogoFiles';
import { PublicPage } from '../../../components/PublicPage';
import { dateOf } from '../../../lib/blog';
import { mailbox, storyList, storyPath } from '../../../lib/company';
import { metadataFor } from '../../../lib/seo';

export const dynamic = 'force-dynamic';
type Props = { params: Promise<{ lang: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return metadataFor('press', (await params).lang);
}

/** yuhshi.com/newsroom: approved news only, facts from the registers, the official logos, and who answers journalists. */
export default async function Newsroom({ params }: Props) {
  const { lang } = await params;
  const r = await storyList();
  const stories = r?.data?.items ?? null;
  return (
    <PublicPage pageId="press" className={PAGE} lang={lang} title="Newsroom">
      <div className={`${page.page} ${styles.page}`}>
        <p className="lead">News from YuhShi, and what journalists need to write about it.</p>
        {mailbox('press') ? <p>Journalists can write to <Mail id="press" />. A person answers. Say when your deadline is.</p> : null}
        <h2>News</h2>
        {stories === null ? (
          <p className="notice" role="status">The news can’t be shown right now. Try again in a moment.</p>
        ) : stories.length ? (
          <ul className={styles.pair}>
            {stories.map((x) => (
              <li key={x.slug} className="blog-card" data-part="card">
                <h3><a href={storyPath(x.slug, lang)}>{x.title}</a></h3>
                <p>{x.summary}</p>
                <p className="blog-meta">{dateOf(x.shownAt, lang)}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="notice" role="status">No news yet. It shows here first.</p>
        )}
        <h2>In a few words</h2>
        <p>You can use this as it is:</p>
        <blockquote>{company.summary} {company.productOf}</blockquote>
        <dl className={styles.facts}>
          <dt>Written</dt><dd>YuhShi, with a capital Y and a capital S</dd>
          <dt>Said</dt><dd>“{names.platform.spoken.respelling}” ({names.platform.spoken.ipa})</dd>
          <dt>Tagline</dt><dd>{TAGLINE}</dd>
          <dt>Company</dt><dd>{company.parent}</dd>
          {company.status === 'prelaunch' ? <><dt>Open yet?</dt><dd>{company.statusWords}</dd></> : null}
        </dl>
        <p><a href={href('facts', lang)}>More facts about YuhShi</a></p>
        <h2>Logos</h2>
        <LogoFiles />
        <p><a href={href('brand', lang)}>Colours, words and more in the brand kit</a></p>
      </div>
    </PublicPage>
  );
}
