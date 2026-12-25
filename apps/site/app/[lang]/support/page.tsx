import { siteFolder } from '@yuhshi/registers';
import type { Metadata } from 'next';
import { support as S } from '@yuhshi/registers/support';
import { PublicPage } from '../../../components/PublicPage';
import { metadataFor } from '../../../lib/seo';
import { helpNow, NOT_NOW } from '../../../lib/support';
import './support.css';

export const dynamic = 'force-dynamic';
export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  return metadataFor('yuhsupport', (await params).lang);
}

/** YuhSupport on the web (build session M1): for anyone, also someone who can't sign in. Works without scripts. */
export default async function Support({ params, searchParams }: { params: Promise<{ lang: string }>; searchParams: Promise<{ problem?: string; service?: string; area?: string }> }) {
  const { lang } = await params;
  const { problem, service, area } = await searchParams;
  const help = await helpNow(lang);
  const sorted = <T extends { name: string }>(l: T[]) => [...l].sort((a, b) => a.name.localeCompare(b.name, lang));
  // The service first, then what about it: two short lists instead of one long one, without scripts.
  const chosen = help?.data?.services.find((s) => s.id === service);
  return (
    <PublicPage pageId="yuhsupport" lang={lang} title="YuhSupport">
      <p className="lead">Write to a person from YuhShi, even when you can’t sign in. Signed in? Write from the app, so we know it’s you.</p>
      <p className="notice">In danger, or worried about someone? Don’t wait for us: call your local emergency number first.</p>
      <p className="note">Your question may be answered already in the <a href={`${siteFolder(lang)}/help`}>Help centre</a>.</p>
      {!help?.data ? <p className="notice" role="status">{NOT_NOW}</p> : !chosen ? (
        <form className="pledge" method="get" action={`${siteFolder(lang)}/support`}>
          <div className="field">
            <label htmlFor="support-service">Which service?</label>
            <select id="support-service" name="service" required defaultValue="">
              <option value="" disabled>Choose one</option>
              {sorted(help.data.services).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
          <div><button type="submit" className="primary">Next</button></div>
        </form>
      ) : (
        <form className="pledge" method="post" action="/api/support">
          <input type="hidden" name="lang" value={lang} />
          <input type="hidden" name="service" value={chosen.id} />
          <p><strong>{chosen.name}</strong> · <a href={`${siteFolder(lang)}/support`}>Choose another service</a></p>
          <div className="field">
            <label htmlFor="support-area">What about it?</label>
            <select id="support-area" name="area" required defaultValue={chosen.areas.some((x) => x.id === area) ? area : ''}>
              <option value="" disabled>Choose one</option>
              {sorted(chosen.areas).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="support-words">What happened?</label>
            <textarea id="support-words" name="words" required rows={6} maxLength={S.words.maxChars} aria-describedby="support-words-hint" />
            <p id="support-words-hint" className="hint">Write in your own language. Never send a password, a code or a card number: YuhSupport doesn’t need them.</p>
          </div>
          <div className="field">
            <label htmlFor="support-email">Your email (optional)</label>
            <input id="support-email" name="email" type="email" maxLength={254} autoComplete="email" aria-describedby="support-email-hint" />
            <p id="support-email-hint" className="hint">Only to tell you that we answered. You also get a private link, so it works without one.</p>
          </div>
          {problem ? <p className="error" role="alert">{problem}</p> : null}
          <div><button type="submit" className="primary">Send</button></div>
        </form>
      )}
    </PublicPage>
  );
}
