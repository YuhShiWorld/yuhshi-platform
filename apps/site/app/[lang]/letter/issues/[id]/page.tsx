import { siteFolder } from '@yuhshi/registers';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PublicPage } from '../../../../../components/PublicPage';
import { dateOf } from '../../../../../lib/blog';
import { letterIssue, NOT_NOW, privateLetterPage } from '../../../../../lib/letter';
import '../../letter.css';

export const dynamic = 'force-dynamic';
export const generateMetadata = (): Metadata => privateLetterPage('An issue');

/** A YuhLetter issue on the web: a post that was corrected shows corrected. The posts themselves are what search finds. */
export default async function Issue({ params }: { params: Promise<{ lang: string; id: string }> }) {
  const { lang, id } = await params;
  const r = await letterIssue(id, lang);
  if (r?.status === 404) notFound();
  const issue = r?.data;
  return (
    <PublicPage pageId="yuhletter" lang={lang} title={issue ? `YuhLetter, ${dateOf(issue.at, lang)}` : 'YuhLetter'} inside={!!issue}>
      {!issue ? <p className="notice" role="status">{NOT_NOW}</p> : (
        <>
          {issue.note ? <div className="notice"><strong>From YuhShi</strong><p className="letter-note">{issue.note}</p></div> : null}
          {issue.day ? <div className="blog-card" data-part="card"><h2>{issue.day.title}</h2><p>{issue.day.words}</p><p><a href={`${siteFolder(lang)}/yuhshi-day`}>{issue.day.label}</a></p></div> : null}
          <ul className="blog-list">
            {issue.posts.map((p) => (
              <li key={p.slug} className="blog-card" data-part="card">
                <a href={`${siteFolder(lang)}/blog/${p.slug}`}>{p.title}</a>
                {p.translated ? null : <p className="blog-meta">Not yet in your language</p>}
                {p.inShort.length ? <ul>{p.inShort.map((x) => <li key={x}>{x}</li>)}</ul> : <p>{p.summary}</p>}
              </li>
            ))}
          </ul>
          <p className="note"><a href={`${siteFolder(lang)}/letter`}>Get YuhLetter by email</a></p>
        </>
      )}
    </PublicPage>
  );
}
