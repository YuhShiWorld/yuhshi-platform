import type { Metadata } from 'next';
import { continueRules as R } from '@yuhshi/registers/continue';
import { darkTheme } from '@yuhshi/tokens';
import { PublicPage } from '../../../../components/PublicPage';
import { metadataFor } from '../../../../lib/seo';
import { buttonHtml, buttonWords } from '../../../../lib/continue-button';
import css from '../../../../components/continue-guide.module.css';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  return metadataFor('developers-button', lang);
}

const SHEET = '<link rel="stylesheet" href="https://yuhshi.com/brand/continue-with-yuhshi.css">';

/** yuhshi.com/developers/button: the official button in light and dark, full width and round, with its rules. */
export default async function Button({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  const samples = [
    { id: 'light-full', theme: 'light', shape: 'full', name: 'Light, full width' },
    { id: 'dark-full', theme: 'dark', shape: 'full', name: 'Dark, full width' },
    { id: 'auto-inline', theme: 'auto', shape: 'inline', name: 'Follows the device’s theme' },
    { id: 'light-round', theme: 'light', shape: 'round', name: 'Round, where there is little room' },
  ] as const;
  return (
    <PublicPage pageId="developers-button" lang={lang} title="The Continue with YuhShi button" className={`facts ${css.guide}`}>
      <link rel="stylesheet" href="/brand/continue-with-yuhshi.css" precedence="default" />
      <p>Link the style sheet once, then paste the button where people sign in. It sends them to your sign-in address, which starts Continue with YuhShi.</p>
      <pre className={css.code} data-part="scroll-row" tabIndex={0}><code>{SHEET}</code></pre>
      <div className={css.buttons}>
        {samples.map((s) => {
          const html = buttonHtml({ href: '#', theme: s.theme, shape: s.shape, base: '' });
          return (
            <div key={s.id} className={css.sample} data-part="card" style={s.theme === 'dark' ? { background: darkTheme.background.main, color: darkTheme.text.primary } : undefined}>
              <h2 style={{ margin: 0, fontSize: '1rem' }}>{s.name}</h2>
              <div dangerouslySetInnerHTML={{ __html: html }} />
              <pre className={css.code} data-part="scroll-row" tabIndex={0}><code>{buttonHtml({ href: 'YOUR_SIGN_IN_ADDRESS', theme: s.theme, shape: s.shape })}</code></pre>
            </div>
          );
        })}
      </div>
      <h2>In other languages</h2>
      <p>Use the words for the language of your page. YuhShi adds more as its languages pass their testing.</p>
      <dl>
        {Object.entries(buttonWords).map(([l, words]) => (
          <div key={l} style={{ display: 'contents' }}>
            <dt><code>{l}</code></dt>
            <dd lang={l} dir={l === 'ar' ? 'rtl' : 'ltr'}>{words}</dd>
          </div>
        ))}
      </dl>
      <h2>Rules</h2>
      <p className={css.rules}>{R.button.rules.replace(/([/.])(?=[a-z])/g, '$1\u200B')}</p>
    </PublicPage>
  );
}
