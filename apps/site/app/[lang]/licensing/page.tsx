import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { words } from '@yuhshi/i18n';
import { href, ORIGIN } from '@yuhshi/registers';
import { licenceNumber, licensing as R, market as M } from '@yuhshi/registers/market';
import { LicenceArt, LicenceSays } from '../../../components/Licences';
import { PAGE } from '../../../components/Learn';
import page from '../../../components/learn.module.css';
import styles from '../../../components/licensing.module.css';
import { PublicPage } from '../../../components/PublicPage';
import { metadataFor } from '../../../lib/seo';

type Props = { params: Promise<{ lang: string }>; searchParams: Promise<{ number?: string | string[] }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return metadataFor('licensing', (await params).lang);
}

/** yuhshi.com/licensing (registers/market.v1.json licensing): the three licences, one of its own, and checking one. Never a price or a count. */
export default async function LicensingPage({ params, searchParams }: Props) {
  const { lang } = await params;
  const { number } = await searchParams;
  // The form works without scripts: whatever was written goes on to that licence's own page, which says if there is nothing to show.
  if (number !== undefined) redirect(`/licence/${encodeURIComponent((licenceNumber(String(number)) ?? 'none').toLowerCase())}`);
  const w = words(lang);
  return (
    <PublicPage pageId="licensing" className={PAGE} lang={lang} title="Use it with a clear yes">
      <div className={page.page}>
        <div className={styles.band}>
          <p>Music, photos, patterns and more from makers around the world, each with a licence you can read in a minute and prove to anyone.</p>
          <LicenceArt />
        </div>
        <h2>Which licence do you need?</h2>
        <ul className={styles.kinds}>
          {M.licenceTypes.map((t) => {
            const kind = t.id as keyof typeof R.says;
            return (
              <li key={t.id} className={styles.kind} data-part="card">
                <h3>{t.label.en}</h3>
                <p>{R.says[kind].line}</p>
                <LicenceSays kind={kind} />
              </li>
            );
          })}
        </ul>
        <h2>Need something else?</h2>
        <p>For a film, a large brand or to be the only one, ask the maker for a licence of its own. They name a price, and nothing is agreed before you pay in YuhShi. Makers choose for each item whether they take requests.</p>
        <h2>Check a licence</h2>
        <p>Every licence has a number that starts with {R.number.prefix}. Its holder decides whether it can be checked, and whether their name shows.</p>
        <form className={styles.check} method="get" action={href('licensing', lang)}>
          <label htmlFor="licence-number">Licence number</label>
          <input id="licence-number" name="number" type="search" required autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={20} pattern={`(${R.number.prefix}|${R.number.prefix.toLowerCase()})?[ \\-]?[A-Za-z0-9]{4}[ \\-]?[A-Za-z0-9]{4}`} title={`Write it as it stands on the licence: ${R.number.prefix}, then ${w.number(R.number.letters)} letters and numbers.`} />
          <button type="submit" className="button primary">Check</button>
        </form>
        <h2>What a licence is not</h2>
        <p>It doesn’t make you the item’s maker, and the item itself can’t be sold on or given away. If a payment goes back, its licence ends.</p>
        <div className={page.group}>
          <a className="button secondary" href={`https://app.${new URL(ORIGIN).host}/market/licensing`}>Find something in YuhShi</a>
          <p className={page.links}><a href={href('yuhmarket', lang)}>What is in YuhMarket</a></p>
        </div>
      </div>
    </PublicPage>
  );
}
