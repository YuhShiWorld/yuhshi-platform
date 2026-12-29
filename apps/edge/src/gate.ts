/**
 * The private door of the test address (staging): one password, asked once for each browser and kept for 30 days. Only
 * there while YUHSHI_PRIVATE_PASSWORD is set, which live never is.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { themes } from '@yuhshi/tokens';
import type { Req, Res } from './forward';

const COOKIE = '__Host-yuh_private';
const DAYS = 30;
/** What phones and browsers fetch without the person's cookies. */
const OPEN = /^\/((app|plain)\.webmanifest|alerts\/[\w.-]+\.png|favicon\.ico|\.well-known\/[\w.-]+)$/;
const TRIES = 10;
let tries: number[] = [];

const same = (a: string, b: string) => {
  const [x, y] = [a, b].map((s) => createHmac('sha256', 'yuhshi').update(s).digest());
  return timingSafeEqual(x!, y!);
};
const mark = (password: string, until: number) => `${until}.${createHmac('sha256', password).update(`private:${until}`).digest('base64url')}`;
export function hasMark(req: Req, password: string, now = Date.now()): boolean {
  const c = new RegExp(`(?:^|;\\s*)${COOKIE}=([\\w.-]+)`).exec(String(req.headers.cookie ?? ''))?.[1];
  const until = Number(c?.split('.')[0]);
  return !!c && until > now && same(c, mark(password, until));
}

/** YuhShi's own Show and Hide icons (rule "show-hide"), drawn here because this page loads nothing. */
const EYE = '<svg class="show" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 12.4C5.7 8.2 8.8 6.3 12 6.3S18.3 8.2 21.5 12.4C18.3 16.6 15.2 18.5 12 18.5S5.7 16.6 2.5 12.4Z"/><path d="M12.7 6.35C12.5 4.6 13.4 2.9 15.1 2.75C16.5 2.6 17.4 3.85 16.9 4.85C16.4 5.7 15.2 5.55 15.2 4.7"/><circle cx="10.3" cy="11.6" r="1.95" fill="currentColor" stroke="none"/><path d="M12 12.7C14 12.4 15.7 13.5 15.5 15C15.3 16.3 13.6 16.5 13.1 15.5C12.8 14.9 13.2 14.3 13.8 14.4"/></svg><svg class="off" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8.2 7.3C9.5 6.6 10.7 6.3 12 6.3C15.2 6.3 18.3 8.2 21.5 12.4C20.4 13.85 19.3 15 18.2 15.95M15.2 17.8C14.2 18.25 13.1 18.5 12 18.5C8.8 18.5 5.7 16.6 2.5 12.4C3.5 11.1 4.5 10 5.5 9.1"/><path d="M12.7 6.35C12.5 4.6 13.4 2.9 15.1 2.75C16.5 2.6 17.4 3.85 16.9 4.85C16.4 5.7 15.2 5.55 15.2 4.7"/><circle cx="12" cy="12.4" r="1.95" fill="currentColor" stroke="none"/><path d="M4.2 4.4L19.8 20.4"/></svg>';

const page = (wrong: string) => {
  const [l, d] = [themes.light, themes.dark];
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow"><meta name="color-scheme" content="light dark"><title>YuhShi, private</title><style>
:root{--bg:${l.background.canvas};--card:${l.background.card};--ink:${l.text.primary};--soft:${l.text.secondary};--line:${l.border.control};--fill:${l.brand.fill};--on:${l.brand.onFill};--bad:${l.state.error.text}}
@media (prefers-color-scheme:dark){:root{--bg:${d.background.canvas};--card:${d.background.card};--ink:${d.text.primary};--soft:${d.text.secondary};--line:${d.border.control};--fill:${d.brand.fill};--on:${d.brand.onFill};--bad:${d.state.error.text}}}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:16px;background:var(--bg);color:var(--ink);font:1rem/1.5 Figtree,system-ui,sans-serif}
form{width:100%;max-width:24rem;background:var(--card);border-radius:20px;padding:24px;display:grid;gap:16px}h1{margin:0;font-size:1.375rem;line-height:1.3}p{margin:0;color:var(--soft)}.bad{color:var(--bad)}
label{display:grid;gap:6px;font-size:.875rem}input{font:inherit;color:inherit;background:transparent;border:1px solid var(--line);border-radius:999px;min-height:48px;padding:0 16px;width:100%}
button{font:inherit;font-weight:700;border:0;border-radius:999px;min-height:48px;background:var(--fill);color:var(--on);cursor:pointer;-webkit-tap-highlight-color:transparent}.box{position:relative;margin-top:-10px}.box input{padding-inline-end:52px}input::-ms-reveal{display:none}#eye{position:absolute;inset-block-start:0;inset-inline-end:0;width:48px;padding:0;background:none;color:var(--soft);display:grid;place-items:center}#eye.on{color:var(--fill)}#eye:not(.on) .off,#eye.on .show{display:none}:focus-visible{outline:3px solid var(--fill);outline-offset:2px}</style></head>
<body><form method="post" action="/private-door"><h1>YuhShi, private</h1><p>This is YuhShi’s test address, for the people who build it.</p>${wrong ? `<p class="bad" role="alert">${wrong}</p>` : ''}<label for="p">Password</label><div class="box"><input id="p" name="password" type="password" autocomplete="current-password" required autofocus><button type="button" id="eye" aria-label="Show: Password">${EYE}</button></div><button type="submit">Open YuhShi</button></form><script>(()=>{const i=document.getElementById('p'),b=document.getElementById('eye');const set=(on)=>{i.type=on?'text':'password';b.classList.toggle('on',on);b.setAttribute('aria-label',(on?'Hide':'Show')+': Password')};b.onmousedown=(e)=>e.preventDefault();b.onclick=()=>set(i.type==='password');i.form.onsubmit=()=>set(false);document.addEventListener('visibilitychange',()=>document.hidden&&set(false))})()</script></body></html>`;
};

/** True when the request may go on; otherwise the door has answered it. */
export async function passes(req: Req, res: Res, password: string | null, now = Date.now()): Promise<boolean> {
  if (!password) return true;
  const path = (req.url ?? '/').split('?')[0]!;
  if (OPEN.test(path) || hasMark(req, password, now)) return true;
  const say = (status: number, wrong: string) => {
    res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow', 'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY', 'x-content-type-options': 'nosniff' });
    res.end(page(wrong));
    return false;
  };
  if (path !== '/private-door' || req.method !== 'POST') return say(401, '');
  let body = '';
  for await (const part of req) {
    body += String(part);
    if (body.length > 2000) return say(413, 'That’s too long.');
  }
  tries = tries.filter((t) => t > now - 60_000);
  if (tries.length >= TRIES) return say(429, 'Too many tries. Wait a minute.');
  if (!same(new URLSearchParams(body).get('password') ?? '', password)) {
    tries.push(now);
    return say(403, 'That isn’t the password.');
  }
  res.writeHead(303, { location: '/', 'cache-control': 'no-store', 'set-cookie': `${COOKIE}=${mark(password, now + DAYS * 86_400_000)}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${DAYS * 86_400}` });
  res.end();
  return false;
}
/** For the tests. */
export const forgetTries = () => void (tries = []);
