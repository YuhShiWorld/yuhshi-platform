const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const plain = (s: string) => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|([a-z]+));/gi, (all, hex?: string, num?: string, name?: string) => (hex ? String.fromCodePoint(parseInt(hex, 16)) : num ? String.fromCodePoint(Number(num)) : (NAMED[name!.toLowerCase()] ?? all)));

/** What one of YuhShi's own pages says about itself in its head, for the picture of its link. */
export function metaIn(html: string): { title: string | null; about: string | null; flag: string | null; rtl: boolean } {
  const of = (name: string) => {
    const m = new RegExp(`<meta (?:property|name)="${name}" content="([^"]*)"`, 'i').exec(html);
    return m ? plain(m[1]!) : null;
  };
  return { title: of('og:title'), about: of('og:description'), flag: of('yuhshi:flag'), rtl: /<html[^>]*\sdir="rtl"/i.test(html.slice(0, 2000)) };
}
