import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { LegalPage } from '../../../../../components/LegalPage';
import { versionsOf, wordsOf } from '../../../../../lib/legal';
import { metadataFor } from '../../../../../lib/seo';

export const dynamic = 'force-dynamic';
type Props = { params: Promise<{ lang: string; from: string }> };
/** Today's version is the one in search. */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { ...metadataFor('guidelines', (await params).lang), robots: { index: false, follow: true } };
}

/** One version, at its own address for good. */
export default async function Page({ params }: Props) {
  const { lang, from } = await params;
  if (!versionsOf('guidelines').some((v) => v.from === from) || !wordsOf('guidelines', from)) notFound();
  return <LegalPage id="guidelines" lang={lang} from={from} />;
}
