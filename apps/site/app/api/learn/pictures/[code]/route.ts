import { isCode } from '@yuhshi/registers/links';
import { API_ORIGIN } from '../../../../../lib/addresses';

/** A YuhLesson's picture on yuhshi.com: passed through from the API only while anyone may see the lesson. */
export async function GET(_req: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const r = API_ORIGIN && isCode(code) ? await fetch(`${API_ORIGIN}/v1/public/learn/stills/${code}`, { headers: { 'yuhshi-request': '1' }, cache: 'no-store' }).catch(() => null) : null;
  if (!r?.ok) return new Response('Not found', { status: 404 });
  return new Response(r.body, { headers: { 'content-type': 'image/jpeg', 'x-content-type-options': 'nosniff', 'x-robots-tag': 'noimageindex', 'cache-control': 'public, max-age=60' } });
}
