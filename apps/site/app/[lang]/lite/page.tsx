import type { Metadata } from 'next';
import { ServicePage } from '../../../components/ServicePage';
import { metadataFor } from '../../../lib/seo';

type Props = { params: Promise<{ lang: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return metadataFor('yuhshi-lite', (await params).lang);
}

/** What it says is in lib/services-people.ts. */
export default async function Page({ params }: Props) {
  return <ServicePage id="yuhshi-lite" lang={(await params).lang} />;
}
