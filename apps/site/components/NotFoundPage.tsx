import { href, navigation } from '@yuhshi/registers';
import { BackLink } from './BackLink';

/** What an address that leads nowhere shows, never a dead end: one screen for every way of getting there. */
export function NotFoundPage({ lang }: { lang: string }) {
  const words = navigation.words as Record<string, Record<string, string>>;
  return (
    <>
      <header className="top" data-part="top-bar">
        <a href={href('home', lang)} aria-label="YuhShi, home">
          <picture>
            <source srcSet="/brand/yuhshi-logo-dark.svg" media="(prefers-color-scheme: dark)" />
            <img src="/brand/yuhshi-logo-light.svg" alt="YuhShi" height={36} />
          </picture>
        </a>
      </header>
      <main id="main">
        <section className="facts" aria-labelledby="nf-title">
          <BackLink pageId="not-found" lang={lang} />
          <h1 id="nf-title">{words.notFoundTitle![lang]}</h1>
          <p>{words.notFoundBody![lang]}</p>
          <p>
            <a className="primary" href={href('home', lang)}>
              {words.goHome![lang]}
            </a>
          </p>
        </section>
      </main>
    </>
  );
}
