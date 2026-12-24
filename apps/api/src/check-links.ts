/**
 * YuhCheck for links (registers/yuhcheck.v1.json links; Master Blueprint L38): what is known about an address before it
 * opens. YuhShi's own list first, then what the address itself gives away, then Google Web Risk once it is connected.
 * Nobody who asks is kept or passed on, and "checked" only ever means that nothing harmful was found.
 */
import { createHash } from 'node:crypto';
import { domainToUnicode } from 'node:url';
import { vaultName } from '@yuhshi/providers';
import { isOurs, looksLikeOurs, mixesLetters, nearlyOurs, siteOf, yuhcheck, type LinkBecause, type LinkCheck, type LinkNote } from '@yuhshi/registers/yuhcheck';
import { BLOCKED_LINK_HOSTS } from '@yuhshi/scan';
import type { AppContext } from './server';
import { partnersOn } from './switches';

const L = yuhcheck.links;
const HOUR = 3_600_000;
/** People meet, write and pay on YuhShi; the others only hide where a link goes. */
const MEET = /^(wa|t|m|ig|fb|line|kik|signal|viber|telegram|snapchat|discord|paypal|venmo|cash|onlyfans)\./;

export const fingerprint = (url: string): string => createHash('sha256').update(`check:${url.split('#')[0]}`).digest('hex').slice(0, 40);
const onList = (host: string, list: readonly string[]) => list.some((h) => host === h || host.endsWith(`.${h}`));
/** The site and everything above it: a.b.example.com is known when example.com is. */
const above = (host: string): string[] => host.split('.').map((_, i, all) => all.slice(i).join('.')).filter((h) => h.includes('.'));

async function known(ctx: AppContext, host: string): Promise<'blocked' | 'trusted' | null> {
  const rows = await ctx.db.query<{ host: string; verdict: 'blocked' | 'trusted' }>('SELECT host, verdict FROM check_sites WHERE host = ANY($1) AND verdict IS NOT NULL', [above(host)]);
  // The nearest name says it: one part of a big site can be blocked, or trusted, on its own.
  return rows.sort((a, b) => b.host.length - a.host.length)[0]?.verdict ?? null;
}

/** What the address gives away by itself, without asking anyone. */
function itself(u: URL): LinkBecause | null {
  if (u.username || u.password || (u.port && u.port !== '80' && u.port !== '443')) return 'hidden-parts';
  if (/^\[|^\d{1,3}(\.\d{1,3}){3}$/.test(u.hostname)) return 'number-address';
  const host = siteOf(u.href);
  if (onList(host, BLOCKED_LINK_HOSTS)) return MEET.test(host) ? 'people-meet' : 'hides-where';
  return looksLikeOurs(domainToUnicode(host)) && !isOurs(`https://${host}`) ? 'look-alike' : null;
}

/** Google Web Risk's key, once a person from YuhShi has connected it and it is switched on. */
export async function riskKey(ctx: AppContext): Promise<string | null> {
  const key = await ctx.vault.get(vaultName(L.partner, ctx.environment, 'apiKey')).catch(() => undefined);
  return key && (await partnersOn(ctx.db, [L.partner], null)).length ? key : null;
}
/** Null when it isn't connected or doesn't answer. It never hears who asked, or what stands after a ? in the address. */
async function askPartner(ctx: AppContext, url: string): Promise<'harmful' | 'nothing' | null> {
  const key = await riskKey(ctx);
  if (!key) return null;
  const q = new URLSearchParams([['threatTypes', 'MALWARE'], ['threatTypes', 'SOCIAL_ENGINEERING'], ['threatTypes', 'UNWANTED_SOFTWARE'], ['uri', url.split(/[?#]/)[0]!]]);
  try {
    const r = await (ctx.fetch as unknown as (u: string, i: object) => Promise<{ ok: boolean; json(): Promise<unknown> }>)(`https://webrisk.googleapis.com/v1/uris:search?${q}`, { headers: { 'x-goog-api-key': key }, signal: AbortSignal.timeout(L.hopTimeoutMs) });
    return r.ok ? (((await r.json()) as { threat?: unknown }).threat ? 'harmful' : 'nothing') : null;
  } catch {
    return null;
  }
}

/** Where an address goes on to, read by YuhShi's server so nobody's own address reaches the site. */
async function endOf(ctx: AppContext, url: string): Promise<string> {
  let at = url;
  for (let hop = 0; hop < L.maxHops; hop++) {
    const r = await ctx.pageFetch(at, { maxBytes: 1024, accept: 'text/html', timeoutMs: L.hopTimeoutMs, userAgent: 'YuhShiCheck/1.0 (+https://yuhshi.com/yuhcheck)' }).catch(() => null);
    if (!r || r.status < 300 || r.status >= 400 || !r.location) break;
    try {
      const next = new URL(r.location, at);
      if (!/^https?:$/.test(next.protocol)) break;
      at = next.href;
    } catch {
      break;
    }
  }
  return at;
}

const seen = (host: string) => domainToUnicode(host) || host;

export async function checkLink(ctx: AppContext, address: string): Promise<LinkCheck> {
  const u = new URL(address);
  const host = siteOf(u.href);
  const say = (result: LinkCheck['result'], because: LinkBecause | null, notes: LinkNote[] = [], to: string | null = null): LinkCheck => ({ result, host: seen(host), because, notes, to: to ? seen(to) : null });
  // YuhShi's own list is always asked fresh: a block counts from the moment it is made.
  const list = await known(ctx, host);
  if (list === 'blocked') return say('blocked', 'reported');
  if (list !== 'trusted') {
    const bad = itself(u);
    if (bad) return say('blocked', bad);
  }
  const now = ctx.now();
  const id = fingerprint(u.href);
  const kept = (await ctx.db.query<{ result: LinkCheck['result']; because: LinkBecause | null; notes: LinkNote[]; goes_to: string | null }>('SELECT result, because, notes, goes_to FROM check_links WHERE id = $1 AND at > $2', [id, new Date(now.getTime() - L.keptHours.checked * HOUR).toISOString()]))[0];
  if (kept && !(kept.goes_to && (await known(ctx, kept.goes_to)) === 'blocked')) return say(list === 'trusted' && !kept.because ? 'checked' : kept.result, kept.because, kept.notes, kept.goes_to);

  const notes: LinkNote[] = [];
  if (u.protocol === 'http:') notes.push('not-private');
  const name = domainToUnicode(host);
  if (mixesLetters(name)) notes.push('other-letters');
  else if (nearlyOurs(name) && list !== 'trusted') notes.push('nearly-ours');
  const end = await endOf(ctx, u.href);
  const to = siteOf(end) !== host ? siteOf(end) : null;
  if (to) notes.push('goes-on');
  const there = to ? await known(ctx, to) : null;
  let because: LinkBecause | null = there === 'blocked' ? 'reported' : to && there !== 'trusted' ? itself(new URL(end)) : null;
  let asked: 'harmful' | 'nothing' | null = null;
  if (!because) {
    const answers = await Promise.all([askPartner(ctx, u.href), ...(end.split(/[?#]/)[0] !== u.href.split(/[?#]/)[0] ? [askPartner(ctx, end)] : [])]);
    asked = answers.includes('harmful') ? 'harmful' : answers.includes(null) ? null : 'nothing';
    if (asked === 'harmful') because = 'known-harmful';
  }
  const trusted = (list === 'trusted' && (!to || there === 'trusted')) || (!!to && there === 'trusted');
  const result = because ? 'blocked' : trusted || (asked === 'nothing' && !notes.includes('other-letters') && !notes.includes('nearly-ours')) ? 'checked' : 'unknown';
  await ctx.db.query('INSERT INTO check_links (id, result, because, notes, goes_to, at) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (id) DO UPDATE SET result = $2, because = $3, notes = $4, goes_to = $5, at = $6', [id, result, because, notes, to, now.toISOString()]);
  return say(result, because, notes, to);
}

/** Whether YuhShi's own list blocks this site: no card is made for it, and it isn't opened. */
export const siteBlocked = async (ctx: AppContext, url: string): Promise<boolean> => (await known(ctx, siteOf(url))) === 'blocked';
