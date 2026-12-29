import { API_ORIGIN } from '../../../../../lib/addresses';
import { idOf } from '../../../../../lib/exhibitions';

/** A picture in an exhibition: passed through from the API only while the exhibition is on yuhshi.com. */
export async function GET(req: Request, { params }: { params: Promise<{ code: string; id: string }> }) {
  const { code, id } = await params;
  const show = idOf(code);
  const wide = new URL(req.url).searchParams.get('w') === '1280' ? 1280 : 640;
  const r = API_ORIGIN && show && /^[A-Za-z0-9_-]{1,64}$/.test(id) ? await fetch(`${API_ORIGIN}/v1/public/exhibitions/${show}/pictures/${id}?w=${wide}`, { headers: { 'yuhshi-request': '1' }, cache: 'no-store' }).catch(() => null) : null;
  if (!r?.ok) return new Response('Not found', { status: 404 });
  return new Response(r.body, { headers: { 'content-type': 'image/webp', 'x-content-type-options': 'nosniff', 'cache-control': 'public, max-age=60' } });
}
