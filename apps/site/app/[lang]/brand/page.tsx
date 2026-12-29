import type { Metadata } from 'next';
import { TAGLINE } from '@yuhshi/contracts';
import { company, href, names } from '@yuhshi/registers';
import { brand } from '@yuhshi/tokens';
import styles from '../../../components/company.module.css';
import { PAGE } from '../../../components/Learn';
import page from '../../../components/learn.module.css';
import { LogoFiles } from '../../../components/LogoFiles';
import { PublicPage } from '../../../components/PublicPage';
import { metadataFor } from '../../../lib/seo';

type Props = { params: Promise<{ lang: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return metadataFor('brand', (await params).lang);
}

const COLOURS = [
  ['Spirit', brand.spirit, 'The colour of YuhShi: buttons and links.'],
  ['Human', brand.human, 'People, and what is shared.'],
  ['Pulse', brand.pulse, 'What is live.'],
  ['Horizon', brand.horizon, 'Warmth, and places far away.'],
  ['Orbit', brand.orbit, 'What moves between people.'],
  ['Universe', brand.universe, 'Words, and the dark theme.'],
] as const;

/** yuhshi.com/brand: the official logos, the colours from the tokens, and how to write and say the name (names register). */
export default async function Brand({ params }: Props) {
  const { lang } = await params;
  return (
    <PublicPage pageId="brand" className={PAGE} lang={lang} title="Brand kit">
      <div className={`${page.page} ${styles.page}`}>
        <p className="lead">Everything you need to show YuhShi as it is.</p>
        <h2>Logos</h2>
        <LogoFiles />
        <h2>The name</h2>
        <ul>
          <li>Write it <strong>YuhShi</strong>: one word, a capital Y and a capital S, also in the middle of a sentence.</li>
          <li>Say it “{names.platform.spoken.respelling}”.</li>
          <li>A cultural exchange between two people is called a YuhShi. Several are YuhShis.</li>
          <li>Don’t put it in the name of your own product, company, account or web address.</li>
        </ul>
        <h2>The line</h2>
        <p className={styles.big}>{TAGLINE}</p>
        <p>Use it as it is. Please don’t change or translate it yourself.</p>
        <h2>Colours</h2>
        <ul className={styles.swatches}>
          {COLOURS.map(([name, hex, what]) => (
            <li key={name}>
              <span className={styles.swatch} style={{ background: hex }} aria-hidden="true" />
              <div>
                <h3>{name}</h3>
                <p><code dir="ltr">{hex.toUpperCase()}</code></p>
                <p>{what}</p>
              </div>
            </li>
          ))}
        </ul>
        <h2>In a few words</h2>
        <blockquote>{company.summary} {company.productOf}</blockquote>
        <h2>For your app or site</h2>
        <p>The “Continue with YuhShi” button has a page of its own. Please use it as it comes.</p>
        <div className={styles.links}>
          <a href={href('developers-button', lang)}>The button</a>
          <a href={href('press', lang)}>Newsroom</a>
        </div>
      </div>
    </PublicPage>
  );
}
