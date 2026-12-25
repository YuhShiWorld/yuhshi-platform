import { siteFolder } from '@yuhshi/registers';
import { supportPost } from '../../../lib/support';

/** YuhSupport's forms for people who can't sign in: passed to the API, then back to a page; works without scripts. */
export async function POST(req: Request) {
  const form = await req.formData();
  const text = (k: string) => String(form.get(k) ?? '');
  const lang = text('lang').replace(/[^a-z-]/g, '').slice(0, 8) || 'en';
  const go = (path: string, q: Record<string, string>) => new Response(null, { status: 303, headers: { location: `${siteFolder(lang)}/support${path}?${new URLSearchParams(q)}`, 'referrer-policy': 'no-referrer' } });
  if (text('step') === 'more') {
    const key = text('key');
    const r = await supportPost('/messages', { key, words: text('words') });
    return go('/case', { key, ...(r.ok ? { sent: '1' } : { problem: r.message }) });
  }
  const r = await supportPost<{ key: string }>('', { service: text('service'), area: text('area'), words: text('words'), email: text('email'), lang });
  return r.ok ? go('/case', { key: r.data.key, sent: 'first' }) : go('', { service: text('service'), area: text('area'), problem: r.message });
}
