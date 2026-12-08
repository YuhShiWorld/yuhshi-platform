import type { Metadata } from 'next';
import { planPrices, TAGLINE } from '@yuhshi/contracts';
import { countryName } from '@yuhshi/geo';
import { company, divisions, href, names } from '@yuhshi/registers';
import { BackLink } from '../../../components/BackLink';
import { Breadcrumbs } from '../../../components/Breadcrumbs';
import { Footer } from '../../../components/Footer';
import { metadataFor, structuredData } from '../../../lib/seo';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  return metadataFor('facts', lang);
}

/**
 * The public facts page (search visibility framework, section 5: AI answers): every fact is read from the registers
 * and contracts, so it can never drift from the product.
 */
export default async function Facts({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  const usd = (cents: number) =>
    new Intl.NumberFormat(lang, { style: 'currency', currency: 'USD', minimumFractionDigits: cents % 100 === 0 ? 0 : 2 }).format(cents / 100);
  const s = planPrices.pass;
  const firstCountries = new Intl.ListFormat(lang, { type: 'conjunction' }).format(company.foundingExchange.map((c) => countryName(c, lang)));
  const plan = (n: string) => names.names.find((x) => x.name === n)!;

  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <header className="top" data-part="top-bar">
        <a href={href('home', lang)} aria-label="YuhShi, Home">
          <picture>
            <source srcSet="/brand/yuhshi-logo-dark.svg" media="(prefers-color-scheme: dark)" />
            <img src="/brand/yuhshi-logo-light.svg" alt="YuhShi" height={36} />
          </picture>
        </a>
      </header>
      <main id="main">
        <section className="facts" aria-labelledby="facts-title">
          <BackLink pageId="facts" lang={lang} />
          <Breadcrumbs pageId="facts" lang={lang} />
          <h1 id="facts-title">Facts about YuhShi</h1>
          <dl>
            <dt>What YuhShi is</dt>
            <dd>{company.summary}</dd>
            <dt>Who runs it</dt>
            <dd>{company.productOf}</dd>
            <dt>Tagline</dt>
            <dd>{TAGLINE}</dd>
            <dt>How to say it</dt>
            <dd>
              {names.platform.spoken.respelling} ({names.platform.spoken.ipa})
            </dd>
            <dt>Who can join</dt>
            <dd>Adults only: everyone is 18 or older, and nobody can meet, exchange or message others until they pass an age check.</dd>
            <dt>Where it is open</dt>
            <dd>
              {company.statusWords} The first countries planned are {firstCountries}.
            </dd>
            <dt>Official website</dt>
            <dd>
              <a href={href('home', lang)}>yuhshi.com</a>
            </dd>
          </dl>

          <h2>What you can do on YuhShi</h2>
          <ul className="fact-list">
            {divisions().map((d) => (
              <li key={d.name}>
                <strong>
                  {d.name} ({d.plainWord})
                </strong>
                : {d.description}
              </li>
            ))}
          </ul>

          <h2>Plans and prices</h2>
          <p>Prices in US dollars. In each country, prices are adjusted to local buying power.</p>
          <ul className="fact-list">
            <li>
              <strong>{plan('YuhPass').name}</strong> ({plan('YuhPass').plainWord}): Free {usd(s.free.monthly)}; Plus {usd(s.plus.monthly)} a month or {usd(s.plus.yearly)} a year; Pro{' '}
              {usd(s.pro.monthly)} a month or {usd(s.pro.yearly)} a year; Max {usd(s.max.monthly)} a month or {usd(s.max.yearly)} a year; Fam, {s.fam.seats} people each with Max,{' '}
              {usd(s.fam.monthly)} a month or {usd(s.fam.yearly)} a year; Life {usd(s.life.once)} once ({usd(s.life.founders)} for the first {s.life.foundersLimit.toLocaleString(lang)} members).
            </li>
            <li>
              <strong>{plan('YuhOrg').name}</strong> ({plan('YuhOrg').plainWord}): Team {usd(planPrices.org.team.perSeatMonthly)} and Business {usd(planPrices.org.business.perSeatMonthly)} per person a
              month; Enterprise priced with each organisation.
            </li>
          </ul>
        </section>
      </main>
      <Footer lang={lang} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData('facts', lang)) }} />
    </>
  );
}
