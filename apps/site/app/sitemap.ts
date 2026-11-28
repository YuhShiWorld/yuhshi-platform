import type { MetadataRoute } from 'next';
import { sitemapEntries } from '@yuhshi/registers';

/** Generated from the address register: live, indexable pages in every site language. */
export default function sitemap(): MetadataRoute.Sitemap {
  return sitemapEntries().map((e) => ({ url: e.url, alternates: { languages: e.languages } }));
}
