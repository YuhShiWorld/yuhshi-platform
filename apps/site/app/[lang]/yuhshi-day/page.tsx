import type { Metadata } from 'next';
import { ORIGIN } from '@yuhshi/registers';
import { globeSvg } from '@yuhshi/registers/day-art';
import { dayFor } from '@yuhshi/registers/yuhshi-day';
import { parts } from '@yuhshi/tokens';
import { CountryFlag } from '../../../components/CountryFlag';
import { DayCount } from '../../../components/DayCount';
import styles from '../../../components/day.module.css';
import { PublicPage } from '../../../components/PublicPage';
import { publicFetch } from '../../../lib/addresses';
import { metadataFor } from '../../../lib/seo';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  return metadataFor('yuhshi-day', (await params).lang);
}

const D = parts.day;
/** yuhshi.com/yuhshi-day (registers/yuhshi-day.v1.json): when it is where the reader lives, and what the world did last time. */
export default async function YuhShiDay({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  const recap = (await publicFetch<{ recap: { year: number; countries: string[] } | null }>('/v1/public/day'))?.data?.recap ?? null;
  const names = new Intl.DisplayNames(lang, { type: 'region' });
  const now = new Date();
  const colours = { '--day-sky': D.sky, '--day-sky-image': D.skyImage, '--day-title': D.titleImage, '--day-edge': D.edge, '--day-tile': D.tileImage, '--day-line': D.glassLine, '--day-main': D.main, '--day-main-image': D.mainImage, '--day-white': D.title } as React.CSSProperties;
  return (
    <PublicPage pageId="yuhshi-day" className={`facts blog-page ${styles.page}`} lang={lang} title="YuhShi Day">
      <div className={styles.hero} style={colours} data-part="card">
        <div className={styles.globe} aria-hidden="true" dangerouslySetInnerHTML={{ __html: globeSvg(D.globe as unknown as Parameters<typeof globeSvg>[0]) }} />
        <div className={styles.words}>
          <p className={styles.edge}>World Exchange Day</p>
          <p className={styles.title}>YuhShi Day</p>
          <p>One day a year when the whole world opens up to you. Meet anyone, anywhere, person to person.</p>
          <DayCount lang={lang} start={dayFor(now, 'UTC').date} now={now.toISOString()} />
          <p className={styles.links}>
            <a className={styles.main} href={`https://app.${new URL(ORIGIN).host}/world/yuhshi-day`}>Open in YuhShi</a>
            <a className={styles.glass} href="/yuhshi-day.ics">Add to calendar</a>
          </p>
        </div>
      </div>
      <h2>How the day works</h2>
      <ul>
        <li>It is the second Saturday of October, from midnight to midnight where you live. It travels round the world for about 49 hours, from Kiribati to American Samoa.</li>
        <li>Finish one exchange with someone new in another country and this year’s stamp is yours. It comes once a year and can’t be bought.</li>
        <li>There are events, world missions, taster lessons from teachers who choose to share them, and things made around the world.</li>
        <li>YuhShi Day is for adults, and every safety tool stays on. Nobody is counted, ranked or named a winner.</li>
      </ul>
      {recap ? (
        <>
          <h2>YuhShi Day {recap.year}</h2>
          <p>People in these countries met someone new.</p>
          <ul className={styles.countries}>
            {recap.countries.map((c) => <li key={c}><CountryFlag code={c} /> {names.of(c) ?? c}</li>)}
          </ul>
        </>
      ) : null}
    </PublicPage>
  );
}
