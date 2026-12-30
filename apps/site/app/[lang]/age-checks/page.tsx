import type { Metadata } from 'next';
import { ServicePage } from '../../../components/ServicePage';
import { metadataFor } from '../../../lib/seo';

type Props = { params: Promise<{ lang: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return metadataFor('age-checks', (await params).lang);
}

/** What it says is in lib/services-people.ts. */
export default async function Page({ params }: Props) {
  return <ServicePage id="age-checks" lang={(await params).lang} />;
}
