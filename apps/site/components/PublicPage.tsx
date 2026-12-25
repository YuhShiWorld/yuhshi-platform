import type { ReactNode } from 'react';
import { href } from '@yuhshi/registers';
import { BackLink } from './BackLink';
import { Breadcrumbs } from './Breadcrumbs';
import { Footer } from './Footer';
import { structuredData } from '../lib/seo';

/** The frame every public page below Home shares: skip link, logo, Back, breadcrumbs, footer and structured data. */
export function PublicPage({ pageId, lang, title, className, inside = false, children }: { /** One thing inside the page (an event, a country): the trail and Back lead to the page itself. */ inside?: boolean; pageId: string; lang: string; title: string; className?: string; children: ReactNode }) {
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
        <section className={className ?? 'facts'} aria-labelledby={`${pageId}-title`}>
          <BackLink pageId={pageId} lang={lang} inside={inside} />
          <Breadcrumbs pageId={pageId} lang={lang} {...(inside ? { inside: title } : {})} />
          <h1 id={`${pageId}-title`}>{title}</h1>
          {children}
        </section>
      </main>
      <Footer lang={lang} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData(pageId, lang)) }} />
    </>
  );
}
