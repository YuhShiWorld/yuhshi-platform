import { preferredLanguage } from '../../../lib/addresses';

/** yuhshi.com/market/books without a language opens in the reader's (yuhshi.com/market itself is a page the proxy knows). */
export function GET(req: Request) {
  const url = new URL(req.url);
  return new Response(null, { status: 302, headers: { location: `/${preferredLanguage(req.headers.get('accept-language'))}${url.pathname}${url.search}` } });
}
