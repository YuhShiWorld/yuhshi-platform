import type { Metadata } from 'next';
import { company, ORIGIN } from '@yuhshi/registers';
import { exhibitions as R } from '@yuhshi/registers/exhibitions';
import { PAGE } from '../../../components/Learn';
import page from '../../../components/learn.module.css';
import styles from '../../../components/portfolio.module.css';
import { PublicPage } from '../../../components/PublicPage';
import { dateOf } from '../../../lib/blog';
import { pictureOf, showList, showPathOf } from '../../../lib/exhibitions';
import { metadataFor } from '../../../lib/seo';

export const dynamic = 'force-dynamic';
type Props = { params: Promise<{ lang: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return metadataFor('exhibitions', (await params).lang);
}

/** yuhshi.com/exhibitions: the ones open now that their curators and makers want here, newest first. */
export default async function Exhibitions({ params }: Props) {
  const { lang } = await params;
  const d = (await showList())?.data ?? null;
  return (
    <PublicPage pageId="exhibitions" className={PAGE} lang={lang} title="Exhibitions">
      <div className={`${page.page} ${styles.portfolio}`}>
        <p className="lead">Small shows of works people made, put together around one idea. Walk through one at your own pace.</p>
        {!d ? <p className="notice" role="status">The exhibitions can’t be shown right now. Try again in a moment.</p> : !d.items.length ? <p className="notice" role="status">No exhibition is open here right now.</p> : (
          <ul className={styles.pieces}>
            {d.items.map((x, n) => (
              <li key={x.id} className="blog-card" data-part="card">
                <a href={showPathOf(x.id, lang)} tabIndex={-1} aria-hidden="true"><img src={pictureOf(x.id, x.cover.id, 1280)} width={x.cover.width} height={x.cover.height} alt="" loading={n ? 'lazy' : 'eager'} decoding="async" /></a>
                <h2 dir="auto"><a href={showPathOf(x.id, lang)}>{x.title}</a></h2>
                <p className="blog-meta">Put together by <bdi>@{x.by.username}</bdi>{x.closes ? ` · Open until ${dateOf(`${x.closes}T12:00:00.000Z`, lang)}` : ''}</p>
              </li>
            ))}
          </ul>
        )}
        <h2>Make one yourself</h2>
        <ul>
          <li>Choose {R.works.min} to {R.works.max} works from your portfolio.</li>
          <li>Ask for works by people you keep up with. Nothing hangs without their yes.</li>
          <li>Say what brings them together, and write a label for each.</li>
          <li>A person at {company.name} reads it before anyone sees it. It’s free.</li>
        </ul>
        <p><a className="button primary" href={`https://app.${new URL(ORIGIN).host}/world/explore/exhibitions`}>Open in {company.name}</a></p>
      </div>
    </PublicPage>
  );
}
