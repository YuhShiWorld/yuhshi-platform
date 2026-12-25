import { siteFolder } from '@yuhshi/registers';
import { API_ORIGIN } from '../../../lib/addresses';
import { NOT_NOW } from '../../../lib/letter';

/** YuhLetter's forms: passed to the API, then back to a page; works without scripts and keeps nothing. */
export async function POST(req: Request) {
  const form = await req.formData();
  const text = (k: string) => String(form.get(k) ?? '');
  const lang = text('lang').replace(/[^a-z-]/g, '').slice(0, 8) || 'en';
  const step = text('step');
  const go = (path: string, q: Record<string, string>) => new Response(null, { status: 303, headers: { location: `${siteFolder(lang)}/letter${path}?${new URLSearchParams(q)}` } });
  const send = async (path: string, body: unknown) => {
    if (!API_ORIGIN) return { ok: false as const, message: NOT_NOW };
    const r = await fetch(`${API_ORIGIN}/v1/public/letter${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'yuhshi-request': '1' }, body: JSON.stringify(body) }).catch(() => null);
    const j = r ? ((await r.json().catch(() => null)) as { message?: string; key?: string } | null) : null;
    return r?.ok ? { ok: true as const, key: j?.key ?? '' } : { ok: false as const, message: r ? (j?.message ?? 'Something went wrong on our side. Try again.') : NOT_NOW };
  };
  const choices = { topics: form.getAll('topics').map(String), day: text('day'), hour: Number(text('hour')), timeZone: text('timeZone'), lang };
  const key = text('key');
  if (step === 'confirm') {
    const r = await send('/confirm', { token: text('token') });
    return r.ok ? go('/settings', { key: r.key, done: 'confirmed' }) : go('/confirm', { problem: r.message });
  }
  if (step === 'stop') {
    const r = await send('/mine', { key, stop: true });
    return r.ok ? go('/settings', { done: 'stopped' }) : go('/settings', { key, stop: '1', problem: r.message });
  }
  if (step === 'change') {
    const r = await send('/mine', { key, ...choices });
    return go('/settings', { key, ...(r.ok ? { done: 'saved' } : { problem: r.message }) });
  }
  const r = await send('', { email: text('email'), ...choices });
  return go('', r.ok ? { sent: '1' } : { problem: r.message });
}
