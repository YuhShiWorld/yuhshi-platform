import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { company, ORIGIN, siteFolder, siteHome } from '@yuhshi/registers';
import { isCode } from '@yuhshi/registers/links';
import { ItemFrame } from '../../../../../components/ItemFrame';
import { away, publicFetch, type PublicItem } from '../../../../../lib/addresses';

export const dynamic = 'force-dynamic';
const KINDS = new Set(['glint', 'drop', 'yarn']);
const KIND_WORDS: Record<string, string> = { glint: 'A YuhGlint', drop: 'A YuhGlint', yarn: 'A YuhYarn' };

async function load(kind: string, code: string) {
  if (!KINDS.has(kind) || !isCode(code)) return null;
  return publicFetch<PublicItem>(`/v1/public/items/${kind}/${code}`);
}

/**
 * A shared YuhGlint or YuhYarn (owner, 2026-12-09): only public facts (the title and the creator's @username), the
 * link preview built from them with YuhShi's mark, never in search unless the creator turned search on, and the way
 * to open it in YuhShi or get the app. Private videos say only that they open in the app for people allowed to see them.
 */
export async function generateMetadata({ params }: { params: Promise<{ lang: string; kind: string; code: string }> }): Promise<Metadata> {
  const { lang, kind, code } = await params;
  const r = await load(kind, code);
  const item = r?.data && !r.data.private ? r.data : null;
  const title = item?.title ? `${item.title} · ${company.name}` : `${KIND_WORDS[kind] ?? company.name} on ${company.name}`;
  const description = item?.creator?.username ? `By @${item.creator.username} on ${company.name}.` : `Open it on ${company.name}.`;
  const canonical = `${ORIGIN}${siteFolder(lang)}${r?.data?.canonical ?? `/${kind}/${code}`}`;
  return {
    metadataBase: new URL(ORIGIN),
    title,
    description,
    alternates: { canonical },
    robots: item?.index ? { index: true, follow: true } : { index: false, follow: false },
    openGraph: { type: 'video.other', siteName: company.name, title, description, url: canonical, locale: lang, images: [{ url: '/brand/yuhshi-logo-light.svg', alt: company.name }] },
  };
}

export default async function ItemPage({ params }: { params: Promise<{ lang: string; kind: string; code: string }> }) {
  const { lang, kind, code } = await params;
  if (!KINDS.has(kind) || !isCode(code)) notFound();
  const r = await load(kind, code);
  if (r && r.status !== 200 && !away(r)) notFound();
  const item = r?.data && !r.data.private ? r.data : null;
  const open = `https://app.${new URL(ORIGIN).host}/${kind}/${code}`;
  return (
    <ItemFrame lang={lang} title={item?.title ?? KIND_WORDS[kind] ?? company.name}>
      {item?.creator?.username ? (
        <p>
          By <a href={`/@${item.creator.username}`}>{item.creator.displayName ?? `@${item.creator.username}`}</a>
        </p>
      ) : null}
      {item?.paidBy ? (
        <p>
          <strong>Paid partnership with <bdi>{item.paidBy}</bdi></strong>
        </p>
      ) : null}
      {away(r) ? <p className="notice" role="status">This can’t be read right now. Try again in a moment, or open it in {company.name}.</p> : <p>{item ? `Watch it on ${company.name}, where people from different countries share their everyday lives.` : `This opens in the ${company.name} app for the people allowed to see it.`}</p>}
      <p className="ways">
        <a className="button primary" href={open}>
          Open in {company.name}
        </a>
        <a className="secondary" href={siteHome(lang)}>Get {company.name}</a>
      </p>
    </ItemFrame>
  );
}
