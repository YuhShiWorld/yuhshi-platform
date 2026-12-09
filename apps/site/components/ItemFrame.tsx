import type { ReactNode } from 'react';
import { href } from '@yuhshi/registers';
import { Footer } from './Footer';

/** The frame of a shared item or a profile: logo, the page, the footer. */
export function ItemFrame({ lang, title, children }: { lang: string; title: string; children: ReactNode }) {
  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <header className="top" data-part="top-bar">
        <a href={href('home', lang)} aria-label="YuhShi, Home">
          <picture>
            <source srcSet="/brand/yuhshi-logo-dark.svg" media="(prefers-color-scheme: dark)" />
            <img src="/brand/yuhshi-logo-light.svg" alt="YuhShi" height={36} />
          </picture>
        </a>
      </header>
      <main id="main">
        <section className="facts" aria-labelledby="item-title">
          <h1 id="item-title">{title}</h1>
          {children}
        </section>
      </main>
      <Footer lang={lang} />
    </>
  );
}
