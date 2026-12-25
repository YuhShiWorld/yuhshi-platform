import { siteFolder } from '@yuhshi/registers';
import type { Metadata } from 'next';
import { feedback as F } from '@yuhshi/registers/feedback';
import { PublicPage } from '../../../components/PublicPage';
import { metadataFor } from '../../../lib/seo';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  return metadataFor('feedback', lang);
}

/**
 * yuhshi.com/feedback (B26, LOCKED): YuhFeedback for people not signed in. A plain form that works without scripts;
 * nothing is kept about the sender. Faults go to Help and safety matters to Report, never here.
 */
export default async function Feedback({ params, searchParams }: { params: Promise<{ lang: string }>; searchParams: Promise<{ sent?: string; problem?: string }> }) {
  const { lang } = await params;
  const { sent, problem } = await searchParams;
  return (
    <PublicPage pageId="feedback" lang={lang} title={F.name.product}>
      <p className="lead">Tell us how to make YuhShi better. Only YuhShi staff read it, and nothing about you is kept.</p>
      {sent ? (
        <p className="notice" role="status">Thank you. It’s on its way to the YuhShi team.</p>
      ) : (
        <form className="pledge" method="post" action="/api/feedback">
          <input type="hidden" name="lang" value={lang} />
          <div className="field">
            <label htmlFor="feedback-kind">What is it?</label>
            <select id="feedback-kind" name="kind" required defaultValue="">
              <option value="" disabled>Choose one</option>
              {F.kinds.map((k) => <option key={k.id} value={k.id}>{k.en}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="feedback-words">Your words</label>
            <textarea id="feedback-words" name="words" required rows={6} maxLength={F.limits.wordsMax} aria-describedby="feedback-words-hint" />
            <p id="feedback-words-hint" className="hint">In any language. Please don’t include private details.</p>
          </div>
          {problem ? <p className="error" role="alert">{problem}</p> : null}
          <div>
            <button type="submit" className="primary">Send</button>
          </div>
        </form>
      )}
      <p className="note">
        Something not working? <a href={`${siteFolder(lang)}/help`}>Help</a>. A safety matter? Use Report in the YuhShi app so the safety team sees it at once.
      </p>
    </PublicPage>
  );
}
