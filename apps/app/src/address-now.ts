/** The address the app stands at, for a link to one thing (/market?id=…): the browser's own; phones have theirs in address-now.native.ts. */
export function addressNow(): { pathname: string; search: string } | null {
  return typeof window === 'undefined' || !window.location ? null : { pathname: window.location.pathname, search: window.location.search };
}
