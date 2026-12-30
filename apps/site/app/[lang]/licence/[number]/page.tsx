import type { Metadata } from 'next';
import { words, type WordKey } from '@yuhshi/i18n';
import { href, ORIGIN } from '@yuhshi/registers';
import { licenceNumber, type LicenceKind, type LicencePlace, type LicenceTime } from '@yuhshi/registers/market';
import { ItemFrame } from '../../../../components/ItemFrame';
import certificate from '../../../../components/certificate.module.css';
import { LicenceSays } from '../../../../components/Licences';
import page from '../../../../components/learn.module.css';
import styles from '../../../../components/licensing.module.css';
import { PrintButton } from '../../../../components/PrintButton';
import { publicFetch } from '../../../../lib/addresses';
import { saidCard } from '../../../../lib/card-link';

export const dynamic = 'force-dynamic';
type Props = { params: Promise<{ lang: string; number: string }> };
type Licence = { number: string; kind: LicenceKind; title: string; maker: string | null; terms: string | null; what: string | null; place: LicencePlace | null; length: LicenceTime | null; only: boolean; at: string; until: string | null; name: string | null };

const DESCRIPTION = 'Check a licence from YuhMarket.';
export const metadata: Metadata = { metadataBase: new URL(ORIGIN), title: 'YuhMarket licence', description: DESCRIPTION, robots: { index: false, follow: false }, referrer: 'no-referrer', openGraph: { title: 'YuhMarket licence', description: DESCRIPTION, images: saidCard('licence') } };

/** yuhshi.com/licence/{number} (registers/market.v1.json licensing.proof): what the licence is, or the same words for every other case. */
export default async function LicencePage({ params }: Props) {
  const { lang, number: typed } = await params;
  const number = licenceNumber(decodeURIComponent(typed));
  const r = number ? await publicFetch<{ licence?: Licence }>(`/v1/public/licences/${number}`) : { status: 404, data: null };
  const c = r?.data?.licence;
  if (!c) {
    const away = !r || r.status >= 500;
    return (
      <ItemFrame lang={lang} title={away ? 'We can’t check this right now' : 'There is no licence to show here'}>
        <div className={page.page}>
          <p>{away ? 'YuhShi can’t answer at the moment. Please open this page again in a few minutes. It says nothing about the licence.' : 'The number may be mistyped, the licence may have ended, or its holder doesn’t show it.'}</p>
          <p className={page.links}><a href={href('licensing', lang)}>How licences work, and check another</a></p>
        </div>
      </ItemFrame>
    );
  }
  const w = words(lang);
  const day = (d: string) => w.date(d, { dateStyle: 'long', timeZone: 'UTC' });
  const facts: [string, string][] = [
    ['Item', c.title],
    ['Made by', c.maker ?? 'Deleted account'],
    ...(c.name ? [['Held by', c.name] as [string, string]] : []),
    ...(c.what ? [['For', c.what] as [string, string]] : []),
    ...(c.place ? [['Where', w.t(`market.lic.place.${c.place}` as WordKey)] as [string, string]] : []),
    ['Since', day(c.at)],
    ...(c.until ? [['Until', day(c.until)] as [string, string]] : []),
    ...(c.only ? [['Shared', 'With nobody else while it runs'] as [string, string]] : []),
    ['Number', c.number],
  ];
  return (
    <ItemFrame lang={lang} title="This licence is real">
      <div className={page.page}>
        <div className={certificate.paper} data-part="card">
          <h2 className={certificate.what}>{w.t(`market.way.${c.kind}` as WordKey)}</h2>
          <dl className={styles.facts}>{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd><bdi>{v}</bdi></dd></div>)}</dl>
          {c.kind === 'own' ? null : <div style={{ justifySelf: 'stretch', textAlign: 'start' }}><LicenceSays kind={c.kind} /></div>}
        </div>
        <p>{c.name ? 'Its holder chose to show their public name. YuhShi doesn’t say who that is.' : 'Its holder chose not to show their name. Ask them for it if you need it.'}</p>
        <div className={page.group}>
          <PrintButton />
          <p className={page.links}><a href={href('licensing', lang)}>How licences work</a></p>
        </div>
      </div>
    </ItemFrame>
  );
}
