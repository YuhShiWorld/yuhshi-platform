import type { Metadata } from 'next';
import { ShopItem } from '../../../../../components/Shop';
import { shopMetadata } from '../../../../../lib/shop';

export const dynamic = 'force-dynamic';
type Props = { params: Promise<{ lang: string; code: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang, code } = await params;
  return shopMetadata('market', lang, code);
}
export default async function Page({ params }: Props) {
  const { lang, code } = await params;
  return <ShopItem kind="market" lang={lang} code={code} />;
}
