import { API_ORIGIN } from '../../../../../lib/addresses';

/** YuhBlog pictures on yuhshi.com: passed through from the API only when they are in a post readers can see (B25). */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const w = new URL(req.url).searchParams.get('w');
  if (!API_ORIGIN || !/^[a-z]{3}_[0-9A-HJKMNP-TV-Z]{26}$/.test(id)) return new Response('Not found', { status: 404 });
  const r = await fetch(`${API_ORIGIN}/v1/public/blog/pictures/${id}${w && /^\d{2,4}$/.test(w) ? `?w=${w}` : ''}`, { headers: { 'yuhshi-request': '1' }, cache: 'no-store' }).catch(() => null);
  if (!r || !r.ok) return new Response('Not found', { status: 404 });
  return new Response(r.body, { headers: { 'content-type': r.headers.get('content-type') ?? 'image/webp', 'cache-control': 'public, max-age=86400' } });
}
