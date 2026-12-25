import type { Metadata } from 'next';
import { href, ORIGIN } from '@yuhshi/registers';
import { ItemFrame } from '../../../../components/ItemFrame';

export const metadata: Metadata = { metadataBase: new URL(ORIGIN), title: 'This was removed · YuhShi', robots: { index: false, follow: false } };

/** What the address of something that was taken down shows (proxy.ts sends it here with 410); a YuhYarn after its 24 hours too. */
export default async function Removed({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  return (
    <ItemFrame lang={lang} title="This isn’t here any more">
      <p>It was taken down, or its time is over. A YuhYarn stays for 24 hours.</p>
      <p><a className="primary" href={href('home', lang)}>Go to YuhShi</a></p>
    </ItemFrame>
  );
}
