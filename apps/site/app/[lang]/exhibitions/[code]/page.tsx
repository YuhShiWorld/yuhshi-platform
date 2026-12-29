import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { company, ORIGIN } from '@yuhshi/registers';
import { About, PAGE } from '../../../../components/Learn';
import page from '../../../../components/learn.module.css';
import styles from '../../../../components/portfolio.module.css';
import { PublicPage } from '../../../../components/PublicPage';
import { away } from '../../../../lib/addresses';
import { dateOf } from '../../../../lib/blog';
import { idOf, pictureOf, showOne, showPathOf } from '../../../../lib/exhibitions';

export const dynamic = 'force-dynamic';
type Props = { params: Promise<{ lang: string; code: string }> };
const load = async (code: string) => (idOf(code) ? showOne(idOf(code)!) : { status: 404, data: null });

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const r = await load((await params).code);
  const x = r?.data?.exhibition;
  // While YuhShi's server is out of reach nothing is known, so search engines aren't told to forget the page.
  if (!x) return { metadataBase: new URL(ORIGIN), title: `Exhibitions · ${company.name}`, ...(away(r) ? {} : { robots: { index: false } }) };
  const title = `${x.title} · ${company.name}`;
  const description = [...x.about.replace(/\s+/g, ' ')].slice(0, 160).join('');
  const url = `${ORIGIN}${showPathOf(x.id, 'en')}`;
  const p = x.works[0]!.pictures[0]!;
  return { metadataBase: new URL(ORIGIN), title, description, alternates: { canonical: url }, openGraph: { type: 'website', siteName: company.name, title: x.title, description, url, images: [{ url: pictureOf(x.id, p.id, 1280), width: p.width, height: p.height }] } };
}

/** One exhibition: the curator's words, then each work large with its label. Usernames only; no counts, no price. */
export default async function ExhibitionPage({ params }: Props) {
  const { lang, code } = await params;
  const r = await load(code);
  if (r && r.status !== 200 && !away(r)) notFound();
  const x = r?.data?.exhibition;
  if (!x) return <PublicPage pageId="exhibitions" className={PAGE} lang={lang} title="Exhibitions"><p className="notice" role="status">This exhibition can’t be shown right now. Try again in a moment.</p></PublicPage>;
  return (
    <PublicPage pageId="exhibitions" className={PAGE} lang={lang} title={x.title} inside>
      <div className={`${page.page} ${styles.portfolio}`}>
        <p className="blog-meta">Put together by <a href={`/@${x.by.username}`}><bdi>@{x.by.username}</bdi></a>{x.closes ? ` · Open until ${dateOf(`${x.closes}T12:00:00.000Z`, lang)}` : ''}</p>
        <About text={x.about} />
        <ul className={styles.pieces}>
          {x.works.map((k, n) => (
            <li key={k.id}>
              <div className={styles.pictures}>{k.pictures.map((p, i) => <img key={p.id} src={pictureOf(x.id, p.id, 1280)} width={p.width} height={p.height} alt={k.pictures.length > 1 ? `${k.title}, picture ${i + 1} of ${k.pictures.length}` : k.title} loading={n ? 'lazy' : 'eager'} decoding="async" />)}</div>
              <div>
                <h2 dir="auto">{k.title}</h2>
                <p className="blog-meta"><a href={`/@${k.by.username}`}><bdi>@{k.by.username}</bdi></a>{k.year ? ` · ${k.year}` : ''}{k.part ? <> · <bdi>{k.part}</bdi></> : null}</p>
                {k.label ? <p dir="auto">{k.label}</p> : null}
                <About text={k.about || null} />
              </div>
            </li>
          ))}
        </ul>
        <div className={page.group}>
          <a className="button primary" href={`https://app.${new URL(ORIGIN).host}/world/explore/exhibitions/one?id=${x.id}`}>Open in {company.name}</a>
          <p className="blog-meta">See more exhibitions, or make your own.</p>
        </div>
      </div>
    </PublicPage>
  );
}
