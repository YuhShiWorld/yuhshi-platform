import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { company, ORIGIN, siteHome } from '@yuhshi/registers';
import { isCode } from '@yuhshi/registers/links';
import { ItemFrame } from '../../../../../../components/ItemFrame';
import { publicFetch, type PublicList } from '../../../../../../lib/addresses';
import { cardOf } from '../../../../../../lib/card-link';

export const dynamic = 'force-dynamic';

/**
 * yuhshi.com/@username/lists/{code} (owner, 2026-12-17): a list someone made public, with only the videos in it that
 * are posted to Everyone: titles, who made them and how long they are, each linking to its own page. Never indexed
 * by search engines; a private list or one made private again is Not found.
 */
async function load(username: string, code: string) {
  if (!/^[a-z0-9._]{2,30}$/.test(username) || !isCode(code)) return null;
  const r = await publicFetch<PublicList>(`/v1/public/people/${encodeURIComponent(username)}/lists/${code}`);
  return r && r.status === 200 && r.data?.list ? r.data : r && r.status === 404 ? null : undefined;
}

const titleOf = (d: PublicList) => d.list?.name ?? 'Favourites';

export async function generateMetadata({ params }: { params: Promise<{ lang: string; username: string; code: string }> }): Promise<Metadata> {
  const { lang, username, code } = await params;
  const d = await load(username, code);
  const owner = d?.list?.owner?.displayName ?? `@${username}`;
  const title = d ? `${titleOf(d)} · ${owner} · ${company.name}` : company.name;
  return {
    metadataBase: new URL(ORIGIN),
    title,
    alternates: { canonical: `${ORIGIN}/@${username}/lists/${code}` },
    robots: { index: false, follow: false },
    openGraph: { type: 'website', siteName: company.name, title, url: `${ORIGIN}/@${username}/lists/${code}`, locale: lang, images: cardOf(`/@${username}/lists/${code}`) },
  };
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

export default async function List({ params }: { params: Promise<{ lang: string; username: string; code: string }> }) {
  const { lang, username, code } = await params;
  const d = await load(username, code);
  if (d === null) notFound();
  const items = d?.items ?? [];
  return (
    <ItemFrame lang={lang} title={d ? titleOf(d) : 'A YuhShi list'}>
      <p>
        A list by <a href={`/@${username}`}>{d?.list?.owner?.displayName ?? `@${username}`}</a>
      </p>
      {items.length ? (
        <ol className="list-items">
          {items.map((v, k) => (
            <li key={k}>
              {v.link ? <a href={v.link.replace(ORIGIN, '').replace(/^https:\/\/yuhshi\.com/, '')}>{v.title ?? 'A video'}</a> : <span>{v.title ?? 'A video'}</span>}
              {v.creator ? ` · ${v.creator}` : ''} · {clock(v.seconds)}
            </li>
          ))}
        </ol>
      ) : d ? (
        <p>The videos in this list are only shown inside {company.name}.</p>
      ) : (
        <p className="notice" role="status">This list can’t be reached right now. Try again in a moment.</p>
      )}
      <p className="ways">
        <a className="button primary" href={`https://app.${new URL(ORIGIN).host}/@${username}/lists/${code}`}>
          Open in {company.name}
        </a>
        <a className="secondary" href={siteHome(lang)}>Get {company.name}</a>
      </p>
    </ItemFrame>
  );
}
