import { preferredLanguage } from '../../lib/addresses';

/** yuhshi.com/lessons without a language opens in the reader's. */
export function GET(req: Request) {
  const url = new URL(req.url);
  return new Response(null, { status: 302, headers: { location: `/${preferredLanguage(req.headers.get('accept-language'))}/lessons${url.search}` } });
}
