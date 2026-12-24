import { preferredLanguage } from '../../../lib/addresses';

/** yuhshi.com/invite/{code} opens in the reader's language. */
export async function GET(req: Request, { params }: { params: Promise<{ code: string }> }) {
  return new Response(null, { status: 302, headers: { location: `/${preferredLanguage(req.headers.get('accept-language'))}/invite/${encodeURIComponent((await params).code)}` } });
}
