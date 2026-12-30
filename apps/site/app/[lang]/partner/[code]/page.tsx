import type { Metadata } from 'next';
import { ORIGIN, siteFolder } from '@yuhshi/registers';
import { isCode } from '@yuhshi/registers/links';
import { linkDays } from '@yuhshi/registers/yuhpartners';
import { ItemFrame } from '../../../../components/ItemFrame';
import page from '../../../../components/learn.module.css';
import { away, publicFetch } from '../../../../lib/addresses';
import { saidCard } from '../../../../lib/card-link';

export const dynamic = 'force-dynamic';
type Props = { params: Promise<{ lang: string; code: string }> };
type Partner = { name: string; programme: 'affiliate' | 'reseller'; percent: number };

const DESCRIPTION = 'Meet people in other countries, one at a time. This is a partner’s link.';
export const metadata: Metadata = { metadataBase: new URL(ORIGIN), title: 'Come and see YuhShi', description: DESCRIPTION, robots: { index: false, follow: false }, referrer: 'no-referrer', openGraph: { title: 'Come and see YuhShi', description: DESCRIPTION, images: saidCard('partner') } };

/** yuhshi.com/partner/{code} (registers/yuhpartners.v1.json): who earns what is said first, and coming without the link is one tap too. */
export default async function PartnerPage({ params }: Props) {
  const { lang, code } = await params;
  const r = isCode(code) ? await publicFetch<{ partner?: Partner }>(`/v1/public/partners/${code}`) : null;
  const p = r?.data?.partner;
  const app = `https://app.${new URL(ORIGIN).host}/`;
  if (!p)
    return (
      <ItemFrame lang={lang} title="Come and see YuhShi">
        <div className={page.page}>
          {isCode(code) && away(r) ? <p className="notice" role="status">This link can’t be read right now. Try again in a moment, or join without it.</p> : <p>This partner link isn’t in use any more. You can still join YuhShi, and nothing changes for you.</p>}
          <div className={page.group}><a className="button primary" href={app}>Open YuhShi</a></div>
        </div>
      </ItemFrame>
    );
  const name = <bdi>{p.name}</bdi>;
  return (
    <ItemFrame lang={lang} title="Come and see YuhShi">
      <div className={page.page}>
        <p className="lead">{name} is a YuhShi partner and thinks you would like it here.</p>
        <p>On YuhShi you meet people in other countries, one at a time. You swap a song, a dish or a few words, and learn from each other.</p>
        <div className="notice">
          <p><strong>{name} earns money from this link.</strong> {p.programme === 'reseller' ? <>If your business buys a YuhOrg plan or ads, they get {p.percent}% of what it pays.</> : <>If you buy a plan within {linkDays} days, they get {p.percent}% of what you pay in the first year.</>} Your price is the same. We never tell them who you are or what you buy, and you can end this in YuhShi at any time.</p>
        </div>
        <div className={page.group}>
          <a className="button primary" href={`${app}?partner=${code}`}>Join through this link</a>
          <a className="button secondary" href={app}>Join without it</a>
        </div>
        <p className="blog-meta">YuhShi is for adults and free to join. Something wrong with this link? <a href={`${siteFolder(lang)}/support`}>Tell us</a></p>
      </div>
    </ItemFrame>
  );
}
