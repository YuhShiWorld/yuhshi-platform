import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ORIGIN, siteLanguages, siteFolder } from '@yuhshi/registers';
import { PAGE } from '../../../../components/Learn';
import { PublicPage } from '../../../../components/PublicPage';
import { ShopList } from '../../../../components/Shop';
import { categoryLabel, readShelf, shopList } from '../../../../lib/shop';
import { metadataFor } from '../../../../lib/seo';
import { cardOf } from '../../../../lib/card-link';

export const dynamic = 'force-dynamic';
type Props = { params: Promise<{ lang: string; shelf?: string[] }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang, shelf } = await params;
  const at = readShelf(shelf);
  const m = metadataFor('yuhmarket', lang);
  if (!at?.group) return m;
  const name = at.category ? categoryLabel('market', at.category) : at.group.label.en;
  const path = `/market/${shelf!.join('/')}`;
  const url = `${ORIGIN}${siteFolder(lang)}${path}`;
  const title = `${name} on YuhMarket, made by people around the world`;
  return { ...m, title, alternates: { canonical: url, languages: Object.fromEntries(siteLanguages.map((l) => [l, `${ORIGIN}${siteFolder(l)}${path}`])) }, openGraph: { ...m.openGraph, title, url, images: cardOf(url) } };
}

/** yuhshi.com/market, /market/{group} and /market/{group}/{category} (registers/market.v1.json publicPages). */
export default async function MarketShelf({ params }: Props) {
  const { lang, shelf } = await params;
  const at = readShelf(shelf);
  if (!at) notFound();
  const { group, category } = at;
  const r = await shopList('market', group?.id, category);
  const base = `${siteFolder(lang)}/market/${group?.id}`;
  const title = group ? (category ? categoryLabel('market', category) : group.label.en) : undefined;
  return (
    <PublicPage pageId="yuhmarket" className={PAGE} lang={lang} title={title ?? 'YuhMarket'} inside={!!title}>
      <ShopList
        kind="market"
        lang={lang}
        list={r?.data?.items ?? null}
        title={title}
        chosen={group?.id}
        shelf={group ? { all: base, tabs: group.categories.map((c) => ({ id: c.id, label: c.label.en, href: `${base}/${c.id}` })).sort((a, b) => a.label.localeCompare(b.label, lang)), chosen: category } : undefined}
      />
    </PublicPage>
  );
}
