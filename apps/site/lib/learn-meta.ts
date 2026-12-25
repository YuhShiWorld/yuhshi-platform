import type { Metadata } from 'next';
import { company, ORIGIN, siteLanguages, siteFolder } from '@yuhshi/registers';
import type { PublicItem } from './addresses';

/** Title, sharing card and whether search engines may keep it: only when its teacher turned that on. */
export function itemMetadata({ lang, what, item, about, by, picture }: { lang: string; what: string; item: PublicItem | null; about: string | null; by: string | null; picture: string | null }): Metadata {
  const known = item && !item.private;
  const title = known && item.title ? `${item.title} · ${what}` : `A ${what} · ${company.name}`;
  const description = about ? [...about.replace(/\s+/g, ' ')].slice(0, 155).join('') : by ? `By ${by} on ${company.name}.` : `Open it on ${company.name}.`;
  const path = item?.canonical;
  const url = path ? `${ORIGIN}${siteFolder(lang)}${path}` : undefined;
  return {
    metadataBase: new URL(ORIGIN),
    title,
    description,
    ...(path ? { alternates: { canonical: url, languages: Object.fromEntries(siteLanguages.map((l) => [l, `${ORIGIN}${siteFolder(l)}${path}`])) } } : {}),
    robots: known && item.index ? { index: true, follow: true } : { index: false, follow: false },
    openGraph: { type: 'website', siteName: company.name, title, description, url, locale: lang, images: [{ url: picture ? `/api/learn/pictures/${picture}` : '/brand/yuhshi-logo-light.svg', alt: picture ? '' : company.name }] },
  };
}
