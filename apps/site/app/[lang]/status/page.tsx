import { siteFolder } from '@yuhshi/registers';
import type { Metadata } from 'next';
import { status, statusLine, STATUS_PARTS, type StatusNote, type StatusNow } from '@yuhshi/registers/status';
import { maintenance as R } from '@yuhshi/registers/maintenance';
import { PublicPage } from '../../../components/PublicPage';
import { WhenHere } from '../../../components/WhenHere';
import styles from '../../../components/status.module.css';
import { publicFetch } from '../../../lib/addresses';
import { metadataFor } from '../../../lib/seo';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  return metadataFor('status', (await params).lang);
}

const NAME = Object.fromEntries(STATUS_PARTS.map((p) => [p.id, p.name]));
const minutes = (from: string, to: string) => Math.max(1, Math.round((Date.parse(to) - Date.parse(from)) / 60_000));
const lasted = (m: number, lang: string) => new Intl.NumberFormat(lang, { style: 'unit', unit: m < 90 ? 'minute' : 'hour', unitDisplay: 'long', maximumFractionDigits: 0 }).format(m < 90 ? m : Math.round(m / 60));

function Note({ n, lang }: { n: StatusNote; lang: string }) {
  return (
    <li className={styles.note} data-part="card">
      <h3>{n.parts.map((p) => NAME[p]).join(', ')}</h3>
      <p className="blog-meta">{n.ended ? 'It’s over' : status.states[n.state]}</p>
      {[...n.words].reverse().map((w) => <p key={w.at} dir="auto">{w.words} <span className="blog-meta"><WhenHere iso={w.at} lang={lang} /></span></p>)}
    </li>
  );
}

/** Whether YuhShi works (registers/status.v1.json). This page stands beside YuhShi's server, so it can also say that the server is silent. */
export default async function Status({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  const now = (await publicFetch<{ status: StatusNow }>('/v1/public/status'))?.data?.status ?? null;
  const open = now?.notes.filter((n) => !n.ended) ?? [];
  const over = now?.notes.filter((n) => n.ended) ?? [];
  return (
    <PublicPage pageId="status" lang={lang} title="Does YuhShi work?">
      <p className="lead" role="status">{now ? `${statusLine(now.parts)}.` : 'YuhShi’s server isn’t answering this page right now.'}</p>
      {now?.maintenance ? (
        <p className="note">
          {now.maintenance.on ? `${R.scopes[now.maintenance.scope].name === 'yuhshi.com' ? 'yuhshi.com' : 'YuhShi'} is closed for maintenance. ${R.reasons[now.maintenance.reason].words}` : <>YuhShi closes for maintenance on <WhenHere iso={now.maintenance.startsAt} lang={lang} />. {R.reasons[now.maintenance.reason].words}</>}
          {now.maintenance.backAt && Date.parse(now.maintenance.backAt) > Date.parse(now.at) ? <> Back about <WhenHere iso={now.maintenance.backAt} lang={lang} />.</> : null}
        </p>
      ) : null}
      {now ? null : <p>What you write in the app is kept on your phone and sent when it’s back.</p>}
      {now ? (
        <ul className={styles.parts}>
          {now.parts.map((p) => (
            <li key={p.id}>
              <span>{NAME[p.id]}</span>
              <span className={styles.state} data-state={p.state}>{status.states[p.state]}{p.since ? <> <span className="blog-meta">since <WhenHere iso={p.since} lang={lang} /></span></> : null}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {open.length ? (<><h2>What we’re working on</h2><ul className={styles.notes}>{open.map((n) => <Note key={n.id} n={n} lang={lang} />)}</ul></>) : null}
      {now && (over.length || now.past.length) ? (
        <>
          <h2>Lately</h2>
          <ul className={styles.notes}>
            {over.map((n) => <Note key={n.id} n={n} lang={lang} />)}
            {now.past.map((x) => (
              <li key={x.part + x.from} className={styles.note} data-part="card">
                <h3>{NAME[x.part]}</h3>
                <p>Didn’t work for {lasted(minutes(x.from, x.to), lang)}. <span className="blog-meta"><WhenHere iso={x.from} lang={lang} /></span></p>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      <p className="note">Something else isn’t working? <a href={`${siteFolder(lang)}/support`}>Write to YuhSupport</a>.</p>
    </PublicPage>
  );
}
