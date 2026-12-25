import type { Metadata } from 'next';
import { TAGLINE } from '@yuhshi/contracts';
import { company, href, names } from '@yuhshi/registers';
import { darkTheme, lightTheme } from '@yuhshi/tokens';
import styles from '../../../components/company.module.css';
import { PAGE } from '../../../components/Learn';
import page from '../../../components/learn.module.css';
import { Mail } from '../../../components/Mail';
import { PublicPage } from '../../../components/PublicPage';
import { dateOf } from '../../../lib/blog';
import { mailbox, storyList, storyPath } from '../../../lib/company';
import { metadataFor } from '../../../lib/seo';

export const dynamic = 'force-dynamic';
type Props = { params: Promise<{ lang: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return metadataFor('press', (await params).lang);
}

/** The official files (public/brand, from the masters), each on the background it is made for. */
const LOGOS = [
  { file: 'yuhshi-logo-light', name: 'Full logo, for light backgrounds', on: lightTheme, width: 260, ratio: 1222 / 315 },
  { file: 'yuhshi-logo-dark', name: 'Full logo, for dark backgrounds', on: darkTheme, width: 260, ratio: 1222 / 315 },
  { file: 'yuhshi-emblem-light', name: 'Emblem, for light backgrounds', on: lightTheme, width: 120, ratio: 362 / 267 },
  { file: 'yuhshi-emblem-dark', name: 'Emblem, for dark backgrounds', on: darkTheme, width: 120, ratio: 362 / 267 },
] as const;

/** yuhshi.com/newsroom: approved news only, facts from the registers, the official logos, and who answers journalists. */
export default async function Newsroom({ params }: Props) {
  const { lang } = await params;
  const r = await storyList();
  const stories = r?.data?.items ?? null;
  return (
    <PublicPage pageId="press" className={PAGE} lang={lang} title="Newsroom">
      <div className={`${page.page} ${styles.page}`}>
        <p className="lead">News from YuhShi, and what journalists need to write about it.</p>
        {mailbox('press') ? <p>Journalists can write to <Mail id="press" />. A person answers. Say when your deadline is.</p> : null}
        <h2>News</h2>
        {stories === null ? (
          <p className="notice" role="status">The news can’t be shown right now. Try again in a moment.</p>
        ) : stories.length ? (
          <ul className={styles.pair}>
            {stories.map((x) => (
              <li key={x.slug} className="blog-card" data-part="card">
                <h3><a href={storyPath(x.slug, lang)}>{x.title}</a></h3>
                <p>{x.summary}</p>
                <p className="blog-meta">{dateOf(x.shownAt, lang)}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="notice" role="status">No news yet. It shows here first.</p>
        )}
        <h2>In a few words</h2>
        <p>You can use this as it is:</p>
        <blockquote>{company.summary} {company.productOf}</blockquote>
        <dl className={styles.facts}>
          <dt>Written</dt><dd>YuhShi, with a capital Y and a capital S</dd>
          <dt>Said</dt><dd>“{names.platform.spoken.respelling}” ({names.platform.spoken.ipa})</dd>
          <dt>Tagline</dt><dd>{TAGLINE}</dd>
          <dt>Company</dt><dd>{company.parent}</dd>
          {company.status === 'prelaunch' ? <><dt>Open yet?</dt><dd>{company.statusWords}</dd></> : null}
        </dl>
        <p><a href={href('facts', lang)}>More facts about YuhShi</a></p>
        <h2>Logos</h2>
        <p>Use them to write about YuhShi. SVG stays sharp at every size; PNG works everywhere.</p>
        <ul className={styles.logos}>
          {LOGOS.map((l) => (
            <li key={l.file}>
              <div className={styles.stage} style={{ background: l.on.background.main }}>
                <img src={`/brand/${l.file}.svg`} alt={`YuhShi: ${l.name.toLowerCase()}`} width={l.width} height={Math.round(l.width / l.ratio)} loading="lazy" decoding="async" />
              </div>
              <h3>{l.name}</h3>
              <div className={styles.links}>
                <a href={`/brand/${l.file}.svg`} download aria-label={`${l.name}: SVG`}>SVG</a>
                <a href={`/brand/${l.file}.png`} download aria-label={`${l.name}: PNG`}>PNG</a>
              </div>
            </li>
          ))}
        </ul>
        <h3>Please</h3>
        <ul>
          <li>Keep the logo’s shape, colours and spacing. Don’t redraw, stretch, turn or mirror it.</li>
          <li>Use the full logo from 96 pixels wide. Smaller than that, use the emblem.</li>
          <li>Leave clear space around it, and choose the file made for your background.</li>
          <li>Don’t use it in a way that looks as if YuhShi made or approved your product.</li>
        </ul>
      </div>
    </PublicPage>
  );
}
