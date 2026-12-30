import type { Metadata } from 'next';
import { company, href } from '@yuhshi/registers';
import styles from '../../../components/company.module.css';
import { PAGE } from '../../../components/Learn';
import page from '../../../components/learn.module.css';
import { Mail } from '../../../components/Mail';
import { mailbox } from '../../../lib/company';
import { PublicPage } from '../../../components/PublicPage';
import { metadataFor } from '../../../lib/seo';

type Props = { params: Promise<{ lang: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return metadataFor('compliance', (await params).lang);
}

/** yuhshi.com/compliance: only what is true today. No certificate or licence is claimed before YuhShi has it. */
export default async function Compliance({ params }: Props) {
  const { lang } = await params;
  return (
    <PublicPage pageId="compliance" className={PAGE} lang={lang} title="Compliance and licences">
      <div className={`${page.page} ${styles.page}`}>
        <p className="lead">Who runs YuhShi, which rules it follows, and who to write to.</p>
        <h2>The company</h2>
        <p>{company.productOf}{company.status === 'prelaunch' ? ` ${company.statusWords}` : ''}</p>
        <h2>Country by country</h2>
        <ul>
          <li>YuhShi opens in a country only once a lawyer who knows its laws has looked at it.</li>
          <li>If a law doesn’t allow a part of YuhShi somewhere, that part stays closed there, and the app says so.</li>
          <li>YuhShi follows international sanctions for accounts and payments. Every country still has its page, and can be learned about.</li>
        </ul>
        <h2>Work that needs a licence</h2>
        <ul>
          <li><strong>Payments:</strong> YuhShi is not a bank and never holds your money. Licensed payment partners do.</li>
          <li><strong>Age and identity:</strong> specialised partners check them. YuhShi keeps only the answer.</li>
          <li><strong>Music:</strong> songs come from partners and from people who own them. Every sound is checked before it is posted.</li>
          <li><strong>Software:</strong> <a href={href('open-source', lang)}>see the open-source work YuhShi is built with</a>.</li>
        </ul>
        <h2>Your data</h2>
        <p>You can see, correct, download and delete what YuhShi keeps about you, wherever you live. <a href={href('privacy-choices', lang)}>See your choices</a>.</p>
        <h2>Police, courts and authorities</h2>
        <ul>
          <li>We give data only when a valid legal request for that person asks for it, and no more than it asks for.</li>
          <li>How often we are asked is in our <a href={href('transparency', lang)}>transparency reports</a>.</li>
        </ul>
        {mailbox('compliance') ? <p>Regulators and auditors can write to <Mail id="compliance" />.</p> : null}
        {mailbox('legal') ? <p>Legal notices go to <Mail id="legal" />.</p> : null}
        <p>Is your own work or brand used without your permission? <a href={href('report', lang)}>Report it</a>.</p>
      </div>
    </PublicPage>
  );
}
