import type { ReactNode } from 'react';
import { countriesAlphabetical, countryName } from '@yuhshi/geo';
import { href } from '@yuhshi/registers';
import { pricesFor, type Prices } from '../lib/pricing';
import { PriceCountry } from './PriceCountry';
import { PublicPage } from './PublicPage';
import styles from './pricing.module.css';

export type PriceProps = { params: Promise<{ lang: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

/** What the price pages share: whose prices these are, said plainly, and what is true of every plan. */
export async function PricePage({ params, searchParams, pageId, title, lead, children }: PriceProps & { pageId: string; title: string; lead: string; children: (p: Prices, lang: string) => ReactNode }) {
  const { lang } = await params;
  const asked = (await searchParams).country;
  const p = await pricesFor(lang, typeof asked === 'string' ? asked : undefined);
  const place = p.country ? countryName(p.country, lang) : null;
  return (
    <PublicPage pageId={pageId} lang={lang} title={title}>
      <div className={styles.page}>
        <p className="lead">{lead}</p>
        <form className={styles.country} method="get" action={href(pageId, lang)}>
          <PriceCountry key={p.country ?? ''} chosen={p.country} countries={countriesAlphabetical(lang).map(({ code, name }) => ({ code, name }))} />
        </form>
        <p className="notice" role="status">
          {!place
            ? 'These prices are in US dollars. In many countries they are lower. Choose yours to see what you would pay.'
            : p.dollars
              ? `Prices for ${place}, in US dollars for now.`
              : `Prices for ${place}. They follow the exchange rate, and the button you pay with always shows the exact amount.`}
        </p>
        {children(p, lang)}
        <h2>True of every plan and extra</h2>
        <ul className="fact-list">
          <li>Nothing renews by itself unless you switch that on. YuhShi tells you before each payment, and turning it off is one tap.</li>
          <li>If a plan ends, everything you made stays yours, and you go on with YuhPass Free.</li>
          <li>Tax is added where the law asks for it. You see the whole amount before you pay.</li>
          <li>Paying opens country by country, and some features do too. YuhShi shows what is open where you are.</li>
        </ul>
      </div>
    </PublicPage>
  );
}

/** One plan or extra. They all look the same: none is pushed. */
export function PriceCard({ name, prices, points, note, children }: { name: string; prices: string[]; points: string[]; note?: string; children?: ReactNode }) {
  return (
    <li className={styles.card} data-part="card">
      <h2>{name}</h2>
      {prices.map((x) => <p key={x} className={styles.price}>{x}</p>)}
      {note ? <p className="note">{note}</p> : null}
      <ul>{points.map((x) => <li key={x}>{x}</li>)}</ul>
      {children}
    </li>
  );
}
