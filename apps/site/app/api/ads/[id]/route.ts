import { API_ORIGIN } from '../../../../lib/addresses';
import { isAdId } from '../../../../lib/ads';

/** The picture of an ad in the Ads Library: passed through from the API only while the library shows the ad. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = API_ORIGIN && isAdId(id) ? await fetch(`${API_ORIGIN}/v1/public/ads/${id}/picture?w=720`, { headers: { 'yuhshi-request': '1' }, cache: 'no-store' }).catch(() => null) : null;
  if (!r?.ok) return new Response('Not found', { status: 404 });
  return new Response(r.body, { headers: { 'content-type': 'image/webp', 'x-content-type-options': 'nosniff', 'x-robots-tag': 'noimageindex', 'cache-control': 'public, max-age=300' } });
}
