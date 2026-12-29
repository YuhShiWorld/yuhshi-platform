import { href } from '@yuhshi/registers';
import { inShort, legal, nowAndNext, versionPath, versionsOf, wordsOf, type LegalId } from '../lib/legal';
import { dateOf } from '../lib/blog';
import { BlogWords } from './Blog';
import { PAGE } from './Learn';
import page from './learn.module.css';
import { PublicPage } from './PublicPage';

const OTHERS: Record<LegalId, string> = { terms: 'Terms', privacy: 'Privacy Policy', guidelines: 'Community Guidelines' };

/** One legal document: today's version, or one of its days (rule "legal-pages"). Null when that day has none. */
export function LegalPage({ id, lang, from }: { id: LegalId; lang: string; from?: string }) {
  const s = inShort[id];
  const all = versionsOf(id);
  const { now, next } = nowAndNext(all, new Date().toISOString().slice(0, 10));
  const shown = from ? all.find((v) => v.from === from) ?? null : now;
  const words = shown ? wordsOf(id, shown.from) : null;
  if (from && !words) return null;
  return (
    <PublicPage pageId={id} className={PAGE} lang={lang} title={s.title} inside={Boolean(from)}>
      <div className={page.page}>
        <p className="lead">{s.lead}</p>
        {shown && words ? (
          <>
            <p className="blog-meta">In force from {dateOf(shown.from, lang)}. The English version is binding.</p>
            {from && now && from < now.from ? <p className="notice" role="status">This is an older version. <a href={href(id, lang)}>Read today’s</a>.</p> : null}
            {!from && next ? <p className="notice" role="status">A new version starts on {dateOf(next.from, lang)}. <a href={versionPath(id, next.from, lang)}>Read it now</a>.</p> : null}
          </>
        ) : (
          <p className="notice" role="status">Lawyers are checking this document for the first countries. It will be here before YuhShi opens, and you can read it before you make an account.</p>
        )}
        <section>
          <h2>In short</h2>
          <ul>{s.points.map((p) => <li key={p}>{p}</li>)}</ul>
          {words ? <p className="blog-meta">This is a summary. The document below is what counts.</p> : null}
        </section>
        {words ? <BlogWords words={words} lang={lang} /> : null}
        {shown?.changed.length ? (
          <section>
            <h2>What changed</h2>
            <ul>{shown.changed.map((c) => <li key={c}>{c}</li>)}</ul>
          </section>
        ) : null}
        {all.length > 1 ? (
          <section>
            <h2>All versions</h2>
            <ul>{all.map((v) => <li key={v.from}><a href={versionPath(id, v.from, lang)}>{dateOf(v.from, lang)}</a></li>)}</ul>
          </section>
        ) : null}
        <section>
          <h2>When it changes</h2>
          <p>You are told at least {legal.tellDaysBefore} days before, in plain words. Every version stays readable here.</p>
        </section>
        <section>
          <h2>See also</h2>
          <ul>
            {(Object.keys(OTHERS) as LegalId[]).filter((x) => x !== id).map((x) => <li key={x}><a href={href(x, lang)}>{OTHERS[x]}</a></li>)}
            <li><a href={href('cookies', lang)}>Cookies</a></li>
            <li><a href={href('yuhsafe', lang)}>YuhSafe</a></li>
          </ul>
        </section>
      </div>
    </PublicPage>
  );
}
