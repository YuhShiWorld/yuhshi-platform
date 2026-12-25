// YuhCheck: everything YuhShi checks to keep people safe, under one name (registers/yuhcheck.v1.json; owner, 2026-12-24).
import data from '../../../registers/yuhcheck.v1.json';

export type CheckId = 'links' | 'files' | 'pictures' | 'videos' | 'sound' | 'words' | 'sale' | 'check-ins' | 'calls' | 'age' | 'names' | 'sellers';
export type CheckGroup = 'things' | 'live' | 'people';
/** What a check waits for before it runs; null: it runs now. */
export type CheckNeed = 'scanner' | 'sites' | 'age' | 'sellers';
export interface Check {
  id: CheckId;
  group: CheckGroup;
  icon: string;
  /** Who has the last word: YuhShi's own programs, those and then a person, a person, a partner, or you. */
  decides: 'machine' | 'machine-person' | 'person' | 'partner' | 'you';
  where: string;
  in: string;
  needs: CheckNeed | null;
}
export type LinkResult = 'checked' | 'unknown' | 'blocked';
export type LinkBecause = 'reported' | 'known-harmful' | 'look-alike' | 'number-address' | 'hidden-parts' | 'hides-where' | 'people-meet';
export type LinkNote = 'not-private' | 'other-letters' | 'nearly-ours' | 'goes-on';
/** What YuhCheck says about an address. Never a promise: "checked" means nothing harmful was found. */
export interface LinkCheck {
  result: LinkResult;
  /** The site as people read it. */
  host: string;
  because: LinkBecause | null;
  notes: LinkNote[];
  /** Where it goes on to, when that is another site. */
  to: string | null;
}
export const yuhcheck = { ...data, checks: data.checks as Check[], groups: data.groups as CheckGroup[] };
export const checksIn = (group: CheckGroup): Check[] => yuhcheck.checks.filter((c) => c.group === group);

/** YuhShi's own addresses open in place, without a notice. */
export function isOurs(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && !u.username && yuhcheck.links.own.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`));
  } catch {
    return false;
  }
}
/** The site of an address as people know it: lower case, without www. */
export function siteOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
  } catch {
    return '';
  }
}
/** A web address someone typed or pasted, made whole; null when it isn't one. */
export function webAddress(raw: string): string | null {
  const text = raw.trim();
  if (!text || text.length > 2048 || /\s/.test(text)) return null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(text) && !/^https?:\/\//i.test(text) && !/^[^/]+\.[^/]+:\d/.test(text)) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
    return /\./.test(u.hostname) || u.hostname.startsWith('[') ? u.href : null;
  } catch {
    return null;
  }
}

/** Letters that are easily taken for another one, brought to one form before names are compared. */
const TWINS: Record<string, string> = { '0': 'o', '1': 'l', '3': 'e', '4': 'a', '5': 's', '7': 't', '8': 'b', i: 'l', '|': 'l', 'а': 'a', 'е': 'e', 'о': 'o', 'р': 'p', 'с': 'c', 'у': 'y', 'х': 'x', 'һ': 'h', 'ѕ': 's', 'і': 'l', 'υ': 'u', 'ο': 'o', 'ν': 'v', 'ı': 'l', 'ս': 'u', 'հ': 'h' };
const plain = (s: string) => [...s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()].map((c) => TWINS[c] ?? c).join('').replace(/vv/g, 'w');
function apart(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 1) return 2;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length]!;
}
const me = plain('yuhshi');
const names = (host: string) => plain(host).split('.').slice(0, -1);
/** Whether a site dresses up as YuhShi: its name, or letters that look the same, inside another one (yuhshi-login.com, yuhshl.com). `host` in the letters people see. */
export const looksLikeOurs = (host: string): boolean => names(host).some((label) => label.includes(me));
/** One letter away from YuhShi's name. Real sites can be too, so people are only told to look closely. */
export const nearlyOurs = (host: string): boolean => !looksLikeOurs(host) && names(host).some((label) => label.split('-').some((part) => part.length >= 5 && apart(part, me) <= 1));
/** Letters of two alphabets in one name, which can make one site look like another. */
export function mixesLetters(host: string): boolean {
  return host.split('.').some((label) => [/\p{Script=Latin}/u, /\p{Script=Cyrillic}/u, /\p{Script=Greek}/u, /\p{Script=Armenian}/u].filter((s) => s.test(label)).length > 1);
}
