import type { Metadata } from 'next';
import { href } from '@yuhshi/registers';
import { halfName, TABLES } from '@yuhshi/registers/transparency';
import styles from '../../../components/company.module.css';
import { PAGE } from '../../../components/Learn';
import page from '../../../components/learn.module.css';
import { PublicPage } from '../../../components/PublicPage';
import { dateOf } from '../../../lib/blog';
import { metadataFor } from '../../../lib/seo';
import { reportList, reportPath } from '../../../lib/transparency';

export const dynamic = 'force-dynamic';
type Props = { params: Promise<{ lang: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return metadataFor('transparency', (await params).lang);
}

/** yuhshi.com/transparency: every report, newest first, and when the next one comes. */
export default async function Transparency({ params }: Props) {
  const { lang } = await params;
  const d = (await reportList())?.data ?? null;
  return (
    <PublicPage pageId="transparency" className={PAGE} lang={lang} title="Transparency reports">
      <div className={`${page.page} ${styles.page}`}>
        <p className="lead">Twice a year we say what people reported, what we removed and why.</p>
        {!d ? (
          <p className="notice" role="status">The reports can’t be shown right now. Try again in a moment.</p>
        ) : (
          <>
            {d.items.length ? (
              <ul className={styles.pair}>
                {d.items.map((x) => (
                  <li key={x.half} className="blog-card" data-part="card">
                    <h2><a href={reportPath(x.half, lang)}>{halfName(x.half)}</a></h2>
                    <p className="blog-meta">{dateOf(x.shownAt, lang)}{x.changedAt ? ` · Updated ${dateOf(x.changedAt, lang)}` : ''}</p>
                  </li>
                ))}
              </ul>
            ) : <p className="notice" role="status">There is no report yet.</p>}
            <p>The next one covers {halfName(d.next.half)}. It comes by {dateOf(`${d.next.by}T12:00:00.000Z`, lang)}.</p>
          </>
        )}
        <h2>What is in a report</h2>
        <ul>{TABLES.map((t) => <li key={t.id}>{t.title}</li>)}</ul>
        <h2>What is never in it</h2>
        <p>Nobody’s name, country or words. A number from 1 to 4 reads “fewer than 5”, so nobody can be found in it.</p>
        <p><a href={href('yuhsafe', lang)}>How YuhShi keeps people safe</a></p>
      </div>
    </PublicPage>
  );
}
