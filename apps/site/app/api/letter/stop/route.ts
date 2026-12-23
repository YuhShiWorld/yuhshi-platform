import { API_ORIGIN } from '../../../../lib/addresses';

/**
 * One-click unsubscribe (RFC 8058): the mail app's own Unsubscribe button posts here with the letter's private key. Only a
 * POST stops anything, because mail scanners open links by themselves.
 */
export async function POST(req: Request) {
  const key = new URL(req.url).searchParams.get('key') ?? '';
  if (!API_ORIGIN) return new Response(null, { status: 503 });
  const r = await fetch(`${API_ORIGIN}/v1/public/letter/mine`, { method: 'POST', headers: { 'content-type': 'application/json', 'yuhshi-request': '1' }, body: JSON.stringify({ key, stop: true }) }).catch(() => null);
  return new Response(null, { status: r?.ok ? 200 : 503 });
}
