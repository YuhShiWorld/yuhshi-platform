/**
 * The one email template (Master Blueprint L39, the approved boards): the logo and the person's safety word, one
 * message, its facts, one button, why it came, and a plain copy that carries everything. No open pixels and no tracked
 * links: the only picture is the logo, the same address for everyone.
 */
import { siteFolder } from '@yuhshi/registers';
import { copyrightLine } from '@yuhshi/contracts';
import { languageInfo, words } from '@yuhshi/i18n';
import { darkTheme, lightTheme } from '@yuhshi/tokens';

export interface PostContent {
  subject: string;
  body: string[];
  facts?: Array<[string, string]>;
  button?: { label: string; url: string };
}
export interface PostFrame {
  lang: string;
  siteOrigin: string;
  appOrigin: string;
  from: string;
  why: string;
  word: string | null;
  now: Date;
  /** "You choose" emails: a page with one button that switches them off. */
  stop?: string;
  /** Kept emails can be read again, in another language, in YuhShi. */
  again?: string;
}
const safe = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const OURS = /^https:\/\/([a-z0-9-]+\.)*yuhshi\.com(\/|$)/;

/** Links go only to YuhShi itself; on a developer's machine, to the origins it runs on. */
function ours(url: string, f: PostFrame): string {
  if (!OURS.test(url) && ![f.siteOrigin, f.appOrigin].some((o) => url === o || url.startsWith(`${o}/`))) throw new Error('An email links only to YuhShi');
  return url;
}

export function layOut(c: PostContent, f: PostFrame): { subject: string; text: string; html: string } {
  const w = words(f.lang);
  const l = lightTheme;
  const d = darkTheme;
  const never = `${c.button ? `${w.t('post.opens', { place: new URL(c.button.url).host })} ` : ''}${w.t('post.never')} ${w.t(f.word ? 'post.checkWord' : 'post.check')}`;
  const links = [[w.t('post.settings'), `${f.appOrigin}/settings/emails`], [w.t('post.help'), `${f.siteOrigin}${siteFolder(f.lang)}/help`], ...(f.stop ? [[w.t('post.stop'), f.stop]] : []), ...(f.again ? [[w.t('post.again'), f.again]] : [])] as Array<[string, string]>;
  if (c.button) ours(c.button.url, f);
  for (const [, url] of links) ours(url, f);
  const year = copyrightLine(f.now.getUTCFullYear());
  const from = `${w.t('post.from', { address: f.from })} · ${w.t('post.lang', { language: languageInfo(f.lang).autonym })}`;
  const text = [
    ...(f.word ? [`${w.t('post.word')} ${f.word}`] : []),
    ...c.body,
    ...(c.facts?.length ? [c.facts.map(([k, v]) => `${k}: ${v}`).join('\n')] : []),
    ...(c.button ? [`${c.button.label}: ${c.button.url}`] : []),
    never,
    '--',
    `${w.t('post.why')} ${f.why}`,
    links.map(([k, v]) => `${k}: ${v}`).join('\n'),
    year,
    from,
  ].join('\n\n');
  const p = (words_: string, more = '') => `<p dir="auto" class="s" style="margin:0 0 14px;font-size:16px;line-height:1.5;color:${l.text.secondary}${more}">${safe(words_).replace(/\n/g, '<br>')}</p>`;
  const small = (html: string) => `<p class="s" style="margin:0 0 10px;font-size:14px;line-height:1.5;color:${l.text.secondary}">${html}</p>`;
  const link = ([label, url]: [string, string]) => `<a class="a" href="${safe(url)}" style="color:${l.brand.text}">${safe(label)}</a>`;
  const logo = (theme: 'light' | 'dark') => `<img class="${theme}" src="${safe(`${f.siteOrigin}/mail/yuhshi-${theme}.png`)}" width="124" height="32" alt="${theme === 'light' ? 'YuhShi' : ''}" style="${theme === 'light' ? 'display:inline-block' : 'display:none'};border:0;font-size:20px;font-weight:700;color:${l.text.primary}">`;
  const html = `<!doctype html><html lang="${safe(f.lang)}" dir="${w.dir}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><title>${safe(c.subject)}</title><style>.b{display:inline-block}@media (max-width:480px){.b{display:block!important;text-align:center}.card{border-radius:0!important}.page{background:${l.background.card}!important}.out{padding:0!important}}@media (prefers-color-scheme:dark){.page{background:${d.background.canvas}!important}.card{background:${d.background.card}!important}.t{color:${d.text.primary}!important}.s{color:${d.text.secondary}!important}.a{color:${d.brand.text}!important}.f{border-color:${d.border.subtle}!important}.btn{background:${d.brand.fill}!important}img.light{display:none!important}img.dark{display:inline-block!important}}</style></head><body class="page" style="margin:0;background:${l.background.canvas};font-family:Figtree,system-ui,-apple-system,'Segoe UI',sans-serif"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="page" style="background:${l.background.canvas}"><tr><td align="center" class="out" style="padding:28px 12px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="card" style="max-width:576px;table-layout:fixed;overflow-wrap:anywhere;background:${l.background.card};border-radius:20px"><tr><td style="padding:28px 28px 20px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="padding:0 0 24px">${logo('light')}${logo('dark')}</td>${f.word ? `<td align="${w.dir === 'rtl' ? 'left' : 'right'}" class="s" style="padding:0 0 24px;font-size:14px;line-height:1.4;color:${l.text.secondary}">${safe(w.t('post.word'))} <strong class="t" dir="auto" style="color:${l.text.primary}">${safe(f.word)}</strong></td>` : ''}</tr></table><h1 dir="auto" class="t" style="margin:0 0 14px;font-size:24px;line-height:1.3;color:${l.text.primary}">${safe(c.subject)}</h1>${c.body.map((x) => p(x)).join('')}${c.facts?.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="f" style="border:1px solid ${l.border.subtle};border-radius:14px;margin:0 0 16px;border-collapse:separate;table-layout:fixed"><tr><td style="padding:10px 14px"><table role="presentation" cellpadding="0" cellspacing="0">${c.facts.map(([k, v]) => `<tr><td class="s" valign="top" style="padding:4px 0;padding-inline-end:14px;font-size:15px;line-height:1.4;overflow-wrap:break-word;color:${l.text.secondary}">${safe(k)}</td><td class="t" valign="top" dir="auto" style="padding:4px 0;font-size:15px;line-height:1.4;font-weight:600;color:${l.text.primary};overflow-wrap:anywhere">${safe(v)}</td></tr>`).join('')}</table></td></tr></table>` : ''}${c.button ? `<p style="margin:0 0 18px"><a class="b btn" href="${safe(c.button.url)}" style="background:${l.brand.fill};color:${l.brand.onFill};border-radius:999px;padding:12px 18px;font-size:16px;line-height:1.3;font-weight:700;text-decoration:none">${safe(c.button.label)}</a></p>` : ''}${small(safe(never))}</td></tr><tr><td class="f" style="border-top:1px solid ${l.border.subtle};padding:22px 28px">${small(`<strong class="t" style="color:${l.text.primary}">${safe(w.t('post.why'))}</strong> ${safe(f.why)}`)}${small(links.map(link).join(' · '))}${small(`<span dir="ltr">${safe(year)}</span>`)}${small(safe(from))}</td></tr></table></td></tr></table></body></html>`;
  return { subject: c.subject, text, html };
}
