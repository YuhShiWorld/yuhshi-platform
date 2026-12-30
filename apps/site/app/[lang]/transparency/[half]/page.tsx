import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { company, ORIGIN } from '@yuhshi/registers';
import { csvOf, HALF_ID, halfName, transparency } from '@yuhshi/registers/transparency';
import { BlogWords } from '../../../../components/Blog';
import styles from '../../../../components/company.module.css';
import { PAGE } from '../../../../components/Learn';
import page from '../../../../components/learn.module.css';
import { PublicPage } from '../../../../components/PublicPage';
import own from '../../../../components/transparency.module.css';
import { away } from '../../../../lib/addresses';
import { dateOf } from '../../../../lib/blog';
import { reportOne, reportPath } from '../../../../lib/transparency';
import { cardOf } from '../../../../lib/card-link';

export const dynamic = 'force-dynamic';
type Props = { params: Promise<{ lang: string; half: string }> };
const load = async (half: string) => (HALF_ID.test(half) ? reportOne(half) : { status: 404, data: null });

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { half } = await params;
  const r = await load(half);
  const x = r?.data?.report;
  // While YuhShi's server is out of reach nothing is known, so search engines aren't told to forget the page.
  if (!x) return { metadataBase: new URL(ORIGIN), title: `Transparency reports · ${company.name}`, ...(away(r) ? {} : { robots: { index: false } }) };
  const title = `Transparency report, ${halfName(half)}`;
  const description = `What people reported on YuhShi from ${halfName(half)}, what we removed and why.`;
  const url = `${ORIGIN}${reportPath(half, 'en')}`;
  return { metadataBase: new URL(ORIGIN), title: `${title} · ${company.name}`, description, alternates: { canonical: url }, openGraph: { type: 'article', siteName: company.name, title, description, url, images: cardOf(url), publishedTime: x.shownAt } };
}

/** One half-year: the approved words, then the figures as tables, and the same figures as a file. */
export default async function ReportPage({ params }: Props) {
  const { lang, half } = await params;
  const r = await load(half);
  if (r && r.status !== 200 && !away(r)) notFound();
  const x = r?.data?.report;
  if (!x) return <PublicPage pageId="transparency" className={PAGE} lang={lang} title="Transparency reports"><p className="notice" role="status">This report can’t be shown right now. Try again in a moment.</p></PublicPage>;
  const number = new Intl.NumberFormat(lang);
  const say = (n: number | null) => (n === null ? `fewer than\u00a0${transparency.hideUnder}` : number.format(n));
  return (
    <PublicPage pageId="transparency" className={PAGE} lang={lang} title={halfName(half)} inside>
      <div className={`${page.page} ${styles.page}`} {...(lang === 'en' ? {} : { lang: 'en', dir: 'ltr' })}>
        <p className="blog-meta"><time dateTime={x.shownAt}>{dateOf(x.shownAt, lang)}</time>{x.changedAt ? <> · Updated <time dateTime={x.changedAt}>{dateOf(x.changedAt, lang)}</time></> : null}</p>
        {x.why ? <p className="notice">What changed: {x.why}</p> : null}
        <BlogWords words={x.words} lang={lang} />
        {x.tables.map((t) => (
          <section key={t.id} aria-labelledby={`t-${t.id}`}>
            <h2 id={`t-${t.id}`}>{t.title}</h2>
            <p className={own.about}>{t.about}</p>
            {t.lines.length ? (
              <table className={own.table} aria-labelledby={`t-${t.id}`}>
                <tbody>{t.lines.map((l) => <tr key={l.name}><th scope="row">{l.name}</th><td>{say(l.n)}</td></tr>)}</tbody>
                {t.total === undefined ? null : <tfoot><tr><th scope="row">Total</th><td>{say(t.total)}</td></tr></tfoot>}
              </table>
            ) : <p>None in these months.</p>}
          </section>
        ))}
        <p>Where a number is held back, a second one and the total are held back too, so it can’t be worked out.</p>
        <p><a className="button secondary" download={`yuhshi-transparency-${half}.csv`} href={`data:text/csv;charset=utf-8,${encodeURIComponent(csvOf(half, x.tables))}`}>Download the figures (CSV)</a></p>
      </div>
    </PublicPage>
  );
}
