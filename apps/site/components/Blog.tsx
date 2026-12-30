import type { ReactNode } from 'react';
import { iconSvg } from '@yuhshi/icons';
import { href, ORIGIN, trail, siteFolder, siteHome } from '@yuhshi/registers';
import { blocksOf, blog, isOutside, type Inline } from '@yuhshi/registers/blog';
import { dateOf, type BlogBrief, type BlogTopic } from '../lib/blog';
import { Footer } from './Footer';

/**
 * The pages under YuhBlog (B25): one reading column; Back goes to YuhBlog, with the trail Home › YuhBlog › this page.
 * (YuhBlog's home itself is a public page, framed by PublicPage.)
 */
export function BlogFrame({ lang, title, children }: { lang: string; title: string; children: ReactNode }) {
  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <header className="top" data-part="top-bar">
        <a href={href('home', lang)} aria-label="YuhShi, home">
          <picture>
            <source srcSet="/brand/yuhshi-logo-dark.svg" media="(prefers-color-scheme: dark)" />
            <img src="/brand/yuhshi-logo-light.svg" alt="YuhShi" height={36} />
          </picture>
        </a>
      </header>
      <main id="main">
        <section className="facts blog-page" aria-labelledby="blog-title">
          <a className="back" href={`${siteFolder(lang)}/blog`}>
            <span className="back-icon" aria-hidden="true" dangerouslySetInnerHTML={{ __html: iconSvg('back') }} />
            <span>{blog.name.product}</span>
          </a>
          <nav aria-label="Breadcrumb" className="crumbs">
            <ol>
              <li><a href={href('home', lang)}>{trail('blog', lang)[0]?.label ?? 'Home'}</a></li>
              <li><a href={`${siteFolder(lang)}/blog`}>{blog.name.product}</a></li>
              <li><span aria-current="page">{title}</span></li>
            </ol>
          </nav>
          <h1 id="blog-title">{title}</h1>
          <div className="blog stack">{children}</div>
        </section>
      </main>
      <Footer lang={lang} />
    </>
  );
}

/** Links to other sites go through YuhShi's outside-link notice (F1); YuhShi's own stay as they are. */
const hrefFor = (href: string, lang: string) => (href.startsWith('/') ? `${siteFolder(lang)}${href}` : isOutside(href) ? `${siteFolder(lang)}/outside?to=${encodeURIComponent(href)}` : href);

function Words({ parts, lang }: { parts: Inline[]; lang: string }) {
  return (
    <>
      {parts.map((p, k) =>
        p.t === 'strong' ? <strong key={k}>{p.text}</strong> : p.t === 'em' ? <em key={k}>{p.text}</em> : p.t === 'link' ? <a key={k} href={hrefFor(p.href, lang)} rel={isOutside(p.href) ? 'nofollow' : undefined}>{p.text}</a> : <span key={k}>{p.text}</span>,
      )}
    </>
  );
}

/** A post's words, drawn from the safe blocks only (never HTML from the post). */
export function BlogWords({ words, lang }: { words: string; lang: string }) {
  return (
    <div className="blog-words">
      {blocksOf(words).map((b, k) => {
        switch (b.t) {
          case 'h2':
            return <h2 key={k} id={b.id}>{b.text}</h2>;
          case 'h3':
            return <h3 key={k} id={b.id}>{b.text}</h3>;
          case 'p':
            return <p key={k}><Words parts={b.parts} lang={lang} /></p>;
          case 'ul':
          case 'ol': {
            const List = b.t;
            return <List key={k}>{b.items.map((i, j) => <li key={j}><Words parts={i} lang={lang} /></li>)}</List>;
          }
          case 'quote':
            return <blockquote key={k}><Words parts={b.parts} lang={lang} /></blockquote>;
          case 'picture':
            return <img key={k} src={`/api/blog/pictures/${b.id}?w=800`} alt={b.alt} loading="lazy" decoding="async" style={{ width: '100%', height: 'auto', aspectRatio: 'auto 16 / 9', borderRadius: 'var(--yh-card-radius)' }} />;
          case 'video':
            return <p key={k}><a className="button primary" href={`${siteFolder(lang)}/glint/${b.code}`}>Watch on YuhShi</a></p>;
        }
      })}
    </div>
  );
}

export function TopicChips({ topics, lang, current }: { topics: BlogTopic[]; lang: string; current?: string }) {
  if (!topics.length) return null;
  return (
    <nav aria-label="Topics">
      <ul className="blog-chips">
        <li><a href={`${siteFolder(lang)}/blog`} aria-current={current ? undefined : 'page'}>All</a></li>
        {topics.map((t) => (
          <li key={t.id}><a href={`${siteFolder(lang)}/blog/topics/${t.id}`} aria-current={current === t.id ? 'page' : undefined}>{t.name}</a></li>
        ))}
      </ul>
    </nav>
  );
}

export function PostCard({ p, lang, big = false, topics }: { p: BlogBrief; lang: string; big?: boolean; topics: BlogTopic[] }) {
  const H = big ? 'h2' : 'h3';
  const names = p.topics.map((t) => topics.find((x) => x.id === t)?.name ?? t);
  return (
    <article className="blog-card" data-part="card">
      {p.cover ? <img src={`/api/blog/pictures/${p.cover.id}?w=800`} alt={p.cover.alt} loading={big ? 'eager' : 'lazy'} decoding="async" style={{ width: '100%', aspectRatio: '16 / 9', objectFit: 'cover', borderRadius: 'var(--yh-card-radius)' }} /> : null}
      <H><a href={`${siteFolder(lang)}/blog/${p.slug}`}>{p.title}</a></H>
      <p>{p.summary}</p>
      <p className="blog-meta">{[names.join(', '), dateOf(p.publishedAt, lang), `${p.minutes} min read`].filter(Boolean).join(' · ')}</p>
    </article>
  );
}

/** Structured data for a post (BlogPosting with YuhShi / CruxOmni Group as publisher, and its breadcrumbs). */
export function postData(p: BlogBrief, lang: string): object[] {
  const url = `${ORIGIN}${siteFolder(lang)}/blog/${p.slug}`;
  return [
    { '@context': 'https://schema.org', '@type': 'BlogPosting', headline: p.title, description: p.summary, url, inLanguage: lang, datePublished: p.publishedAt, dateModified: p.updatedAt ?? p.publishedAt, author: { '@type': 'Person', name: p.author }, publisher: { '@type': 'Organization', name: 'YuhShi', parentOrganization: { '@type': 'Organization', name: 'CruxOmni Group' } }, isPartOf: { '@type': 'Blog', name: blog.name.product, url: `${ORIGIN}${siteFolder(lang)}/blog` } },
    { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'YuhShi', item: `${ORIGIN}${siteHome(lang)}` }, { '@type': 'ListItem', position: 2, name: blog.name.product, item: `${ORIGIN}${siteFolder(lang)}/blog` }, { '@type': 'ListItem', position: 3, name: p.title, item: url }] },
  ];
}

export function JsonLd({ data }: { data: object | object[] }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, '\\u003c') }} />;
}
