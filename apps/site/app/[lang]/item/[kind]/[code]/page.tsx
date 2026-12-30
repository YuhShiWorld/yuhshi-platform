import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { company, ORIGIN, siteFolder, siteHome } from '@yuhshi/registers';
import { isCode } from '@yuhshi/registers/links';
import { ItemFrame } from '../../../../../components/ItemFrame';
import { away, publicFetch, type PublicItem } from '../../../../../lib/addresses';
import { cardOf } from '../../../../../lib/card-link';

export const dynamic = 'force-dynamic';
const KINDS = new Set(['glint', 'drop', 'set', 'yarn', 'live']);
const KIND_WORDS: Record<string, string> = { glint: 'A YuhGlint', drop: 'A YuhGlint', yarn: 'A YuhYarn', live: 'A YuhPub', set: 'A YuhSet' };
/** A whole call kept as a drop says which call: a YuhSet from a YuhGo, a G-YuhSet from a G-YuhGo. */
const FROM = { yuhhop: { name: 'A YuhDrop', line: 'A whole YuhHop, kept as a YuhDrop.' }, yuhpub: { name: 'A YuhDrop', line: 'A whole YuhPub, kept as a YuhDrop.' }, yuhgo: { name: 'A YuhSet', line: 'A whole YuhGo, kept as a YuhSet.' }, 'g-yuhgo': { name: 'A G-YuhSet', line: 'A whole G-YuhGo, kept as a G-YuhSet.' } } as const;
const nameOf = (kind: string, item: PublicItem | null) => (item?.from ? FROM[item.from].name : KIND_WORDS[kind]);

async function load(kind: string, code: string) {
  if (!KINDS.has(kind) || !isCode(code)) return null;
  return publicFetch<PublicItem>(`/v1/public/items/${kind}/${code}`);
}

/**
 * A shared YuhGlint, YuhYarn, YuhPub, YuhDrop or YuhSet (owner, 2026-12-09): only public facts (the title and the creator's @username), the
 * link preview built from them with YuhShi's mark, never in search unless the creator turned search on, and the way
 * to open it in YuhShi or get the app. Private videos say only that they open in the app for people allowed to see them.
 */
export async function generateMetadata({ params }: { params: Promise<{ lang: string; kind: string; code: string }> }): Promise<Metadata> {
  const { lang, kind, code } = await params;
  const r = await load(kind, code);
  const item = r?.data && !r.data.private ? r.data : null;
  // The card people see in a chat says it is on, or over, in words that stay true a little while.
  const title = kind === 'live' && item ? `${item.ended ? 'This YuhPub has ended' : `Live on ${company.name} now`}${item.title ? `: ${item.title}` : ''}` : item?.title ? `${item.title} · ${company.name}` : `${nameOf(kind, item) ?? company.name} on ${company.name}`;
  const description = item?.creator?.username ? `By @${item.creator.username} on ${company.name}.` : `Open it on ${company.name}.`;
  const canonical = `${ORIGIN}${siteFolder(lang)}${r?.data?.canonical ?? `/${kind}/${code}`}`;
  return {
    metadataBase: new URL(ORIGIN),
    title,
    description,
    alternates: { canonical },
    robots: item?.index ? { index: true, follow: true } : { index: false, follow: false },
    openGraph: { type: kind === 'live' ? 'website' : 'video.other', siteName: company.name, title, description, url: canonical, locale: lang, images: cardOf(canonical) },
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
    <ItemFrame lang={lang} title={item?.title ?? nameOf(kind, item) ?? company.name}>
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
      {away(r) ? <p className="notice" role="status">This can’t be read right now. Try again in a moment, or open it in {company.name}.</p> : kind === 'live' && item ? (
        <p role="status">{item.ended ? 'This YuhPub has ended. You can keep up with whoever was live, and YuhShi tells you next time.' : `Live now. Watch it in ${company.name}; you need to be 18 or over.`}</p>
      ) : item?.from ? (
        <p>{FROM[item.from].line} Watch it in {company.name}; you see and hear only the people who said yes to being in it.</p>
      ) : <p>{item ? `Watch it on ${company.name}, where people from different countries share their everyday lives.` : `This opens in the ${company.name} app for the people allowed to see it.`}</p>}
      <p className="ways">
        {kind === 'live' && item?.ended && item.creator?.username ? (
          <a className="button primary" href={`/@${item.creator.username}`}>See @{item.creator.username}</a>
        ) : (
          <a className="button primary" href={open}>
            Open in {company.name}
          </a>
        )}
        <a className="secondary" href={siteHome(lang)}>Get {company.name}</a>
      </p>
    </ItemFrame>
  );
}
