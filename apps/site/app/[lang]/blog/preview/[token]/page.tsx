import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { blogPreview } from '../../../../../lib/blog';
import { PostBody } from '../../../../../components/BlogPost';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Preview', robots: { index: false, follow: false } };

/** A reviewer's preview link (B25): ends by itself, never in search. */
export default async function Preview({ params }: { params: Promise<{ lang: string; token: string }> }) {
  const { lang, token } = await params;
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) notFound();
  const r = await blogPreview(token);
  if (!r?.data) notFound();
  return <PostBody d={r.data} lang={lang} />;
}
