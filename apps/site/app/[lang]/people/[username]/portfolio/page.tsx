import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { company, ORIGIN } from '@yuhshi/registers';
import { work } from '@yuhshi/registers/work';
import { About } from '../../../../../components/Learn';
import page from '../../../../../components/learn.module.css';
import styles from '../../../../../components/portfolio.module.css';
import { ItemFrame } from '../../../../../components/ItemFrame';
import { isUsername, ON, portfolioFor } from '../../../../../lib/portfolio';
import { cardOf } from '../../../../../lib/card-link';

export const dynamic = 'force-dynamic';
type Props = { params: Promise<{ lang: string; username: string }> };

/** yuhshi.com/@username/portfolio (registers/portfolios.v1.json): only while its owner has it here, never in search engines. */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang, username } = await params;
  const p = isUsername(username) ? (await portfolioFor(username))?.data?.portfolio : null;
  const title = `${p?.displayName ?? `@${username}`}, portfolio · ${company.name}`;
  return {
    metadataBase: new URL(ORIGIN), title, ...(p?.line ? { description: p.line } : {}), alternates: { canonical: `${ORIGIN}/@${username}/portfolio` }, robots: { index: false, follow: false },
    openGraph: { type: 'profile', siteName: company.name, title, url: `${ORIGIN}/@${username}/portfolio`, locale: lang, images: cardOf(`/@${username}/portfolio`) },
  };
}

export default async function PortfolioPage({ params }: Props) {
  const { lang, username } = await params;
  if (!isUsername(username)) notFound();
  const r = await portfolioFor(username);
  if (r && r.status !== 200 && r.status < 500) notFound();
  const p = r?.data?.portfolio;
  const name = p?.displayName ?? `@${username}`;
  const kinds = (p?.kinds ?? []).map((k) => work.categories.find((c) => c.id === k)?.label.en).filter(Boolean);
  return (
    <ItemFrame lang={lang} title={name}>
      <div className={`${page.page} ${styles.portfolio}`}>
        <p>Portfolio by <a href={`/@${username}`}><bdi>@{username}</bdi></a>{kinds.length ? ` · ${kinds.join(' · ')}` : ''}</p>
        {!p ? <p className="notice" role="status">This portfolio can’t be reached right now. Try again in a moment.</p> : null}
        {p?.line ? <p className="lead" dir="auto">{p.line}</p> : null}
        <About text={p?.about ?? null} />
        {p && !p.pieces.length ? <p className="notice">Nothing here right now.</p> : null}
        {p?.pieces.length ? (
          <ul className={styles.pieces}>
            {p.pieces.map((x, n) => (
              <li key={n} className="blog-card" data-part="card">
                <h2 dir="auto">{x.title}</h2>
                {x.part || x.year || x.on ? <p className="blog-meta"><bdi>{x.part}</bdi>{x.part && x.year ? ' · ' : ''}{x.year}{(x.part || x.year) && x.on ? ' · ' : ''}{x.on ? ON[x.on] : ''}</p> : null}
                {x.pictures.length ? <div className={styles.pictures}>{x.pictures.map((pic, i) => (
                  <img key={pic.id} src={`/api/portfolio/${username}/${pic.id}?w=1280`} width={pic.width} height={pic.height} alt={`${x.title}, picture ${i + 1} of ${x.pictures.length}`} loading={n ? 'lazy' : 'eager'} decoding="async" />
                ))}</div> : null}
                <About text={x.about || null} />
              </li>
            ))}
          </ul>
        ) : null}
        <div className={page.group}>
          <a className="button primary" href={`https://app.${new URL(ORIGIN).host}/@${username}`}>Open in {company.name}</a>
          <p className="blog-meta">Write to them, or ask for something of your own, in YuhShi.</p>
        </div>
      </div>
    </ItemFrame>
  );
}
