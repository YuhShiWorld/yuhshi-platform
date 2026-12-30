import type { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import { company, ORIGIN, siteFolder, siteHome } from '@yuhshi/registers';
import { flagSvg, loadFlags } from '@yuhshi/icons/src/flags/index';
import { CultureDays } from '../../../../components/CultureDays';
import { PlaceTime } from '../../../../components/PlaceTime';
import { PublicPage } from '../../../../components/PublicPage';
import styles from '../../../../components/places.module.css';
import { eventList, eventPath } from '../../../../lib/events';
import { courseList, lessonList } from '../../../../lib/learn';
import { isOpen, money, placeAt, placeName, placePath, spoken } from '../../../../lib/places';
import { shopList } from '../../../../lib/shop';
import { cardOf } from '../../../../lib/card-link';

export const dynamic = 'force-dynamic';
type Params = { params: Promise<{ lang: string; place: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { lang, place } = await params;
  const p = placeAt(place);
  if (!p) return { metadataBase: new URL(ORIGIN), title: company.name, robots: { index: false } };
  const name = placeName(p, lang);
  const url = `${ORIGIN}${siteFolder(lang)}${placePath(p.code)}`;
  const says = spoken(p, lang).map((l) => l.name);
  const description = `${name} on YuhShi: ${says.length ? `${new Intl.ListFormat(lang).format(says.slice(0, 4))}, ` : ''}the time there now, and what people there share.`;
  return { metadataBase: new URL(ORIGIN), title: `${name}: people, languages and culture`, description, alternates: { canonical: url }, openGraph: { type: 'website', siteName: company.name, title: name, description, url, images: cardOf(url), locale: lang }, other: { 'yuhshi:flag': p.code } };
}

type Shared = { title: string | null; path: string; what: string };
/** What people from there put on yuhshi.com themselves, newest first: a few of each kind, never a number. */
async function sharedFrom(code: string, lang: string): Promise<Shared[]> {
  const [events, lessons, courses, market, apps, work] = await Promise.all([eventList({}), lessonList(), courseList(), shopList('market'), shopList('app'), shopList('work')]);
  const few = <T,>(all: T[] | undefined, country: (x: T) => string | null | undefined, as: (x: T) => Shared) => (all ?? []).filter((x) => country(x) === code).slice(0, 4).map(as);
  return [
    ...few(events?.data?.events, (e) => e.host?.country, (e) => ({ title: e.title, path: eventPath(e, lang), what: 'YuhEvent' })),
    ...few(courses?.data?.courses, (c) => c.teacher?.country, (c) => ({ title: c.title, path: `${siteFolder(lang)}${c.path}`, what: 'YuhShi Course' })),
    ...few(lessons?.data?.lessons, (l) => l.teacher?.country, (l) => ({ title: l.title, path: `${siteFolder(lang)}${l.path}`, what: 'YuhLesson' })),
    ...few(market?.data?.items, (x) => x.by?.country, (x) => ({ title: x.title, path: `${siteFolder(lang)}${x.path}`, what: 'YuhMarket' })),
    ...few(apps?.data?.items, (x) => x.by?.country, (x) => ({ title: x.title, path: `${siteFolder(lang)}${x.path}`, what: 'YuhStore' })),
    ...few(work?.data?.items, (x) => x.by?.country, (x) => ({ title: x.title, path: `${siteFolder(lang)}${x.path}`, what: 'YuhWork' })),
  ].filter((x) => x.title);
}

/** One country or territory: the same page for each of the 248, from the shared list (registers/places.v1.json). */
export default async function PlacePage({ params }: Params) {
  const { lang, place } = await params;
  const p = placeAt(place);
  if (!p) notFound();
  // One address for each place: a code or capitals go to it.
  if (`/countries/${place}` !== placePath(p.code)) permanentRedirect(`${siteFolder(lang)}${placePath(p.code)}`);
  const name = placeName(p, lang);
  const [shared] = await Promise.all([sharedFrom(p.code, lang), loadFlags()]);
  const languages = spoken(p, lang);
  const hellos = languages.filter((l) => l.hello && l.code !== lang);
  const open = isOpen(p.code);
  const app = `https://app.${new URL(ORIGIN).host}/world/country?id=${p.code}`;
  const data = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [{ name: 'Home', item: `${ORIGIN}${siteHome(lang)}` }, { name: 'Countries and territories', item: `${ORIGIN}${siteFolder(lang)}/countries` }, { name, item: `${ORIGIN}${siteFolder(lang)}${placePath(p.code)}` }].map((x, i) => ({ '@type': 'ListItem', position: i + 1, ...x })),
  };
  return (
    <PublicPage pageId="countries" lang={lang} title={name} inside>
      <div className={styles.head}>
        {/* YuhShi's own flag, drawn into the page, so it is there from the first moment. */}
        <span className={styles.flag} aria-hidden="true" dangerouslySetInnerHTML={{ __html: flagSvg(p.code) ?? '' }} />
        <div className={styles.now}>
          <p className="blog-meta">The time there now</p>
          <PlaceTime zones={p.timeZones} now={new Date().toISOString()} lang={lang} />
        </div>
      </div>
      <dl>
        {languages.length ? (
          <>
            <dt>{languages.length > 1 ? 'Languages' : 'Language'}</dt>
            <dd>{languages.map((l) => <div key={l.code}>{l.name}{l.native ? <> · <bdi lang={l.code}>{l.native}</bdi></> : null}</div>)}</dd>
          </>
        ) : null}
        {p.currencies.length ? (<><dt>Money</dt><dd>{money(p, lang).map((m) => <div key={m}>{m}</div>)}</dd></>) : null}
        {p.phoneCode ? (<><dt>Calling code</dt><dd><bdi>+{p.phoneCode}</bdi></dd></>) : null}
      </dl>
      {hellos.length ? (
        <>
          <h2>Say good morning</h2>
          <ul className="fact-list">
            {hellos.map((l) => <li key={l.code}><strong lang={l.code} dir={l.direction}>{l.hello}</strong> · {l.name}</li>)}
          </ul>
        </>
      ) : null}
      <CultureDays place={p.code} zone={p.timeZones[0]} lang={lang} />
      {shared.length ? (
        <>
          <h2>Shared from there</h2>
          <ul className="fact-list">
            {shared.map((s) => <li key={s.path}><a href={s.path} dir="auto">{s.title}</a> · {s.what}</li>)}
          </ul>
        </>
      ) : null}
      <h2>{open ? 'YuhShi is open here' : 'Bring YuhShi here'}</h2>
      <p>{open ? 'Meet people there, share something from your world and discover something from theirs.' : `YuhShi opens country by country, when it is ready to be safe there. It isn’t open there yet.`}</p>
      <p className={styles.ways}>
        {open ? <a className="primary" href={app}>Open in YuhShi</a> : <a className="primary" href={`${siteHome(lang)}#pledge`}>Get your free passport</a>}
        <a className="secondary" href={`${siteFolder(lang)}/pricing?country=${p.code}`}>Prices there</a>
      </p>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data) }} />
    </PublicPage>
  );
}
