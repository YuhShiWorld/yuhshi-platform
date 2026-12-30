import type { Metadata } from 'next';
import * as emblemDark from '@yuhshi/brand/svg/emblem-dark';
import { ORIGIN, siteFolder } from '@yuhshi/registers';
import { passportSvg, type CoverId } from '@yuhshi/registers/invites';
import { isCode } from '@yuhshi/registers/links';
import { parts } from '@yuhshi/tokens';
import { CountryFlag } from '../../../../components/CountryFlag';
import styles from '../../../../components/invite.module.css';
import { ItemFrame } from '../../../../components/ItemFrame';
import { away, publicFetch } from '../../../../lib/addresses';
import { saidCard } from '../../../../lib/card-link';

export const dynamic = 'force-dynamic';
type Props = { params: Promise<{ lang: string; code: string }> };
type Invite = { name: string | null; country: string | null; note: string | null; cover: CoverId };
const read = async (code: string) => (isCode(code) ? publicFetch<{ invite?: Invite }>(`/v1/public/invites/${code}`) : { status: 404, data: null });

// An invitation is between two people: never in search, and its preview shows no note.
export const metadata: Metadata = { metadataBase: new URL(ORIGIN), title: 'You are invited to YuhShi', description: 'Someone sent you a blank passport to YuhShi.', robots: { index: false, follow: false }, referrer: 'no-referrer', openGraph: { title: 'You are invited to YuhShi', description: 'Someone sent you a blank passport to YuhShi.', images: saidCard('invite') } };

/** yuhshi.com/invite/{code} (registers/invites.v1.json): a blank passport with a note. Opening it tells nobody. */
export default async function InvitePage({ params }: Props) {
  const { lang, code } = await params;
  const r = await read(code);
  const v = r?.data?.invite;
  const app = `https://app.${new URL(ORIGIN).host}/`;
  // An invitation that only couldn't be read is never called closed: its reader would throw it away.
  if (away(r))
    return (
      <ItemFrame lang={lang} title="You are invited to YuhShi">
        <p className="notice" role="status">This invitation can’t be opened right now. Try again in a moment.</p>
        <p><a className="button primary" href={`${app}?invite=${code}`}>Open YuhShi</a></p>
      </ItemFrame>
    );
  if (!v)
    return (
      <ItemFrame lang={lang} title="This invitation is closed">
        <p>It was taken back or its time has passed. You can still join YuhShi.</p>
        <p><a className="button primary" href={app}>Open YuhShi</a></p>
      </ItemFrame>
    );
  const country = v.country ? (new Intl.DisplayNames(lang, { type: 'region' }).of(v.country) ?? v.country) : null;
  return (
    <ItemFrame lang={lang} title="You are invited to YuhShi">
      <div className={styles.invite}>
        <div className={styles.passport} aria-hidden="true" dangerouslySetInnerHTML={{ __html: passportSvg({ cover: v.cover, colours: parts.passport.covers[v.cover] ?? parts.passport.covers.plain, width: 240, emblem: emblemDark.svg, font: 'Figtree, system-ui, sans-serif' }) }} />
        <div className={styles.words}>
          <p className={styles.lead}><bdi>{v.name ?? 'Someone'}</bdi> sent you a blank passport.</p>
          {v.note ? <blockquote dir="auto">{v.note}</blockquote> : null}
          {v.country ? <p className={styles.from}><CountryFlag code={v.country} /> <span><bdi>{v.name ?? 'Someone'}</bdi>, {country}</span></p> : null}
          <p>This passport is blank, and it is yours to fill. On YuhShi you meet people in other countries, one at a time.</p>
          <p><a className="button primary" href={`${app}?invite=${code}`}>Take the passport and join</a></p>
          <p className="blog-meta">YuhShi is for adults and free to join. {v.name ?? 'The person who invited you'} isn’t told that you opened this, or that you joined, unless you choose to say so.</p>
          <p className="blog-meta">Something wrong with this note? <a href={`${siteFolder(lang)}/support`}>Tell us</a></p>
        </div>
      </div>
    </ItemFrame>
  );
}
