/**
 * YuhShi closed for maintenance (registers/maintenance.v1.json): whether it is, asked of the API every few seconds, and the
 * page people see meanwhile. The page loads nothing, so it stands even when everything behind it is off; then
 * YUHSHI_MAINTENANCE=1 closes this address without the API.
 */
import { logoAt } from '@yuhshi/brand';
import { svg as logoDark } from '@yuhshi/brand/svg/logo-dark';
import { svg as logoLight } from '@yuhshi/brand/svg/logo-light';
import { directionOf, pickLanguage, words, type WordKey } from '@yuhshi/i18n';
import { backState, maintenance as R, pageStaysOpen, type Maintenance } from '@yuhshi/registers/maintenance';
import { fusion, themes } from '@yuhshi/tokens';
import type { Req, Res } from './forward';

const COOKIE = '__Host-yuh_inside';
type Ask = (url: string) => Promise<{ maintenance: Maintenance | null; inside?: boolean } | null>;
const ask: Ask = async (url) => {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(2000) });
    return r.ok ? ((await r.json()) as Awaited<ReturnType<Ask>>) : null;
  } catch {
    return null;
  }
};

export function closedWatch(api: string, forced: boolean, get: Ask = ask, now: () => number = Date.now) {
  const url = `${api}/v1/public/maintenance`;
  const always: Maintenance = { on: true, scope: 'all', reason: 'move', words: null, startsAt: new Date(now()).toISOString(), backAt: null };
  let last: { at: number; m: Maintenance | null } | null = null;
  let asking: Promise<void> | null = null;
  const doors = new Map<string, number>();
  const look = () =>
    (asking ??= get(url)
      // The API silent: what was last known stays, so a restart behind the page never opens or closes anything.
      .then((r) => void (last = { at: now(), m: r ? r.maintenance : (last?.m ?? null) }))
      .finally(() => void (asking = null)));
  return {
    /** Whether YuhShi is closed now; the first asker waits, everyone after gets the last answer while a new one comes. */
    async state(): Promise<Maintenance | null> {
      if (forced) return always;
      if (!last) await look();
      else if (now() - last.at > R.asked.edgeSeconds * 1000) void look();
      const m = last?.m ?? null;
      // A planned one closes on the minute by this clock, not at the next question.
      return m && !m.on && Date.parse(m.startsAt) <= now() ? { ...m, on: true } : m;
    },
    /** The key staff look inside with. */
    async opens(key: string): Promise<boolean> {
      if (!/^[\w-]{20,40}$/.test(key)) return false;
      if ((doors.get(key) ?? 0) > now()) return true;
      if (!(await get(`${url}?door=${key}`))?.inside) return false;
      if (doors.size > 100) doors.clear();
      doors.set(key, now() + 60_000);
      return true;
    },
  };
}
export type Watch = ReturnType<typeof closedWatch>;

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** The page. Only official parts: the logo masters, YuhShi's bridge and spark, its colours and words. */
export function closedPage(m: Maintenance, accept: string, now = new Date()): string {
  const lang = pickLanguage(accept.split(',').map((l) => l.split(';')[0]!.trim().split('-')[0]!).filter(Boolean), false);
  const w = words(lang);
  const t = (k: string, v?: Record<string, string>) => esc(w.t(`maintenance.${k}` as WordKey, v));
  const [l, d] = [themes.light, themes.dark];
  const size = logoAt('app-header', 'light', 44);
  const back = backState(m, now);
  const vars = (c: typeof l | typeof d) => `--bg:${c.background.canvas};--card:${c.background.card};--ink:${c.text.primary};--soft:${c.text.secondary};--line:${c.border.subtle};--edge:${c.border.control};--fill:${c.brand.fill};--on:${c.brand.onFill};--word:${c.brand.text}`;
  const star = 'M0-11C1.6-3.4 3.4-1.6 11 0C3.4 1.6 1.6 3.4 0 11C-1.6 3.4-3.4 1.6-11 0C-3.4-1.6-1.6-3.4 0-11Z';
  const clock = m.backAt ? `<time datetime="${esc(m.backAt)}" data-t>${esc(new Intl.DateTimeFormat(lang, { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }).format(new Date(m.backAt)))} UTC</time>` : '';
  const host = 'https://yuhshi.com';
  return `<!doctype html><html lang="${lang}" dir="${directionOf(lang)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark"><title>${t('title')}</title><style>
:root{${vars(l)}}@media (prefers-color-scheme:dark){:root{${vars(d)}}.lt{display:none!important}}@media not (prefers-color-scheme:dark){.dk{display:none!important}}
*{box-sizing:border-box}html,body{height:100%}body{margin:0;background:var(--bg);color:var(--ink);font:1rem/1.5 Figtree,"Noto Sans","Noto Sans Arabic",system-ui,sans-serif;display:grid;place-items:center;padding:24px 16px}
main{width:100%;max-width:30rem;display:grid;gap:20px;justify-items:center;text-align:center}.logo svg{display:block;width:${size.width}px;height:${size.height}px;max-width:70vw}
.art{width:min(100%,20rem);height:auto;overflow:visible;direction:ltr}h1{margin:0;font-size:clamp(1.5rem,5.5vw,2rem);line-height:1.2;text-wrap:balance}p{margin:0;color:var(--soft);text-wrap:pretty}
.why{color:var(--ink);font-size:1.0625rem}.card{width:100%;background:var(--card);border:1px solid var(--line);border-radius:20px;padding:20px;display:grid;gap:12px}
.back{font-weight:700;font-size:1.125rem;color:var(--ink)}.way{height:4px;border-radius:4px;background:var(--line);position:relative;margin:6px 11px}.way i{position:absolute;inset-block:0;inset-inline-start:0;border-radius:4px;background:linear-gradient(90deg,${fusion.indigo},${fusion.violet},${fusion.teal})}.way svg{position:absolute;top:-9px;width:22px;height:22px;margin-inline-start:-11px;overflow:visible}
[dir=rtl] .way i{transform:scaleX(-1)}
nav{display:flex;flex-wrap:wrap;gap:4px 20px;justify-content:center}a{color:var(--word);font-weight:600;min-height:44px;display:inline-flex;align-items:center;text-underline-offset:3px}
#said:empty{display:none}button{font:inherit;font-weight:700;border:0;border-radius:999px;min-height:48px;padding:0 28px;background:var(--fill);color:var(--on);cursor:pointer;-webkit-tap-highlight-color:transparent;justify-self:center}:focus-visible{outline:3px solid var(--fill);outline-offset:2px;border-radius:999px}
.go{offset-path:path("M30 92C70 10 210 10 250 92");offset-rotate:0deg;animation:go 5s ease-in-out infinite alternate}.arc{stroke-dasharray:100;animation:arc 5s ease-in-out infinite alternate}
@keyframes go{from{offset-distance:0%}to{offset-distance:100%}}@keyframes arc{from{stroke-dashoffset:100}to{stroke-dashoffset:0}}
@media (prefers-reduced-motion:reduce){.go{animation:none;offset-distance:60%}.arc{animation:none;stroke-dashoffset:40}}</style></head>
<body><main>
<div class="logo" role="img" aria-label="YuhShi"><span class="lt">${logoLight}</span><span class="dk">${logoDark}</span></div>
<svg class="art" viewBox="0 0 280 120" fill="none" aria-hidden="true"><defs><linearGradient id="f" x1="30" x2="250" y1="0" y2="0" gradientUnits="userSpaceOnUse"><stop stop-color="${fusion.indigo}"/><stop offset=".5" stop-color="${fusion.violet}"/><stop offset="1" stop-color="${fusion.teal}"/></linearGradient></defs><path d="M30 92C70 10 210 10 250 92" stroke="var(--line)" stroke-width="5" stroke-linecap="round" stroke-dasharray="1 11"/><path class="arc" pathLength="100" d="M30 92C70 10 210 10 250 92" stroke="url(#f)" stroke-width="5" stroke-linecap="round"/><circle cx="30" cy="96" r="13" fill="${fusion.indigo}"/><circle cx="250" cy="96" r="13" fill="${fusion.teal}"/><path class="go" d="${star}" fill="${fusion.teal}" stroke="var(--bg)" stroke-width="2"/></svg>
<h1>${t('title')}</h1><p class="why">${t(`reason.${m.reason}`)}${m.words ? ` <span dir="auto">${esc(m.words)}</span>` : ''}</p>
<div class="card">${back === 'about' ? `<p class="back">${t('about', { time: '\u0001' }).replace('\u0001', clock)}</p><div class="way" aria-hidden="true" data-from="${esc(m.startsAt)}" data-to="${esc(m.backAt!)}"><i style="width:0"></i><svg viewBox="-11 -11 22 22" style="inset-inline-start:0"><path d="${star}" fill="${fusion.teal}"/></svg></div>` : back === 'longer' ? `<p class="back">${t('longer')}</p>` : ''}
<p>${t('safe')} ${t('itself')}</p><button type="button" id="again">${t('look')}</button><p id="said" role="status"></p></div>
<nav aria-label="YuhShi"><a href="${host}/safety">${t('help')}</a><a href="${host}/support">${t('support')}</a><a href="${host}/status">${t('status')}</a></nav>
</main><script>(()=>{const q=(s)=>document.querySelector(s),t=q('[data-t]'),y=q('.way');
if(t)try{t.textContent=new Intl.DateTimeFormat(document.documentElement.lang,{hour:'2-digit',minute:'2-digit',...(new Date(t.dateTime).toDateString()===new Date().toDateString()?{}:{day:'numeric',month:'short'})}).format(new Date(t.dateTime))}catch{}
const step=()=>{if(!y)return;const a=Date.parse(y.dataset.from),b=Date.parse(y.dataset.to),p=Math.max(2,Math.min(98,(Date.now()-a)/(b-a)*100))+'%';y.firstChild.style.width=p;y.lastChild.style.insetInlineStart=p};step();setInterval(step,5000);
const look=async(tap)=>{try{const r=await fetch('/maintenance.json',{cache:'no-store'});const j=await r.json();if(!j.closed){setTimeout(()=>location.reload(),tap?0:Math.random()*${R.asked.spreadSeconds * 1000});return}if(j.mark!==${JSON.stringify(markOf(m))})return location.reload()}catch{}if(tap)q('#said').textContent=${JSON.stringify(w.t('maintenance.looked' as WordKey)).replace(/</g, '\\u003c')}};
setInterval(look,${R.asked.clientSeconds * 1000});q('#again').onclick=()=>look(true)})()</script></body></html>`;
}
const markOf = (m: Maintenance) => `${m.reason}|${m.backAt ?? ''}|${m.words ?? ''}|${backState(m, new Date())}`;

/** True when yuhshi.com is open for this request; otherwise the page has answered it. */
export async function isOpen(req: Req, res: Res, watch: Watch, where: 'site' | 'app', forced: boolean): Promise<boolean> {
  const url = new URL(req.url ?? '/', 'http://x');
  const m = await watch.state();
  const shut = !!m?.on && R.scopes[m.scope][where];
  if (url.pathname === '/maintenance.json') {
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify({ closed: shut, ...(shut ? { mark: markOf(m) } : {}) }));
    return false;
  }
  if (!shut) return true;
  // The app shows the same page itself, so what is on the device and staff's way in stay; only when nothing behind it runs does it stop here.
  if (where === 'app' && (!forced || /^\/(v1|internal|staff)(\/|$)/.test(url.pathname) || /\.\w+$/.test(url.pathname))) return true;
  if (where === 'site' && pageStaysOpen(url.pathname)) return true;
  const key = url.searchParams.get('yuh-inside');
  if (key && (await watch.opens(key))) {
    url.searchParams.delete('yuh-inside');
    res.writeHead(303, { location: url.pathname + url.search, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'set-cookie': `${COOKIE}=${key}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=86400` });
    res.end();
    return false;
  }
  const cookie = new RegExp(`(?:^|;\\s*)${COOKIE}=([\\w-]+)`).exec(String(req.headers.cookie ?? ''))?.[1];
  if (cookie && (await watch.opens(cookie))) return true;
  const left = m.backAt ? Math.round((Date.parse(m.backAt) - Date.now()) / 1000) : 0;
  res.writeHead(503, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'retry-after': String(Math.min(3600, Math.max(R.asked.retryAfterSeconds, left))), vary: 'accept-language', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer' });
  res.end(req.method === 'HEAD' ? undefined : closedPage(m, String(req.headers['accept-language'] ?? '')));
  return false;
}
