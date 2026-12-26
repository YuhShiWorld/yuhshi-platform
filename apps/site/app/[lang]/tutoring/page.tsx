import type { Metadata } from 'next';
import { ServicePage } from '../../../components/ServicePage';
import { metadataFor } from '../../../lib/seo';

type Props = { params: Promise<{ lang: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return metadataFor('tutoring', (await params).lang);
}

/** yuhshi.com/tutoring: what it says is in lib/services.ts. */
export default async function Page({ params }: Props) {
  return <ServicePage id="tutoring" lang={(await params).lang} />;
}
