import { API_ORIGIN } from '../../../../../lib/addresses';
import { isUsername } from '../../../../../lib/portfolio';

/** A picture in a portfolio: passed through from the API only while its owner has the portfolio on yuhshi.com. */
export async function GET(req: Request, { params }: { params: Promise<{ username: string; id: string }> }) {
  const { username, id } = await params;
  const known = isUsername(username) && /^[A-Za-z0-9_-]{1,64}$/.test(id);
  const wide = new URL(req.url).searchParams.get('w') === '1280' ? 1280 : 640;
  const r = API_ORIGIN && known ? await fetch(`${API_ORIGIN}/v1/public/people/${username}/portfolio/pictures/${id}?w=${wide}`, { headers: { 'yuhshi-request': '1' }, cache: 'no-store' }).catch(() => null) : null;
  if (!r?.ok) return new Response('Not found', { status: 404 });
  return new Response(r.body, { headers: { 'content-type': 'image/webp', 'x-content-type-options': 'nosniff', 'x-robots-tag': 'noindex, noimageindex', 'cache-control': 'public, max-age=60' } });
}
