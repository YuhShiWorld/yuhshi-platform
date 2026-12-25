import type { Metadata } from 'next';
import localFont from 'next/font/local';
import '@yuhshi/tokens/tokens.css';
import './[lang]/globals.css';
import { NotFoundPage } from '../components/NotFoundPage';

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
  return (
    <html lang={lang} dir="ltr" className={figtree.variable}>
      <body>
        <NotFoundPage lang={lang} />
      </body>
    </html>
  );
}
