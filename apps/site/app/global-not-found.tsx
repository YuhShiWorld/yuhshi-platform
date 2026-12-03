import type { Metadata } from 'next';
import localFont from 'next/font/local';
import { href, navigation } from '@yuhshi/registers';
import '@yuhshi/tokens/tokens.css';
import './[lang]/globals.css';
import { BackLink } from '../components/BackLink';

const figtree = localFont({
  src: [
    { path: './[lang]/fonts/Figtree_400Regular.ttf', weight: '400', style: 'normal' },
    { path: './[lang]/fonts/Figtree_600SemiBold.ttf', weight: '600', style: 'normal' },
    { path: './[lang]/fonts/Figtree_700Bold.ttf', weight: '700', style: 'normal' },
  ],
  display: 'swap',
  variable: '--font-figtree',
});

export const metadata: Metadata = { title: 'Page not found · YuhShi', robots: { index: false, follow: true } };

/**
 * The "not found" screen for every unknown address (Navigation Framework L16): never a dead end. Back retraces the
 * person's own steps; Home is always one tap away. English until more site languages go live.
 */
export default function NotFound() {
  const lang = 'en';
  const words = navigation.words as Record<string, Record<string, string>>;
  return (
    <html lang={lang} dir="ltr" className={figtree.variable}>
      <body>
        <header className="top" data-part="top-bar">
          <a href={href('home', lang)} aria-label="YuhShi, Home">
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
      </body>
    </html>
  );
}
