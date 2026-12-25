import type { Metadata } from 'next';
import { Breakable } from '../../../components/Breakable';
import { PublicPage } from '../../../components/PublicPage';
import { credits, works, type Work } from '../../../lib/credits';
import { metadataFor } from '../../../lib/seo';
import '../support/support.css';

export const dynamic = 'force-static';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  return metadataFor('open-source', (await params).lang);
}

const Name = ({ name, url }: { name: string; url: string | null }) => (url ? <a href={url} rel="noopener noreferrer"><Breakable text={name} /></a> : <strong><Breakable text={name} /></strong>);
const line = (w: Work) => [w.for, w.by ? `by ${w.by}` : null, w.licence].filter(Boolean).join(' · ');

/** yuhshi.com/open-source: whose free work YuhShi stands on. Read from what is installed when the site is built. */
export default async function OpenSource({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  const { made, servers } = works();
  const by = new Map<string, ReturnType<typeof credits>>();
  for (const c of credits()) by.set(c.licence, [...(by.get(c.licence) ?? []), c]);
  return (
    <PublicPage pageId="open-source" lang={lang} title="Open-source credits">
      <p className="lead">Many people share their work freely. YuhShi is built with it, and we thank every one of them.</p>
      <p className="note"><a href="/open-source.txt">Read every licence in full</a></p>
      <section className="help-group" aria-labelledby="os-made">
        <h2 id="os-made">Letters, drawings and models</h2>
        <ul className="fact-list">
          {made.map((w) => <li key={w.name}><Name name={w.name} url={w.url} /> · {line(w)}</li>)}
        </ul>
      </section>
      <section className="help-group" aria-labelledby="os-software">
        <h2 id="os-software">Software, by licence</h2>
        {[...by].sort(([a], [b]) => a.localeCompare(b, 'en')).map(([licence, list]) => (
          <details key={licence}>
            <summary>{licence}</summary>
            <ul className="fact-list">
              {list.map((c) => <li key={`${c.name}@${c.version}`}><Name name={c.name} url={c.url} /> {c.version}{c.by ? ` · ${c.by}` : ''}</li>)}
            </ul>
          </details>
        ))}
      </section>
      <section className="help-group" aria-labelledby="os-servers">
        <h2 id="os-servers">On YuhShi’s servers</h2>
        <ul className="fact-list">
          {servers.map((w) => <li key={w.name}><Name name={w.name} url={w.url} /> · {w.licence}</li>)}
        </ul>
      </section>
    </PublicPage>
  );
}
