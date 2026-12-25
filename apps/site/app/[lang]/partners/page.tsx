import type { Metadata } from 'next';
import { ecosystemNames } from '@yuhshi/contracts';
import { ORIGIN } from '@yuhshi/registers';
import { linkDays, sharePercent, yuhpartners as R } from '@yuhshi/registers/yuhpartners';
import { PAGE } from '../../../components/Learn';
import page from '../../../components/learn.module.css';
import styles from '../../../components/partners.module.css';
import { PublicPage } from '../../../components/PublicPage';
import { metadataFor } from '../../../lib/seo';

type Props = { params: Promise<{ lang: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return metadataFor('yuhpartners', (await params).lang);
}

const WAYS = [
  { name: ecosystemNames.partners.affiliate, share: `${sharePercent('affiliate')}% of the first year`, who: 'For people who tell others about YuhShi: teachers, creators and site owners.', points: ['Your part of what someone pays for YuhPass or YuhOrg in their first year', `It counts when they first pay within ${linkDays} days of coming through your link`] },
  { name: ecosystemNames.partners.reseller, share: `${sharePercent('reseller')}% for as long as they stay`, who: 'For agencies that bring businesses to YuhShi and look after them.', points: ['Your part of what a business pays for YuhOrg, and of its ads that were shown', 'You can run a client’s ads when they give you a seat in their business'] },
  { name: ecosystemNames.partners.integration, share: 'Agreed together', who: 'For schools, cultural places, companies and developers.', points: ['Lessons, events, culture and connected services', 'A person answers you, whatever the answer is'] },
];

/** yuhshi.com/partners (registers/yuhpartners.v1.json). Asking happens in the app, where YuhShi knows it is really you. */
export default async function PartnersPage({ params }: Props) {
  const { lang } = await params;
  return (
    <PublicPage pageId="yuhpartners" className={PAGE} lang={lang} title="YuhPartners">
      <div className={page.page}>
        <p className="lead">Bring people or businesses to YuhShi and earn a share of what they pay, or build something together with us.</p>
        <ul className={styles.ways}>
          {WAYS.map((x) => (
            <li key={x.name} className="blog-card" data-part="card">
              <h2>{x.name}</h2>
              <p className={styles.share}>{x.share}</p>
              <p>{x.who}</p>
              <ul>{x.points.map((p) => <li key={p}>{p}</li>)}</ul>
            </li>
          ))}
        </ul>
        <div className={page.group}>
          <a className="button primary" href={`https://app.${new URL(ORIGIN).host}/partners`}>Ask to join in YuhShi</a>
          <p className="blog-meta">Free, for adults with a YuhShi account. A person reads every request.</p>
        </div>
        <h2>How the money works</h2>
        <ul>
          <li>A share comes only from a real payment by a real customer. Their price is the same as everyone’s.</li>
          <li>Shares are added on the 1st of each month, from payments older than {R.money.waitDays} days that were not given back.</li>
          <li>You are paid to your own bank account or mobile money, where payments are open in your country.</li>
          <li>It is worked out without tax. For ads, it counts what was really shown.</li>
        </ul>
        <h2>What stays private</h2>
        <ul>
          <li>You never learn who joined, or what anyone bought. From {R.few} on, you see how many pay.</li>
          <li>Whoever comes through your link reads first that you earn a share, and can end it at any time.</li>
        </ul>
        <h2>The rules</h2>
        <ul>
          <li>Always say that you earn a share, wherever you put your link.</li>
          <li>Say only what is true about YuhShi and its prices.</li>
          <li>Never pay people, or promise them anything, for joining or buying.</li>
          <li>Never send messages people didn’t ask for.</li>
          <li>Don’t use a name, site or ad that looks like YuhShi’s own.</li>
        </ul>
      </div>
    </PublicPage>
  );
}
