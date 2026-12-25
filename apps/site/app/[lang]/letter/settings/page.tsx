import { siteFolder } from '@yuhshi/registers';
import type { Metadata } from 'next';
import { PublicPage } from '../../../../components/PublicPage';
import { LetterForm } from '../../../../components/LetterForm';
import { letterMine, letterStart, NOT_NOW, privateLetterPage, timeZones } from '../../../../lib/letter';
import '../letter.css';

export const dynamic = 'force-dynamic';
export const generateMetadata = (): Metadata => privateLetterPage('Your choices');

/** From every YuhLetter: change topics, day or time, or stop, without signing in. */
export default async function Settings({ params, searchParams }: { params: Promise<{ lang: string }>; searchParams: Promise<{ key?: string; stop?: string; done?: string; problem?: string }> }) {
  const { lang } = await params;
  const { key, stop, done, problem } = await searchParams;
  const [start, mine] = key ? await Promise.all([letterStart(), letterMine(key)]) : [null, null];
  const stopForm = (
    <form method="post" action="/api/letter">
      <input type="hidden" name="lang" value={lang} />
      <input type="hidden" name="step" value="stop" />
      <input type="hidden" name="key" value={key ?? ''} />
      <button type="submit" className={stop ? 'primary' : 'letter-second'}>Unsubscribe</button>
    </form>
  );
  const gone = (
    <>
      <p className="notice" role="status">{done === 'stopped' ? 'You’re unsubscribed. Your address has been deleted from YuhLetter.' : 'This address isn’t on YuhLetter.'}</p>
      <p className="note"><a href={`${siteFolder(lang)}/letter`}>Get YuhLetter</a></p>
    </>
  );
  return (
    <PublicPage pageId="yuhletter" lang={lang} title={stop ? 'Stop YuhLetter' : 'Your YuhLetter'} inside>
      {problem ? <p className="error" role="alert">{problem}</p> : null}
      {done === 'stopped' || !key || mine?.status === 404 ? gone : !start?.data || !mine?.data ? (
        <p className="notice" role="status">{NOT_NOW}</p>
      ) : stop ? (
        <>
          <p className="lead">Your address is deleted from YuhLetter straight away.</p>
          {stopForm}
          <p className="note"><a href={`${siteFolder(lang)}/letter/settings?key=${encodeURIComponent(key)}`}>Change topics or day instead</a></p>
        </>
      ) : (
        <>
          {done ? <p className="notice" role="status">{done === 'confirmed' ? 'You’re on YuhLetter. Your next one comes on the day below.' : 'Saved.'}</p> : null}
          <LetterForm lang={lang} start={start.data} zones={timeZones(mine.data.timeZone)} mine={mine.data} privateKey={key} />
          {stopForm}
        </>
      )}
    </PublicPage>
  );
}
