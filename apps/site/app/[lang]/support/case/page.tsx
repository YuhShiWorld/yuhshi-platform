import { siteFolder } from '@yuhshi/registers';
import type { Metadata } from 'next';
import { support as S } from '@yuhshi/registers/support';
import { PublicPage } from '../../../../components/PublicPage';
import { privateCasePage, supportPost, type OpenCase } from '../../../../lib/support';
import '../support.css';

export const dynamic = 'force-dynamic';
export const generateMetadata = (): Metadata => privateCasePage();

/** One conversation with YuhSupport, behind the private link its writer was given. */
export default async function Case({ params, searchParams }: { params: Promise<{ lang: string }>; searchParams: Promise<{ key?: string; sent?: string; problem?: string }> }) {
  const { lang } = await params;
  const { key, sent, problem } = await searchParams;
  const r = key ? await supportPost<OpenCase>('/open', { key }) : null;
  const c = r?.ok ? r.data : null;
  const when = (at: string) => `${new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }).format(new Date(at))} UTC`;
  // Messages and changes in the order they happened.
  const rows = c ? [...c.messages.map((m) => ({ at: m.at, m, e: null })), ...(c.lines ?? []).map((e) => ({ at: e.at, m: null, e }))].sort((a, b) => a.at.localeCompare(b.at)) : [];
  return (
    <PublicPage pageId="yuhsupport" lang={lang} title="Your messages">
      {!c ? (
        <>
          <p className="notice" role="status">{r && !r.ok && !r.missing ? r.message : 'This conversation isn’t available. Check that you opened the whole link.'}</p>
          <p className="note"><a href={`${siteFolder(lang)}/support`}>Write to YuhSupport</a></p>
        </>
      ) : (
        <>
          {sent ? <p className="notice success" role="status">{sent === 'first' ? 'Sent. Save this page: it is your way back to this conversation.' : 'Sent.'}</p> : null}
          {c.urgent ? <p className="notice"><strong>If you or someone else is in danger, don’t wait for us.</strong> Call your local emergency number now.</p> : null}
          <div className="support-who">
            <span className="support-face" aria-hidden="true">
              <picture>
                <source srcSet="/brand/yuhshi-emblem-dark.svg" media="(prefers-color-scheme: dark)" />
                <img src="/brand/yuhshi-emblem-light.svg" alt="" />
              </picture>
            </span>
            <div>
              <p><strong>YuhSupport</strong></p>
              <p className="hint">A person from YuhShi · {c.number} · {c.status && c.state === 'open' ? c.status : { open: 'Waiting for YuhSupport', answered: 'Answered', closed: 'Closed. Write again to open it.' }[c.state]}</p>
            </div>
          </div>
          <ul className="support-thread" aria-label="Messages">
            {rows.map(({ m, e }, i) => m ? (
              <li key={i} className={m.mine ? 'mine' : undefined}>
                <p className="hint">{m.mine ? 'You' : m.by ? `${m.by} · YuhSupport` : 'YuhSupport'} · {when(m.at)}{m.mine ? ` · ${m.read ? 'Read' : 'Sent'}` : ''}</p>
                <p dir="auto">{m.words}</p>
              </li>
            ) : <li key={i} className="support-line">{e!.words} · {when(e!.at)}</li>)}
          </ul>
          <form className="pledge" method="post" action="/api/support">
            <input type="hidden" name="lang" value={lang} />
            <input type="hidden" name="step" value="more" />
            <input type="hidden" name="key" value={key} />
            <div className="field">
              <label htmlFor="support-more">Write to YuhSupport</label>
              <textarea id="support-more" name="words" required rows={4} maxLength={S.words.maxChars} aria-describedby="support-more-hint" />
              <p id="support-more-hint" className="hint">Never send a password, a code or a card number.</p>
            </div>
            {problem ? <p className="error" role="alert">{problem}</p> : null}
            <div><button type="submit" className="primary">Send</button></div>
          </form>
          <p className="note"><a href={`${siteFolder(lang)}/support/case?key=${encodeURIComponent(key!)}`}>Look for an answer</a></p>
        </>
      )}
    </PublicPage>
  );
}
