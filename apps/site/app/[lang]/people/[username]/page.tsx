import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { company, ORIGIN, siteHome } from '@yuhshi/registers';
import { ItemFrame } from '../../../../components/ItemFrame';
import { away, publicFetch, type PublicPerson } from '../../../../lib/addresses';
import { cardOf } from '../../../../lib/card-link';

export const dynamic = 'force-dynamic';

/**
 * yuhshi.com/@username (owner, 2026-12-09): the name people see and the username only, never the real name or
 * anything private; profiles stay out of search.
 */
export async function generateMetadata({ params }: { params: Promise<{ lang: string; username: string }> }): Promise<Metadata> {
  const { lang, username } = await params;
  const r = await publicFetch<PublicPerson>(`/v1/public/people/${encodeURIComponent(username)}`);
  const name = r?.data?.displayName ?? `@${username}`;
  return {
    metadataBase: new URL(ORIGIN),
    title: `${name} (@${username}) · ${company.name}`,
    alternates: { canonical: `${ORIGIN}/@${username}` },
    robots: { index: false, follow: false },
    openGraph: { type: 'profile', siteName: company.name, title: `${name} on ${company.name}`, url: `${ORIGIN}/@${username}`, locale: lang, images: cardOf(`/@${username}`) },
  };
}

export default async function Person({ params }: { params: Promise<{ lang: string; username: string }> }) {
  const { lang, username } = await params;
  if (!/^[a-z0-9._]{2,30}$/.test(username)) notFound();
  const r = await publicFetch<PublicPerson>(`/v1/public/people/${encodeURIComponent(username)}`);
  if (r && r.status === 404) notFound();
  const name = r?.data?.displayName ?? `@${username}`;
  return (
    <ItemFrame lang={lang} title={name}>
      <p>@{username}</p>
      {away(r) ? <p className="notice" role="status">This person’s page can’t be read right now. Try again in a moment.</p> : null}
      <p className="ways">
        <a className="button primary" href={`https://app.${new URL(ORIGIN).host}/@${username}`}>
          Open in {company.name}
        </a>
        <a className="secondary" href={siteHome(lang)}>Get {company.name}</a>
      </p>
    </ItemFrame>
  );
}
