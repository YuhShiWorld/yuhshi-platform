import { siteFolder } from '@yuhshi/registers';
import { API_ORIGIN } from '../../../../lib/addresses';

/**
 * Switches off one kind of email (registers/emails.v1.json). The mail app's own Unsubscribe button posts here with the
 * key in the address (RFC 8058); the page's button posts a form. Only a POST changes anything: mail scanners open links.
 */
export async function POST(req: Request) {
  const url = new URL(req.url);
  const form = await req.formData().catch(() => null);
  const text = (k: string) => String(form?.get(k) ?? '');
  const fromPage = text('page') === '1';
  const key = fromPage ? text('key') : (url.searchParams.get('key') ?? '');
  const choice = fromPage ? text('choice') : (url.searchParams.get('choice') ?? '');
  const lang = text('lang').replace(/[^a-z-]/g, '').slice(0, 8) || 'en';
  const r = API_ORIGIN ? await fetch(`${API_ORIGIN}/v1/public/emails/stop`, { method: 'POST', headers: { 'content-type': 'application/json', 'yuhshi-request': '1' }, body: JSON.stringify({ key, choice }) }).catch(() => null) : null;
  if (!fromPage) return new Response(null, { status: r?.ok ? 200 : 503 });
  const said: Record<string, string> = r?.ok ? { done: '1', choice } : { key, choice, problem: r ? 'link' : 'away' };
  return new Response(null, { status: 303, headers: { location: `${siteFolder(lang)}/emails/stop?${new URLSearchParams(said)}` } });
}
