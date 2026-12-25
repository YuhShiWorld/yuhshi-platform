import type { Metadata } from 'next';
import { ORIGIN } from '@yuhshi/registers';
import { filterValues, OPEN_ERRORS, OPEN_ORIGIN, OPEN_THINGS, yuhdev as R } from '@yuhshi/registers/yuhdev';
import { Code } from '../../../../components/Code';
import { PAGE } from '../../../../components/Learn';
import page from '../../../../components/learn.module.css';
import styles from '../../../../components/developers.module.css';
import { PublicPage } from '../../../../components/PublicPage';
import { metadataFor } from '../../../../lib/seo';

type Props = { params: Promise<{ lang: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return metadataFor('yuhapi', (await params).lang);
}
const json = (v: unknown) => JSON.stringify(v, null, 1);
const Fields = ({ of }: { of: Record<string, string> }) => (
  <dl className={styles.fields}>
    {Object.entries(of).map(([k, v]) => <div key={k}><dt><code>{k}</code></dt>: <dd>{v}</dd></div>)}
  </dl>
);

/** yuhshi.com/developers/api: made whole from the register, like the answers themselves and the OpenAPI description. */
export default async function ApiPage({ params }: Props) {
  const { lang } = await params;
  return (
    <PublicPage pageId="yuhapi" className={PAGE} lang={lang} title="YuhAPI">
      <div className={page.page}>
        <p className="lead">Every address, what it answers and an example.</p>
        <h2>Before you start</h2>
        <ul>
          <li>Every address starts with <code>{OPEN_ORIGIN.replace('https://', '')}</code>, over HTTPS.</li>
          <li>Send your key each time, in the header below.</li>
          <li>Answers are JSON. A list has <code>items</code>, one thing by its code has <code>item</code>.</li>
          <li>{R.open.newest}</li>
        </ul>
        <Code>{'Authorization: Bearer yk_…'}</Code>
        <p>For your own tools, all of it is described in the OpenAPI way: <a href={`${OPEN_ORIGIN}/openapi`}>get the description</a>.</p>
        <h2>When it says no</h2>
        <Fields of={Object.fromEntries(Object.entries(OPEN_ERRORS))} />
        <p>Only 429 and 503 are worth trying again as they are. Each has a <code>message</code> in plain words.</p>
        {OPEN_THINGS.map((t) => (
          <section key={t.id} className={styles.thing} aria-labelledby={t.id}>
            <h2 id={t.id}>{t.what}</h2>
            <Code>{`GET /${t.id}\nGET /${t.id}/{code}`}</Code>
            {Object.keys(t.filters).length ? <><h3>Filters of the list</h3><Fields of={Object.fromEntries(Object.entries(t.filters).map(([k, v]) => [k, filterValues(t.id, k) ? `${v}: ${filterValues(t.id, k)!.join(', ')}` : v]))} /></> : null}
            <h3>What you get</h3>
            <Fields of={t.about && !t.fields.about ? { ...t.fields, about: 'its longer words; only when you ask for one' } : t.fields} />
            <details>
              <summary>Example</summary>
              <Code>{json(t.example)}</Code>
            </details>
          </section>
        ))}
        <section className={styles.thing} aria-labelledby="translate">
          <h2 id="translate">Translation</h2>
          <Code>{'POST /translate'}</Code>
          <h3>What you send</h3>
          <Fields of={{ text: `the words, up to ${R.limits.translateMax.toLocaleString('en')} characters`, to: 'a language code from /languages', from: 'the same; leave it out and YuhShi finds it' }} />
          <h3>What you get</h3>
          <Fields of={{ text: 'the words in the other language', from: 'the language they were in', to: 'the language they are in now', characters: 'how many were counted' }} />
        </section>
        <div className={page.group}><a className="button secondary" href={`https://app.${new URL(ORIGIN).host}/developers`}>Get a key in YuhShi</a></div>
      </div>
    </PublicPage>
  );
}
