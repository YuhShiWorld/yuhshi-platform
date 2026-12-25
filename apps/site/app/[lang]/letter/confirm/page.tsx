import { siteFolder } from '@yuhshi/registers';
import type { Metadata } from 'next';
import { PublicPage } from '../../../../components/PublicPage';
import { privateLetterPage } from '../../../../lib/letter';

import '../letter.css';

export const dynamic = 'force-dynamic';
export const generateMetadata = (): Metadata => privateLetterPage('Confirm');

/** From the confirming email. A button, not the link itself: mail scanners open links, and only a person may confirm. */
export default async function Confirm({ params, searchParams }: { params: Promise<{ lang: string }>; searchParams: Promise<{ token?: string; problem?: string }> }) {
  const { lang } = await params;
  const { token, problem } = await searchParams;
  return (
    <PublicPage pageId="yuhletter" lang={lang} title="Confirm YuhLetter">
      {problem || !token ? (
        <>
          <p className="error" role="alert">{problem ?? 'This link is not complete. Open it again from the email.'}</p>
          <p className="note"><a href={`${siteFolder(lang)}/letter`}>Back to YuhLetter</a></p>
        </>
      ) : (
        <form className="pledge" method="post" action="/api/letter">
          <input type="hidden" name="lang" value={lang} />
          <input type="hidden" name="step" value="confirm" />
          <input type="hidden" name="token" value={token} />
          <p className="lead">One tap and YuhLetter starts coming to your email.</p>
          <div><button type="submit" className="primary">Yes, send me YuhLetter</button></div>
        </form>
      )}
    </PublicPage>
  );
}
