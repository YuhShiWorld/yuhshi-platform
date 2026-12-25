import { siteFolder } from '@yuhshi/registers';
import type { Metadata } from 'next';
import { PublicPage } from '../../../components/PublicPage';
import { metadataFor } from '../../../lib/seo';
import { helpNow, NOT_NOW } from '../../../lib/support';
import '../support/support.css';

export const dynamic = 'force-dynamic';
export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  return metadataFor('yuhfaq', (await params).lang);
}

/** The Help centre on the web (YuhFAQ; build session M1): the same answers as in the app. Opens and closes without scripts. */
export default async function HelpCentre({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  const help = await helpNow(lang);
  return (
    <PublicPage pageId="yuhfaq" lang={lang} title="Help centre">
      <p className="lead">Short answers about YuhShi. The app has them too, even without a connection.</p>
      <p className="notice">In danger, or worried about someone? Call your local emergency number first.</p>
      {!help?.data ? <p className="notice" role="status">{NOT_NOW}</p> : help.data.groups.map((g) => (
        <section key={g.id} className="help-group" aria-labelledby={`help-${g.id}`}>
          <h2 id={`help-${g.id}`}>{g.title}</h2>
          {g.answers.map((a) => (
            <details key={a.id} id={a.id}>
              <summary>{a.question}</summary>
              <p>{a.answer}</p>
              {a.screen ? <p className="hint">In the YuhShi app: {a.screen}</p> : null}
            </details>
          ))}
        </section>
      ))}
      <p className="note">Still stuck? <a href={`${siteFolder(lang)}/support`}>Write to YuhSupport</a></p>
    </PublicPage>
  );
}
