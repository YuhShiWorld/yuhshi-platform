import type { Metadata } from 'next';
import { href } from '@yuhshi/registers';
import { HOURS_WORDS } from '@yuhshi/registers/company-pages';
import styles from '../../../components/company.module.css';
import { PAGE } from '../../../components/Learn';
import page from '../../../components/learn.module.css';
import { Mail } from '../../../components/Mail';
import { PublicPage } from '../../../components/PublicPage';
import { mailbox, roleList, rolePath } from '../../../lib/company';
import { metadataFor } from '../../../lib/seo';

export const dynamic = 'force-dynamic';
type Props = { params: Promise<{ lang: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return metadataFor('careers', (await params).lang);
}

/** yuhshi.com/careers: only roles that are really open (registers/company-pages.v1.json). */
export default async function Careers({ params }: Props) {
  const { lang } = await params;
  const r = await roleList();
  const roles = r?.data?.items ?? null;
  const to = mailbox('careers');
  return (
    <PublicPage pageId="careers" className={PAGE} lang={lang} title="Careers">
      <div className={`${page.page} ${styles.page}`}>
        <p className="lead">Help people in different countries meet, and keep it safe and fair for everyone. <a href={href('about', lang)}>Read what we believe</a>.</p>
        <h2>Open roles</h2>
        {roles === null ? (
          <p className="notice" role="status">The roles can’t be shown right now. Try again in a moment.</p>
        ) : roles.length ? (
          <ul className={styles.pair}>
            {roles.map((x) => (
              <li key={x.slug} className="blog-card" data-part="card">
                <h3><a href={rolePath(x.slug, lang)}>{x.title}</a></h3>
                <p>{x.summary}</p>
                <p className="blog-meta">{[x.team, x.place, HOURS_WORDS[x.hours]].join(' · ')}</p>
                <p><strong>{x.pay}</strong></p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="notice" role="status">No roles are open right now. New ones show here first.</p>
        )}
        <h2>How it works</h2>
        <ul>
          <li>Every role says what it pays before you apply.</li>
          <li>{to ? <>You apply by email, to <Mail id="careers" />. A person reads it.</> : 'Each role says how to apply. A person reads what you send.'}</li>
          <li>Need something to be different because of a disability? Say so when you write.</li>
        </ul>
        <h2>Is an offer really from us?</h2>
        <ul>
          <li>Every open role is on this page. If it isn’t here, it isn’t ours.</li>
          <li>We never ask for money, card details, a password or a code to apply, for training or for equipment.</li>
          <li>Did someone ask you for these in our name? Don’t pay. <a href={href('yuhsupport', lang)}>Tell YuhSupport</a>.</li>
        </ul>
      </div>
    </PublicPage>
  );
}
