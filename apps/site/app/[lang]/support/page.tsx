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
export default async function Support({ params, searchParams }: { params: Promise<{ lang: string }>; searchParams: Promise<{ problem?: string }> }) {
  const { lang } = await params;
  const { problem } = await searchParams;
  const help = await helpNow(lang);
  return (
    <PublicPage pageId="yuhsupport" lang={lang} title="YuhSupport">
      <p className="lead">Write to a person from YuhShi, even when you can’t sign in. Signed in? Write from the app, so we know it’s you.</p>
      <p className="notice">In danger, or worried about someone? Don’t wait for us: call your local emergency number first.</p>
      <p className="note">Your question may be answered already in the <a href={`${siteFolder(lang)}/help`}>Help centre</a>.</p>
      {!help?.data ? <p className="notice" role="status">{NOT_NOW}</p> : (
        <form className="pledge" method="post" action="/api/support">
          <input type="hidden" name="lang" value={lang} />
          <div className="field">
            <label htmlFor="support-topic">What is it about?</label>
            <select id="support-topic" name="topic" required defaultValue="">
              <option value="" disabled>Choose one</option>
              {[...help.data.topics].sort((a, b) => a.name.localeCompare(b.name, lang)).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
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
