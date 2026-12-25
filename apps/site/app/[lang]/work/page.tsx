import type { Metadata } from 'next';
import { PAGE } from '../../../components/Learn';
import { PublicPage } from '../../../components/PublicPage';
import { ShopList } from '../../../components/Shop';
import { metadataFor } from '../../../lib/seo';
import { categoryLabel, shopList, tabsFor } from '../../../lib/shop';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  return metadataFor('yuhwork', (await params).lang);
}

/** yuhshi.com/work (registers/market.v1.json publicPages). */
export default async function WorkShelf({ params, searchParams }: { params: Promise<{ lang: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { lang } = await params;
  const asked = (await searchParams).category;
  const chosen = tabsFor('work', lang).find((t) => t.id === asked)?.id;
  const r = await shopList('work', undefined, chosen);
  const title = chosen ? categoryLabel('work', chosen) : undefined;
  return (
    <PublicPage pageId="yuhwork" className={PAGE} lang={lang} title={title ?? 'YuhWork'} inside={!!title}>
      <ShopList kind="work" lang={lang} list={r?.data?.items ?? null} title={title} chosen={chosen} />
    </PublicPage>
  );
}
