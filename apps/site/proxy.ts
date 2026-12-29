import { NextResponse, type NextRequest } from 'next/server';
import { siteFolder } from '@yuhshi/registers';
import { away, preferredLanguage, publicFetch, stepFor, type PublicItem, type PublicList, type PublicPerson } from './lib/addresses';
import { eventIdFrom } from './lib/events';
import type { PublicPortfolio } from './lib/portfolio';

/**
 * Addresses on yuhshi.com (owner, 2026-12-09): one tidy form (301), English at the root and
 * other languages in a folder, renamed items and old usernames sent on for good (301), removed items answer 410 Gone, and
 * yuhshi.com/@username shown by the people page.
 * A page about one thing that YuhShi's server can't answer for right now says 503: search engines come back later and
 * forget nothing. The person reads on the page that it can't be reached.
 */
export async function proxy(request: NextRequest) {
  const url = request.nextUrl;
  // pay.yuhshi.com holds receipts a buyer shows someone (Address Framework section 6); its front page is yuhshi.com/pay.
  const host = (request.headers.get('x-forwarded-host') ?? request.headers.get('host') ?? '').toLowerCase();
  if (host.startsWith('pay.')) return payHost(request, host);
  // The receipt page has no second address on yuhshi.com.
  if (/^\/(?:[a-z]{2,3}(?:-[a-z]{2,4})?\/)?receipt(\/|$)/i.test(url.pathname)) return NextResponse.rewrite(new URL('/en/item/none', url), { status: 404 });
  let later = false;
  // An unpublished YuhBlog post answers 410 Gone, so search engines drop it quickly (B25).
  const post = /^(?:\/[a-z]{2,3}(?:-[a-z]{2,4})?)?\/blog\/([a-z0-9]+(?:-[a-z0-9]+)*)$/.exec(url.pathname);
  if (post && !['corrections', 'feed', 'topics', 'preview'].includes(post[1]!)) {
    const r = await publicFetch(`/v1/public/blog/posts/${post[1]}`);
    if (r?.status === 410) return gone(url);
    later = away(r);
  }
  // So do an open role and a newsroom story that were taken down (registers/company-pages.v1.json).
  const page = /^(?:\/[a-z]{2,3}(?:-[a-z]{2,4})?)?\/(careers|newsroom)\/([a-z0-9]+(?:-[a-z0-9]+)*)$/.exec(url.pathname);
  if (page) {
    const r = await publicFetch(`/v1/public/${page[1]}/${page[2]}`);
    if (r?.status === 410) return gone(url);
    later = away(r);
  }
  const link = /^\/(invite|partner)\/([a-z0-9]{8,16})$/.exec(url.pathname);
  if (link) later = away(await publicFetch(`/v1/public/${link[1]}s/${link[2]}`));
  const event = /^(?:\/[a-z]{2,3}(?:-[a-z]{2,4})?)?\/events\/([^/]+)$/.exec(url.pathname);
  const eventId = event ? eventIdFrom(event[1]!) : null;
  if (eventId) later = away(await publicFetch(`/v1/public/events/${eventId}`));
  const step = stepFor(url.pathname, url.search, preferredLanguage(request.headers.get('accept-language')));
  if (!step) return NextResponse.next();
  if ('redirect' in step) return NextResponse.redirect(new URL(step.redirect, url), step.status);
  // The pages live in a folder for each language inside the site; English shows without it.
  if ('page' in step) return step.page.path === url.pathname ? NextResponse.next() : shown(new URL(`${step.page.path}${url.search}`, url), later);
  if ('person' in step) {
    const r = await publicFetch<PublicPerson>(`/v1/public/people/${encodeURIComponent(step.person.username)}`);
    if (r?.data?.moved) return NextResponse.redirect(new URL(`/@${r.data.moved}`, url), 301);
    return shown(new URL(`/${step.person.lang}/people/${step.person.username}`, url), away(r));
  }
  if ('portfolio' in step) {
    const r = await publicFetch<PublicPortfolio>(`/v1/public/people/${encodeURIComponent(step.portfolio.username)}/portfolio`);
    if (r?.data?.moved) return NextResponse.redirect(new URL(r.data.moved, url), 301);
    return shown(new URL(`/${step.portfolio.lang}/people/${step.portfolio.username}/portfolio`, url), away(r));
  }
  if ('list' in step) {
    // A public list: an old username goes on to the current one for good; a private or missing list is Not found.
    const r = await publicFetch<PublicList>(`/v1/public/people/${encodeURIComponent(step.list.username)}/lists/${step.list.code}`);
    if (r?.data?.moved) return NextResponse.redirect(new URL(new URL(r.data.moved).pathname, url), 301);
    return shown(new URL(`/${step.list.lang}/people/${step.list.username}/lists/${step.list.code}`, url), away(r));
  }
  const r = await publicFetch<PublicItem>(`/v1/public/items/${step.item.kind}/${step.item.code}`);
  if (r?.status === 410) return gone(url);
  // Rule 11: the code finds the item; an old or wrong name goes to the current address for good.
  const canonical = r?.data?.canonical ? `${/^\/(glint|drop|set|yarn|live)\//.test(r.data.canonical) ? '' : siteFolder(step.item.lang)}${r.data.canonical}` : null;
  if (canonical && canonical !== url.pathname) return NextResponse.redirect(new URL(canonical, url), 301);
  return shown(new URL(`/${step.item.lang}/item/${step.item.kind}/${step.item.code}`, url), away(r));
}

function payHost(request: NextRequest, host: string) {
  const url = request.nextUrl;
  const main = `https://${host.replace(/^pay\./, '').split(':')[0]}`;
  // The page's own fonts and pictures come from here too.
  if (/\.[a-z0-9]{2,12}$/i.test(url.pathname) && url.pathname !== '/robots.txt' && !/^\/(sitemap|llms)/.test(url.pathname)) return NextResponse.next();
  if (url.pathname === '/robots.txt') return new NextResponse('User-agent: *\nDisallow: /\n', { headers: { 'content-type': 'text/plain; charset=utf-8' } });
  const code = /^\/r\/([a-z0-9]{8,24})\/?$/i.exec(url.pathname)?.[1];
  if (!code) return NextResponse.redirect(url.pathname === '/' ? `${main}/pay` : `${main}${url.pathname}`, 308);
  // Read in any case; shown in small letters (QR codes are printed in capitals). Never in search, never kept, no referrer.
  return NextResponse.rewrite(new URL(`/${preferredLanguage(request.headers.get('accept-language'))}/receipt/${code.toLowerCase()}`, url), { headers: { 'x-robots-tag': 'noindex, nofollow', 'referrer-policy': 'no-referrer', 'cache-control': 'no-store' } });
}

/** The page itself, with 503 and when to come back while the server can't answer for it. */
const shown = (to: URL, later: boolean) => (later ? NextResponse.rewrite(to, { status: 503, headers: { 'retry-after': '120' } }) : NextResponse.rewrite(to));
/** What was removed says so on a page like every other, with 410 so search engines drop it quickly. */
const gone = (url: URL) => NextResponse.rewrite(new URL('/en/item/removed', url), { status: 410 });

export const config = { matcher: ['/((?!_next/|api/|favicon|apple-touch-icon|brand/).*)'] };
