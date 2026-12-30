import type { Metadata } from 'next';
import { LegalPage } from '../../../../components/LegalPage';
import { metadataFor } from '../../../../lib/seo';

// A new version starts by itself on its day.
export const dynamic = 'force-dynamic';
type Props = { params: Promise<{ lang: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return metadataFor('guidelines', (await params).lang);
}

export default async function Page({ params }: Props) {
  return <LegalPage id="guidelines" lang={(await params).lang} />;
}
