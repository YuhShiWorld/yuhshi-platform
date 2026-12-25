import { ORIGIN, siteFolder } from '@yuhshi/registers';
import { blog } from '@yuhshi/registers/blog';
import { dateOf, type BlogOne } from '../lib/blog';
import { BlogFrame, BlogWords, JsonLd, PostCard, postData } from './Blog';
import { Listen } from './Listen';
import { plainWords } from '@yuhshi/registers/blog';

/** One YuhBlog post (B25): title, author, date, reading time, In short, the words, topics, Share (the address only), related. */
export function PostBody({ d, lang }: { d: BlogOne; lang: string }) {
  const p = d.post;
  const names = p.topics.map((t) => d.topics.find((x) => x.id === t)).filter((t): t is NonNullable<typeof t> => Boolean(t));
  return (
    <BlogFrame lang={lang} title={p.title}>
      <JsonLd data={postData(p, lang)} />
      {d.preview ? <p className="notice" role="status">Preview for reviewers. Not public and never in search.</p> : null}
      <p className="blog-meta">
        {[p.author, dateOf(p.publishedAt, lang), `${p.minutes} min read`].filter(Boolean).join(' · ')}
        {p.updatedAt ? ` · Updated on ${dateOf(p.updatedAt, lang)}${p.correction ? `: ${p.correction}` : ''}` : ''}
      </p>
      {p.cover ? <img src={`/api/blog/pictures/${p.cover.id}?w=1600`} alt={p.cover.alt} decoding="async" style={{ width: '100%', aspectRatio: '16 / 9', objectFit: 'cover', borderRadius: 'var(--yh-card-radius)' }} /> : null}
      {p.inShort.length ? (
        <section className="blog-short" aria-labelledby="in-short">
          <h2 id="in-short">In short</h2>
          <ul>{p.inShort.map((l, k) => <li key={k}>{l}</li>)}</ul>
        </section>
      ) : null}
      {/* Not translated yet into the reader's language: the English post, said plainly (blog.translation.failed). */}
      {p.notInLanguage ? <p className="note" role="status">Not yet in your language. Here is the English post.</p> : null}
      {p.binding && p.translated ? <p className="note">{blog.bindingEnglish.note}</p> : null}
      {/* Listen: read aloud on this device with its own voices, nothing sent anywhere (blog.reading.listen). */}
      <Listen text={`${p.title}. ${plainWords(p.words)}`} lang={p.lang ?? lang} speeds={blog.reading.listen.speeds} />
      <BlogWords words={p.words} lang={lang} />
      {names.length ? (
        <ul className="blog-chips" aria-label="Topics">
          {names.map((t) => <li key={t.id}><a href={`${siteFolder(lang)}/blog/topics/${t.id}`}>{t.name}</a></li>)}
        </ul>
      ) : null}
      {d.series ? (
        <nav aria-label="Series" className="blog-pages">
          {d.series.map((s) => (s.part === p.series?.part ? <span key={s.slug}>{blog.series.label.replace('{n}', String(s.part)).replace('{of}', String(d.series!.length))}</span> : <a key={s.slug} href={`${siteFolder(lang)}/blog/${s.slug}`}>{s.title}</a>))}
        </nav>
      ) : null}
      <p>
        Share: <span dir="ltr">{`${ORIGIN}${siteFolder(lang)}/blog/${p.slug}`}</span>
      </p>
      {p.discussion ? <p><a href={p.discussion}>Talk about it in YuhShi</a></p> : null}
      {d.related.length ? (
        <section className="stack" aria-labelledby="related">
          <h2 id="related">Related posts</h2>
          <ul className="blog-list">{d.related.map((x) => <li key={x.slug}><PostCard p={x} lang={lang} topics={d.topics} /></li>)}</ul>
        </section>
      ) : null}
    </BlogFrame>
  );
}
