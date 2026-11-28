import type { Viewport } from 'next';
import localFont from 'next/font/local';
import { notFound } from 'next/navigation';
import { darkTheme, lightTheme } from '@yuhshi/tokens';
import { siteLanguages } from '@yuhshi/registers';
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

const rtl = new Set(['ar', 'fa', 'he', 'ur', 'ps', 'dv', 'yi', 'ckb', 'sd', 'ug']);

export const dynamicParams = false;
export function generateStaticParams() {
  return siteLanguages.map((lang) => ({ lang }));
}

export const metadata = {
  icons: { icon: [{ url: '/yuhshi-favicon-light.svg', type: 'image/svg+xml' }, { url: '/favicon.ico' }], apple: '/apple-touch-icon.png' },
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: lightTheme.background.main },
    { media: '(prefers-color-scheme: dark)', color: darkTheme.background.main },
  ],
};

export default async function LangLayout({ children, params }: { children: React.ReactNode; params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  if (!siteLanguages.includes(lang)) notFound();
  return (
    <html lang={lang} dir={rtl.has(lang.split('-')[0]!) ? 'rtl' : 'ltr'} className={figtree.variable}>
      <body>{children}</body>
    </html>
  );
}
