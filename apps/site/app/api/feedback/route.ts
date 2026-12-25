import { siteFolder } from '@yuhshi/registers';
import { API_ORIGIN } from '../../../lib/addresses';

/** The yuhshi.com/feedback form (B26): passed to the API, then back to the page; works without scripts. */
export async function POST(req: Request) {
  const form = await req.formData();
  const lang = String(form.get('lang') ?? 'en').replace(/[^a-z-]/g, '').slice(0, 8) || 'en';
  const back = (q: string) => new Response(null, { status: 303, headers: { location: `${siteFolder(lang)}/feedback?${q}` } });
  if (!API_ORIGIN) return back(`problem=${encodeURIComponent('YuhShi can’t be reached right now. Try again in a moment.')}`);
  const r = await fetch(`${API_ORIGIN}/v1/public/feedback`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'yuhshi-request': '1' },
    body: JSON.stringify({ kind: form.get('kind'), words: form.get('words'), lang, service: 'site' }),
  }).catch(() => null);
  if (!r) return back(`problem=${encodeURIComponent('YuhShi can’t be reached right now. Try again in a moment.')}`);
  if (!r.ok) {
    const j = (await r.json().catch(() => null)) as { message?: string } | null;
    return back(`problem=${encodeURIComponent(j?.message ?? 'Something went wrong on our side.')}`);
  }
  return back('sent=1');
}
