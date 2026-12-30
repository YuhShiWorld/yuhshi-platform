import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { countryName } from '@yuhshi/geo';
import { company, href, ORIGIN } from '@yuhshi/registers';
import { plainWords } from '@yuhshi/registers/blog';
import { closesAt, HOURS_WORDS } from '@yuhshi/registers/company-pages';
import { BlogWords, JsonLd } from '../../../../components/Blog';
import styles from '../../../../components/company.module.css';
import { PAGE } from '../../../../components/Learn';
import page from '../../../../components/learn.module.css';
import { Mail } from '../../../../components/Mail';
import { PublicPage } from '../../../../components/PublicPage';
import { away } from '../../../../lib/addresses';
import { dateOf } from '../../../../lib/blog';
import { mailbox, roleOne, rolePath, WORD } from '../../../../lib/company';
import { cardOf } from '../../../../lib/card-link';

export const dynamic = 'force-dynamic';
type Props = { params: Promise<{ lang: string; role: string }> };
const load = async (slug: string) => (WORD.test(slug) ? roleOne(slug) : { status: 404, data: null });

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang, role } = await params;
  const x = (await load(role))?.data?.item;
  if (!x) return { metadataBase: new URL(ORIGIN), title: `Careers · ${company.name}`, robots: { index: false } };
  // Written in English and not translated: every language's page points to the one address.
  const url = `${ORIGIN}${rolePath(x.slug, 'en')}`;
  return { metadataBase: new URL(ORIGIN), title: `${x.title} · Careers at ${company.name}`, description: x.summary, alternates: { canonical: url }, robots: { index: !x.closed, follow: true }, openGraph: { type: 'website', siteName: company.name, title: x.title, description: x.summary, url, images: cardOf(url), locale: lang } };
}

const TYPE = { full: 'FULL_TIME', part: 'PART_TIME', contract: 'CONTRACTOR' } as const;

/** One open role. A closed one says so and leaves search; one that was taken down answers 410 (proxy.ts). */
export default async function RolePage({ params }: Props) {
  const { lang, role } = await params;
  const r = await load(role);
  if (r && r.status !== 200 && !away(r)) notFound();
  const x = r?.data?.item;
  if (!x) return <PublicPage pageId="careers" className={PAGE} lang={lang} title="Careers"><p className="notice" role="status">This role can’t be shown right now. Try again in a moment.</p></PublicPage>;
  const where = x.countries.length ? new Intl.ListFormat(lang, { type: 'disjunction' }).format(x.countries.map((c) => countryName(c, lang))) : 'Any country';
  // Search engines get a job only when the place can be said exactly.
  const place = x.remote ? (x.countries.length ? { jobLocationType: 'TELECOMMUTE', applicantLocationRequirements: x.countries.map((c) => ({ '@type': 'Country', name: countryName(c, 'en') })) } : null) : x.countries.length === 1 ? { jobLocation: { '@type': 'Place', address: { '@type': 'PostalAddress', addressLocality: x.place, addressCountry: x.countries[0] } } } : null;
  return (
    <PublicPage pageId="careers" className={PAGE} lang={lang} title={x.title} inside>
      <div className={`${page.page} ${styles.page}`} {...(lang === 'en' ? {} : { lang: 'en', dir: 'ltr' })}>
        {x.closed ? <p className="notice" role="status"><strong>This role is closed.</strong> <a href={href('careers', lang)}>See the open ones</a>.</p> : null}
        <p className="lead">{x.summary}</p>
        <dl className={styles.facts}>
          <dt>Pay</dt><dd>{x.pay}</dd>
          <dt>Team</dt><dd>{x.team}</dd>
          <dt>Hours</dt><dd>{HOURS_WORDS[x.hours]}</dd>
          <dt>Work is done</dt><dd>{x.place}</dd>
          <dt>You live in</dt><dd>{where}</dd>
          {x.closes ? <><dt>Last day to apply</dt><dd>{dateOf(`${x.closes}T12:00:00Z`, lang)}</dd></> : null}
        </dl>
        <BlogWords words={x.words} lang={lang} />
        {x.closed ? null : (
          <>
            <h2>How to apply</h2>
            {mailbox('careers') ? (
              <div className={page.group}>
                <p>Tell us in your own words why this role is for you, and what you have done that shows it.</p>
                <Mail id="careers" subject={x.title} button>Apply by email</Mail>
                <p className="blog-meta">Or write to <Mail id="careers" /> with “{x.title}” as the subject.</p>
              </div>
            ) : null}
            <p className="notice">We never ask for money, card details, a password or a code to apply.</p>
          </>
        )}
      </div>
      {x.closed || !place ? null : (
        <JsonLd data={{ '@context': 'https://schema.org', '@type': 'JobPosting', title: x.title, description: plainWords(x.words), datePosted: x.shownAt, ...(x.closes ? { validThrough: new Date(closesAt(x.closes)).toISOString() } : {}), employmentType: TYPE[x.hours], hiringOrganization: { '@type': 'Organization', name: company.parent, sameAs: company.url }, directApply: false, ...place }} />
      )}
    </PublicPage>
  );
}
