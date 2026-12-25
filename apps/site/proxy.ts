import { NextResponse, type NextRequest } from 'next/server';
import { siteFolder } from '@yuhshi/registers';
import { preferredLanguage, publicFetch, stepFor, type PublicItem, type PublicList, type PublicPerson } from './lib/addresses';

/**
 * Addresses on yuhshi.com (owner, 2026-12-09): one tidy form (301), English at the root and
 * other languages in a folder, renamed items and old usernames sent on for good (301), removed items answer 410 Gone, and
 * yuhshi.com/@username shown by the people page.
 */
export async function proxy(request: NextRequest) {
  const url = request.nextUrl;
  // An unpublished YuhBlog post answers 410 Gone, so search engines drop it quickly (B25).
  const post = /^(?:\/[a-z]{2,3}(?:-[a-z]{2,4})?)?\/blog\/([a-z0-9]+(?:-[a-z0-9]+)*)$/.exec(url.pathname);
  if (post && !['corrections', 'feed', 'topics', 'preview'].includes(post[1]!)) {
    const r = await publicFetch(`/v1/public/blog/posts/${post[1]}`);
    if (r?.status === 410) return gone();
  }
  // So do an open role and a newsroom story that were taken down (registers/company-pages.v1.json).
  const page = /^(?:\/[a-z]{2,3}(?:-[a-z]{2,4})?)?\/(careers|newsroom)\/([a-z0-9]+(?:-[a-z0-9]+)*)$/.exec(url.pathname);
  if (page && (await publicFetch(`/v1/public/${page[1]}/${page[2]}`))?.status === 410) return gone();
  const step = stepFor(url.pathname, url.search, preferredLanguage(request.headers.get('accept-language')));
  if (!step) return NextResponse.next();
  if ('redirect' in step) return NextResponse.redirect(new URL(step.redirect, url), step.status);
  // The pages live in a folder for each language inside the site; English shows without it.
  if ('page' in step) return step.page.path === url.pathname ? NextResponse.next() : NextResponse.rewrite(new URL(`${step.page.path}${url.search}`, url));
  if ('person' in step) {
    const r = await publicFetch<PublicPerson>(`/v1/public/people/${encodeURIComponent(step.person.username)}`);
    if (r?.data?.moved) return NextResponse.redirect(new URL(`/@${r.data.moved}`, url), 301);
    return NextResponse.rewrite(new URL(`/${step.person.lang}/people/${step.person.username}`, url));
  }
  if ('list' in step) {
    // A public list: an old username goes on to the current one for good; a private or missing list is Not found.
    const r = await publicFetch<PublicList>(`/v1/public/people/${encodeURIComponent(step.list.username)}/lists/${step.list.code}`);
    if (r?.data?.moved) return NextResponse.redirect(new URL(new URL(r.data.moved).pathname, url), 301);
    return NextResponse.rewrite(new URL(`/${step.list.lang}/people/${step.list.username}/lists/${step.list.code}`, url));
  }
  const r = await publicFetch<PublicItem>(`/v1/public/items/${step.item.kind}/${step.item.code}`);
  if (r?.status === 410) return gone();
  // Rule 11: the code finds the item; an old or wrong name goes to the current address for good.
  const canonical = r?.data?.canonical ? `${/^\/(glint|drop|set|yarn|live)\//.test(r.data.canonical) ? '' : siteFolder(step.item.lang)}${r.data.canonical}` : null;
  if (canonical && canonical !== url.pathname) return NextResponse.redirect(new URL(canonical, url), 301);
  return NextResponse.rewrite(new URL(`/${step.item.lang}/item/${step.item.kind}/${step.item.code}`, url));
}

function gone() {
  return new NextResponse('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="robots" content="noindex"><title>Removed · YuhShi</title><body><main><h1>This was removed</h1><p><a href="/">YuhShi home</a></p></main></body></html>', {
    status: 410,
    headers: { 'content-type': 'text/html; charset=utf-8' },
  });
}

export const config = { matcher: ['/((?!_next/|api/|favicon|apple-touch-icon|brand/).*)'] };
