import { isCode } from '@yuhshi/registers/links';
import { API_ORIGIN } from '../../../../../../lib/addresses';

/** A picture of an item, app or service on yuhshi.com: passed through from the API only while anyone may see what it belongs to. */
export async function GET(_req: Request, { params }: { params: Promise<{ kind: string; code: string; id: string }> }) {
  const { kind, code, id } = await params;
  const known = ['market', 'app', 'work'].includes(kind) && isCode(code) && /^[A-Za-z0-9_-]{1,64}$/.test(id);
  const r = API_ORIGIN && known ? await fetch(`${API_ORIGIN}/v1/public/shop/${kind}/${code}/pictures/${id}`, { headers: { 'yuhshi-request': '1' }, cache: 'no-store' }).catch(() => null) : null;
  if (!r?.ok) return new Response('Not found', { status: 404 });
  return new Response(r.body, { headers: { 'content-type': 'image/webp', 'x-content-type-options': 'nosniff', 'x-robots-tag': 'noimageindex', 'cache-control': 'public, max-age=60' } });
}
