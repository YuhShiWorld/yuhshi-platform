import type { Metadata } from 'next';
import { words } from '@yuhshi/i18n';
import { href, ORIGIN } from '@yuhshi/registers';
import { isCode } from '@yuhshi/registers/links';
import type { CertificateKind } from '@yuhshi/registers/certificates';
import { ItemFrame } from '../../../../components/ItemFrame';
import styles from '../../../../components/certificate.module.css';
import page from '../../../../components/learn.module.css';
import { languageName } from '../../../../components/Learn';
import { PrintButton } from '../../../../components/PrintButton';
import { publicFetch } from '../../../../lib/addresses';
import { saidCard } from '../../../../lib/card-link';

export const dynamic = 'force-dynamic';
type Props = { params: Promise<{ lang: string; code: string }> };
type Certificate = { kind: CertificateKind; name: string; title: string | null; teacherName: string | null; language: string | null; hours: number | null; lessons: number; seconds: number; finishedAt: string; madeAt: string };

const DESCRIPTION = 'Check what someone finished on YuhShi.';
export const metadata: Metadata = { metadataBase: new URL(ORIGIN), title: 'YuhShi certificate', description: DESCRIPTION, robots: { index: false, follow: false }, referrer: 'no-referrer', openGraph: { title: 'YuhShi certificate', description: DESCRIPTION, images: saidCard('certificate') } };

/** yuhshi.com/certificate/{code} (registers/certificates.v1.json page): what was finished, or the same words for every other case. */
export default async function CertificatePage({ params }: Props) {
  const { lang, code } = await params;
  const r = isCode(code) ? await publicFetch<{ certificate?: Certificate }>(`/v1/public/certificates/${code}`) : { status: 404, data: null };
  const c = r?.data?.certificate;
  if (!c) {
    const away = !r || r.status >= 500;
    return (
      <ItemFrame lang={lang} title={away ? 'We can’t check this right now' : 'No certificate shows here'}>
        <div className={page.page}>
          <p>{away ? 'YuhShi can’t answer at the moment. Please open this page again in a few minutes. It says nothing about the certificate.' : 'The address may be mistyped, the certificate may have ended, or its owner has turned the page off.'}</p>
          <p className="links"><a href={href('certificates', lang)}>How certificates work</a></p>
        </div>
      </ItemFrame>
    );
  }
  const w = words(lang);
  const minutes = Math.max(1, Math.round(c.seconds / 60));
  const unit = (n: number, u: string) => w.number(n, { style: 'unit', unit: u, unitDisplay: 'short' });
  const long = [...(minutes >= 60 ? [unit(Math.floor(minutes / 60), 'hour')] : []), ...(minutes % 60 ? [unit(minutes % 60, 'minute')] : [])].join(' ');
  const day = (d: string) => w.date(d, { dateStyle: 'long', timeZone: 'UTC' });
  return (
    <ItemFrame lang={lang} title="A real YuhShi certificate">
      <div className={page.page}>
        <div className={styles.paper} data-part="card">
          <p className={styles.quiet}>{w.t('cert.heading')}</p>
          <h2 className={styles.name}><bdi>{c.name}</bdi></h2>
          <p className={styles.quiet}>{w.t(c.kind === 'course' ? 'cert.saysCourse' : 'cert.saysLanguage')}</p>
          <p className={styles.what}><bdi>{c.kind === 'course' ? c.title : w.t('cert.hoursOf', { hours: w.tn('cert.hours', c.hours ?? 0, { count: w.number(c.hours ?? 0) }), language: languageName(c.language, lang) ?? c.language ?? '' })}</bdi></p>
          {c.teacherName ? <p className={styles.quiet}><bdi>{w.t('cert.with', { name: c.teacherName })}</bdi></p> : null}
          <p className={styles.quiet}>{w.tn('cert.lessons', c.lessons, { count: w.number(c.lessons) })}{c.kind === 'course' ? ` · ${long}` : ''}</p>
          <p className={styles.quiet}>{w.t('cert.finishedOn', { date: day(c.finishedAt) })}</p>
          <p className={styles.note}>{w.t('cert.notQualification')}</p>
        </div>
        <p>YuhShi made this certificate on {day(c.madeAt)}, after it was finished. The name was written by the person themselves; YuhShi didn’t check it.</p>
        <div className={page.group}>
          <PrintButton />
          <p className={page.links}><a href={href('certificates', lang)}>How certificates work</a></p>
        </div>
      </div>
    </ItemFrame>
  );
}
