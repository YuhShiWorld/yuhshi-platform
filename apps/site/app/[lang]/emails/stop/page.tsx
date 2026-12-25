import type { Metadata } from 'next';
import { company, ORIGIN } from '@yuhshi/registers';
import { emails as E } from '@yuhshi/registers/emails';
import { PublicPage } from '../../../../components/PublicPage';
import '../../letter/letter.css';

export const dynamic = 'force-dynamic';
/** Reached from an email with a private key: never listed, and the address is never passed on to another site. */
export const generateMetadata = (): Metadata => ({ metadataBase: new URL(ORIGIN), title: `Stop these emails · ${company.name}`, robots: { index: false, follow: false }, referrer: 'no-referrer' });

const NAMES: Record<string, string> = { 'keep-ups': 'summaries of what you missed', bookings: 'booking reminders', learning: 'learning emails', creators: 'emails for creators', business: 'emails about your business', 'yuhshi-day': 'emails about YuhShi Day' };
const APP = `https://app.${new URL(ORIGIN).hostname}/settings/emails`;

/** One button and nothing to sign in to; it works without scripts. */
export default async function Stop({ params, searchParams }: { params: Promise<{ lang: string }>; searchParams: Promise<{ key?: string; choice?: string; done?: string; problem?: string }> }) {
  const { lang } = await params;
  const { key, choice, done, problem } = await searchParams;
  const what = E.choices.some((c) => c.id === choice) ? NAMES[choice!] : undefined;
  return (
    <PublicPage pageId="yuhsupport" lang={lang} title="Stop these emails">
      {problem ? <p className="error" role="alert">{problem === 'away' ? 'YuhShi can’t be reached right now. Try again in a moment.' : 'This link doesn’t work any more. Change it in YuhShi instead.'}</p> : null}
      {done && what ? (
        <p className="notice success" role="status">{`Done. You won’t get ${what} any more.`}</p>
      ) : key && what ? (
        <>
          <p className="lead">{`You won’t get ${what} any more. Emails about your account, money, safety and support still come.`}</p>
          <form method="post" action="/api/emails/stop">
            <input type="hidden" name="page" value="1" />
            <input type="hidden" name="lang" value={lang} />
            <input type="hidden" name="key" value={key} />
            <input type="hidden" name="choice" value={choice} />
            <button type="submit" className="primary">Stop them</button>
          </form>
        </>
      ) : <p className="notice" role="status">This link isn’t complete. Change it in YuhShi instead.</p>}
      <p className="note"><a href={APP}>Email settings in YuhShi</a></p>
    </PublicPage>
  );
}
