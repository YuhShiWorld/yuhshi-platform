import type { Metadata } from 'next';
import { company, ORIGIN, siteFolder } from '@yuhshi/registers';
import { ads as R } from '@yuhshi/registers/ads';
import { countriesAlphabetical, countryName, isCountryCode } from '@yuhshi/geo';
import { Breakable } from '../../../components/Breakable';
import { PublicPage } from '../../../components/PublicPage';
import { formatWord, libraryList, placeWords, type LibraryAd } from '../../../lib/ads';
import { cardOf } from '../../../lib/card-link';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  const url = `${ORIGIN}${siteFolder(lang)}/ads`;
  return { metadataBase: new URL(ORIGIN), title: `YuhAds library · ${company.name}`, description: 'Every ad running on YuhShi now or in the last 90 days: who runs it, since when and where. Open to everyone.', alternates: { canonical: url }, openGraph: { type: 'website', siteName: company.name, title: 'YuhAds library', url, images: cardOf(url), locale: lang } };
}

function AdCard({ a, lang }: { a: LibraryAd; lang: string }) {
  const where = a.countries.length ? new Intl.ListFormat(lang).format(a.countries.map((c) => countryName(c, lang)).sort(new Intl.Collator(lang).compare)) : `Every country YuhAds is open in${a.countriesOut?.length ? `, except ${new Intl.ListFormat(lang).format(a.countriesOut.map((c) => countryName(c, lang)).sort(new Intl.Collator(lang).compare))}` : ''}`;
  const places = placeWords(a.places);
  return (
    <article className="blog-card" data-part="card" lang={a.lang}>
      {a.picture ? <img src={`/api/ads/${a.id}`} alt="" loading="lazy" decoding="async" style={{ width: '100%', height: 'auto', aspectRatio: 'auto 16 / 9', borderRadius: 'var(--yh-card-radius)' }} /> : null}
      <p className="blog-meta"><strong><bdi>{a.by}</bdi></strong> · {formatWord(a.format)}</p>
      {a.headline ? <h3 dir="auto">{a.headline}</h3> : null}
      {a.words ? <p dir="auto">{a.words}</p> : null}
      <p className="blog-meta">{a.running ? 'Running since ' : 'Ran from '}{new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(a.since))}{a.running ? '' : ', now ended'}</p>
      <p className="blog-meta">{where}{places.length ? ` · ${new Intl.ListFormat(lang).format(places)}` : ''}</p>
      {a.host ? <p className="blog-meta" dir="ltr"><Breakable text={a.host} /></p> : null}
    </article>
  );
}

/** yuhshi.com/ads (registers/ads.v1.json library): the YuhAds library, by business, words and country; never a number. */
export default async function AdsLibrary({ params, searchParams }: { params: Promise<{ lang: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { lang } = await params;
  const q = await searchParams;
  const country = q.country && isCountryCode(q.country) ? q.country : undefined;
  const r = await libraryList({ q: q.q, country, cursor: q.cursor });
  const list = r?.data?.ads ?? null;
  const next = r?.data?.next ?? null;
  const searching = !!(q.q?.trim() || country);
  const more = next ? `${siteFolder(lang)}/ads?${new URLSearchParams({ ...(q.q ? { q: q.q } : {}), ...(country ? { country } : {}), cursor: next })}` : null;
  return (
    <PublicPage pageId="yuhads" lang={lang} title="YuhAds library">
      <div className="blog stack">
        <p className="lead">{`Every ad on YuhShi, running now or in the last ${R.library.keepDays} days: which business runs it, since when, in which countries and where in YuhShi. Ads on YuhShi are chosen by the place, country, language and topic of what is open, never by anything about a person.`}</p>
        <form role="search" action={`${siteFolder(lang)}/ads`} method="get" className="stack">
          <div className="field">
            <label htmlFor="ads-search">Business or words</label>
            <input id="ads-search" name="q" type="search" defaultValue={q.q ?? ''} maxLength={80} />
          </div>
          <div className="field">
            <label htmlFor="ads-country">Country</label>
            <select id="ads-country" name="country" defaultValue={country ?? ''}>
              <option value="">Every country</option>
              {countriesAlphabetical(lang).map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
            </select>
          </div>
          <div><button type="submit" className="button primary">Search</button></div>
        </form>
        {list === null ? (
          <p className="notice" role="status">The YuhAds library can’t be reached right now. Try again in a moment.</p>
        ) : list.length === 0 ? (
          <p className="notice">{searching ? 'No ads match. Try other words or another country.' : 'No ads are running yet.'}</p>
        ) : (
          <ul className="blog-list" aria-label="Ads">
            {list.map((a) => <li key={a.id}><AdCard a={a} lang={lang} /></li>)}
          </ul>
        )}
        {more ? <p><a href={more}>Older ads</a></p> : null}
        <p>Seen an ad that shouldn’t be on YuhShi? Report it from the ad in the app, or write to <a href={`${siteFolder(lang)}/support`}>YuhSupport</a>.</p>
      </div>
    </PublicPage>
  );
}
