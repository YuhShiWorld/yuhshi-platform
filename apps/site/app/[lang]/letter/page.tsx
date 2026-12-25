import { siteFolder } from '@yuhshi/registers';
import type { Metadata } from 'next';
import { PublicPage } from '../../../components/PublicPage';
import { LetterForm } from '../../../components/LetterForm';
import { letterStart, NOT_NOW, timeZones } from '../../../lib/letter';
import { metadataFor } from '../../../lib/seo';
import './letter.css';

export const dynamic = 'force-dynamic';
export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  return metadataFor('yuhletter', lang);
}

/** yuhshi.com/letter: YuhLetter for anyone, with or without an account. Confirmed by email before anything is sent. */
export default async function Letter({ params, searchParams }: { params: Promise<{ lang: string }>; searchParams: Promise<{ sent?: string; problem?: string }> }) {
  const { lang } = await params;
  const { sent, problem } = await searchParams;
  const start = (await letterStart())?.data;
  return (
    <PublicPage pageId="yuhletter" lang={lang} title="YuhLetter">
      <p className="lead">YuhShi’s news by email, on the day you choose. No tracking, and you can stop at any time.</p>
      {problem ? <p className="error" role="alert">{problem}</p> : null}
      {sent ? (
        <p className="notice" role="status">Check your email. YuhLetter starts once you open the link in it and confirm. If the address is already on YuhLetter, no email comes.</p>
      ) : start ? (
        <LetterForm lang={lang} start={start} zones={timeZones()} />
      ) : (
        <p className="notice" role="status">{NOT_NOW}</p>
      )}
      <p className="note">Prefer to read on the web? It’s all in <a href={`${siteFolder(lang)}/blog`}>YuhBlog</a>.</p>
    </PublicPage>
  );
}
