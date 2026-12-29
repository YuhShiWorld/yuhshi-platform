// Also live on (registers/live-elsewhere.v1.json): a Public YuhPub going out on the host's own accounts elsewhere.
import register from '../../../registers/live-elsewhere.v1.json';

export const liveElsewhere = register;
export type LiveShape = 'tall' | 'wide';
export type LiveAccount = keyof typeof register.accounts;
export const LIVE_ACCOUNTS = Object.keys(register.accounts) as LiveAccount[];
export type LiveAddressKind = 'facebook-key' | 'youtube-key' | 'instagram' | 'kick' | 'linkedin' | 'tiktok' | 'twitch' | 'x' | 'other';
type Kind = { id: LiveAddressKind; name: string | null; shape: LiveShape; server?: string; notIn?: string[] };
export const liveAddressKinds = register.addresses as Kind[];
/** The platforms offered in a country (TikTok is not open in India). */
export const liveAddressesFor = (country: string | null | undefined): Kind[] => liveAddressKinds.filter((k) => !k.notIn?.includes(country ?? ''));

/** What is wrong with a stream address someone copied: null when it can be used. Whether it leads into a private network is asked on the server. */
export function streamServerProblem(raw: string): 'empty' | 'scheme' | 'address' | null {
  const s = raw.trim();
  if (!s) return 'empty';
  if (s.length > register.address.serverMaxChars || /\s/.test(s)) return 'address';
  if (!/^rtmps?:\/\//i.test(s)) return 'scheme';
  const host = hostOf(s);
  return host && host.includes('.') ? null : 'address';
}
/** The machine a stream address leads to, also with a key behind it. */
export function hostOf(address: string): string | null {
  try {
    // Browsers read only web addresses the same way everywhere.
    const u = new URL(address.trim().replace(/^rtmps?:/i, 'https:'));
    return u.username || u.password ? null : u.hostname.toLowerCase();
  } catch {
    return null;
  }
}
/** The whole address the picture is sent to: the server, then the key. */
export const streamUrl = (server: string, key: string): string => `${server.trim().replace(/\/+$/, '')}/${key.trim().replace(/^\/+/, '')}`;

/** What the room tells the page that draws the outside picture: who may be seen, whose live it is, and when to close. */
export type OutsideNote = { shown: string[]; username: string | null; /** The flags of the closing: the people seen, each country once. */ countries: string[]; closing?: boolean };
export function readOutside(metadata: string | undefined | null): OutsideNote | null {
  try {
    const o = (JSON.parse(metadata || 'null') as { outside?: OutsideNote } | null)?.outside;
    return o && Array.isArray(o.shown) ? { shown: o.shown.filter((x) => typeof x === 'string'), username: typeof o.username === 'string' ? o.username : null, countries: Array.isArray(o.countries) ? o.countries.filter((x) => /^[A-Z]{2}$/.test(x)) : [], closing: o.closing === true } : null;
  } catch {
    return null;
  }
}
/** What someone sees about one place: getting ready, live, ended or stopped with the reason. */
export type OutsideState = 'starting' | 'live' | 'ended' | 'failed';
/** Why a place failed, said in the reader's language; anything else is the platform's own words. */
export const outsideProblems = ['not-started', 'not-taken', 'connect', 'address', 'unreachable', 'youtube-off'] as const;
export type OutsideProblem = (typeof outsideProblems)[number];
