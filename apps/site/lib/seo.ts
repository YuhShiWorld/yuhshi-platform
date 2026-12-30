import type { Metadata } from 'next';
import { TAGLINE } from '@yuhshi/contracts';
import { company, ORIGIN, pageHead, trail } from '@yuhshi/registers';
import { cardOf } from './card-link';

/** Page metadata built from the search register (rule "seo"); never typed by hand. */
export function metadataFor(pageId: string, lang: string): Metadata {
  const head = pageHead(pageId, lang);
  return {
    metadataBase: new URL(ORIGIN),
    title: head.title,
    description: head.description,
    alternates: { canonical: head.canonical, languages: head.languages },
    robots: head.index ? { index: true, follow: true } : { index: false, follow: true },
    openGraph: { type: 'website', siteName: company.name, title: head.title, description: head.description, url: head.canonical, locale: lang, images: cardOf(head.canonical) },
  };
}

const organization = {
  '@type': 'Organization',
  '@id': `${ORIGIN}/#organization`,
  name: company.name,
  url: company.url,
  logo: `${ORIGIN}${company.logo}`,
  slogan: TAGLINE,
  parentOrganization: { '@type': 'Organization', name: company.parent },
};

/** Structured data for a page, from the types listed in its search entry. */
export function structuredData(pageId: string, lang: string): object {
  const head = pageHead(pageId, lang);
  const graph: object[] = [];
  for (const type of head.structuredData) {
    if (type === 'Organization') graph.push(organization);
    if (type === 'WebSite') graph.push({ '@type': 'WebSite', name: company.name, url: head.canonical, inLanguage: lang, publisher: { '@id': organization['@id'] } });
    if (type === 'BreadcrumbList') {
      graph.push({
        '@type': 'BreadcrumbList',
        itemListElement: trail(pageId, lang).map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.label, item: `${ORIGIN}${c.href}` })),
      });
    }
  }
  return { '@context': 'https://schema.org', '@graph': graph };
}
