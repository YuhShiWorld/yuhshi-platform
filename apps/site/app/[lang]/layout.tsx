import type { Viewport } from 'next';
import localFont from 'next/font/local';
import { notFound } from 'next/navigation';
import { darkTheme, lightTheme, parts } from '@yuhshi/tokens';
import { fontFor, fontStyles } from '@yuhshi/fonts';
import { siteLanguages } from '@yuhshi/registers';
import { FormChecks } from '../../components/FormChecks';
import { LanguageBar } from '../../components/LanguageBar';
import languages from '../../../../registers/languages.v1.json';
import { DayBanner } from '../../components/DayBanner';
import '@yuhshi/tokens/tokens.css';
import './globals.css';

const figtree = localFont({
  src: [
    { path: './fonts/Figtree_400Regular.ttf', weight: '400', style: 'normal' },
    { path: './fonts/Figtree_600SemiBold.ttf', weight: '600', style: 'normal' },
    { path: './fonts/Figtree_700Bold.ttf', weight: '700', style: 'normal' },
  ],
  display: 'swap',
  variable: '--font-figtree',
});

/**
 * Same-site pages the person is likely to open next are prepared ahead by the browser itself
 * (Navigation Framework L16). Browsers skip this with data saver or low battery; nothing leaves YuhShi.
 */
const speculationRules = JSON.stringify({
  prefetch: [{ source: 'document', where: { and: [{ href_matches: '/*' }, { not: { href_matches: '/api/*' } }] }, eagerness: 'moderate' }],
});

/** The ring round the emblem on YuhShi Day (globals.css). */
const R = parts.day.ring;
const dayRing = { '--day-ring': R.size, '--day-ring-ms': `${R.ms}ms`, '--day-ring-image': `conic-gradient(${[...R.colours, R.colours[0]].join(', ')})` } as React.CSSProperties;

const rtl = new Set(['ar', 'fa', 'he', 'ur', 'ps', 'dv', 'yi', 'ckb', 'sd', 'ug']);

/** The site's languages in their own words, for the bar that offers the reader's. */
const OFFERED = languages.languages.filter((l) => siteLanguages.includes(l.code)).map((l) => ({ code: l.code, name: l.native, dir: rtl.has(l.code) ? ('rtl' as const) : ('ltr' as const) }));

export const dynamicParams = false;
export function generateStaticParams() {
  return siteLanguages.map((lang) => ({ lang }));
}

export const metadata = {
  icons: { icon: [{ url: '/yuhshi-favicon-light.svg', type: 'image/svg+xml' }, { url: '/favicon.ico' }], apple: '/apple-touch-icon.png' },
};

export const viewport: Viewport = {
  // The page ends where the on-screen keyboard starts, so the field being typed in stays in view (rule "keyboard").
  interactiveWidget: 'resizes-content',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: lightTheme.background.main },
    { media: '(prefers-color-scheme: dark)', color: darkTheme.background.main },
  ],
};

export default async function LangLayout({ children, params }: { children: React.ReactNode; params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  if (!siteLanguages.includes(lang)) notFound();
  return (
    <html lang={lang} dir={rtl.has(lang.split('-')[0]!) ? 'rtl' : 'ltr'} className={figtree.variable} style={{ ...dayRing, ...(fontFor(lang) ? { '--yh-font-own': `"${fontFor(lang)}"` } : {}) } as React.CSSProperties} suppressHydrationWarning>
      <body>
        {fontStyles([lang]).map((href) => (
          <link key={href} rel="stylesheet" href={href} precedence="default" />
        ))}
        <DayBanner lang={lang} />
        {children}
        <FormChecks />
        {OFFERED.length > 1 ? <LanguageBar lang={lang} languages={OFFERED} close="Close" /> : null}
        <script type="speculationrules" dangerouslySetInnerHTML={{ __html: speculationRules }} />
      </body>
    </html>
  );
}
