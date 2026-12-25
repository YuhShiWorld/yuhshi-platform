/**
 * The address the phone apps stand at, so a link that opened YuhShi leads to its screen and its key is read once, as in a
 * browser. Links come from app.yuhshi.com (plugins/app-links.js) and from YuhShi's own scheme (yuhshi://settings/emails).
 */
export interface PhoneAddress {
  path: () => string;
  search: () => string;
  push: (path: string) => void;
  replace: (path: string) => void;
  onPop: (cb: () => void) => () => void;
  takeHash: () => Record<string, string>;
  takeQuery: (name: string) => string | null;
}

/** A link's path, search words and key; null when it isn't one of the app's own. */
export function readLink(link: string | null | undefined, hosts: readonly string[] = ['app.yuhshi.com', 'app.staging.yuhshi.com']): { path: string; search: string; hash: string } | null {
  const m = /^(https|yuhshi):\/\/([^/?#]*)([^?#]*)(\?[^#]*)?(#.*)?$/i.exec(link ?? '');
  if (!m) return null;
  const own = m[1]!.toLowerCase() === 'yuhshi';
  if (!own && !hosts.includes(m[2]!.toLowerCase())) return null;
  // yuhshi://settings/emails: the first word stands where a web address has its host.
  const path = own ? `/${m[2]}${m[3]}` : m[3]!;
  return { path: path.replace(/\/{2,}/g, '/').replace(/(.)\/$/, '$1') || '/', search: m[4] ?? '', hash: m[5] ?? '' };
}

export function phoneAddress(first: string | null, onLink: (cb: (link: string) => void) => void): PhoneAddress {
  let at = readLink(first) ?? { path: '/', search: '', hash: '' };
  const heard = new Set<() => void>();
  onLink((link) => {
    const to = readLink(link);
    if (!to) return;
    at = to;
    for (const cb of heard) cb();
  });
  const go = (address: string) => {
    const [path = '/', search] = address.split('#')[0]!.split('?');
    at = { path: path || '/', search: search ? `?${search}` : '', hash: '' };
  };
  return {
    path: () => at.path,
    search: () => at.search,
    push: go,
    // Going to the sign-in screen keeps the link's words and key, as the browser does: it reads them there.
    replace: (address) => (address === '/signin' ? (at = { ...at, path: '/signin' }) : go(address)),
    onPop(cb) {
      heard.add(cb);
      return () => void heard.delete(cb);
    },
    takeHash() {
      const out = Object.fromEntries(new URLSearchParams(at.hash.slice(1)));
      at = { ...at, hash: '' };
      return out;
    },
    takeQuery(name) {
      const q = new URLSearchParams(at.search);
      const v = q.get(name);
      if (v === null) return null;
      q.delete(name);
      at = { ...at, search: q.size ? `?${q}` : '' };
      return v;
    },
  };
}
