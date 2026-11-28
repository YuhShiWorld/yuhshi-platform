import type { MetadataRoute } from 'next';
import { ORIGIN } from '@yuhshi/registers';

export default function robots(): MetadataRoute.Robots {
  return { rules: [{ userAgent: '*', allow: '/', disallow: ['/api/'] }], sitemap: `${ORIGIN}/sitemap.xml` };
}
