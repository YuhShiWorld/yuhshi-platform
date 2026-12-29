import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import { darkTheme, lightTheme } from '@yuhshi/tokens';
import '@yuhshi/tokens/tokens.css';
import { FormChecks } from '../components/FormChecks';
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

// Staff only: never indexed, never followed (L13), nothing cached.
export const metadata: Metadata = {
  title: 'YuhShi staff',
  robots: { index: false, follow: false, nocache: true },
  icons: { icon: [{ url: '/staff/yuhshi-favicon-light.svg', type: 'image/svg+xml', media: '(prefers-color-scheme: light)' }, { url: '/staff/yuhshi-favicon-dark.svg', type: 'image/svg+xml', media: '(prefers-color-scheme: dark)' }, { url: '/staff/favicon.ico' }] },
};

export const viewport: Viewport = {
  // The page ends where the on-screen keyboard starts, so the field being typed in stays in view (rule "keyboard").
  interactiveWidget: 'resizes-content',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: lightTheme.background.main },
    { media: '(prefers-color-scheme: dark)', color: darkTheme.background.main },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" dir="ltr" className={figtree.variable}>
      <body>
        {children}
        <FormChecks />
      </body>
    </html>
  );
}
