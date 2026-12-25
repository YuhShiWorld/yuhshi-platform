import type { Metadata } from 'next';
import { planNames } from '@yuhshi/contracts';
import { certificates as R } from '@yuhshi/registers/certificates';
import { href, ORIGIN } from '@yuhshi/registers';
import { words } from '@yuhshi/i18n';
import { PAGE } from '../../../components/Learn';
import page from '../../../components/learn.module.css';
import { PublicPage } from '../../../components/PublicPage';
import { metadataFor } from '../../../lib/seo';

type Props = { params: Promise<{ lang: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return metadataFor('certificates', (await params).lang);
}

/** yuhshi.com/certificates (registers/certificates.v1.json): what one says, what it is not, and how to check one. */
export default async function CertificatesPage({ params }: Props) {
  const { lang } = await params;
  const w = words(lang);
  const hours = R.milestones.hours.map((h) => w.number(h));
  return (
    <PublicPage pageId="certificates" className={PAGE} lang={lang} title="Certificates">
      <div className={page.page}>
        <p className="lead">A certificate says what someone really finished on YuhShi, and anyone they give it to can check it.</p>
        <h2>What you can have one for</h2>
        <ul>
          <li>A whole YuhCourse, once you have finished every lesson in it.</li>
          <li>{hours.slice(0, -1).join(', ')} or {hours.at(-1)} hours of YuhLessons that teach one language. A lesson counts once you have watched it to its end, and at most {w.number(R.milestones.dayHours)} hours count for one day.</li>
        </ul>
        <p>Finishing is free and shows in YuhLearn without a certificate. Nobody has to buy one.</p>
        <h2>What it is not</h2>
        <p>It is not a school or language qualification, a level or a grade. YuhShi doesn’t check who the person is: they write the name on it themselves.</p>
        <h2>How to check one</h2>
        <p>Open the address on it or scan its code. The page on yuhshi.com says what was finished and when. If it shows nothing, the certificate isn’t real, has ended, or its owner has turned the page off.</p>
        <h2>What stays private</h2>
        <p>The page shows the name on the certificate and what was finished. It never shows a username, picture or country, and it is never in search. Its owner can turn it off at any time.</p>
        <div className={page.group}>
          <a className="button primary" href={`https://app.${new URL(ORIGIN).host}/profile/certificates`}>See yours in YuhShi</a>
          <a className="button secondary" href={href('yuhaddon', lang)}>What {planNames.addon.courseCertificate} costs</a>
        </div>
      </div>
    </PublicPage>
  );
}
