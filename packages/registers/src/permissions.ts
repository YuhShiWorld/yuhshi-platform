// What YuhShi may ask a phone, browser or computer for (registers/permissions.v1.json; Master Blueprint L40; build session M1).
import data from '../../../registers/permissions.v1.json';

export type PermissionId = 'camera' | 'microphone' | 'notifications' | 'locked-calls' | 'small-window' | 'photos' | 'face' | 'keep-offline' | 'screen' | 'location' | 'contacts' | 'tracking' | 'calendar';
export type StoreLine = { data: string; why: string; optional?: boolean; linked?: boolean };
export interface Permission {
  id: PermissionId;
  icon: string;
  ask: 'when-needed' | 'optional' | 'not-asked' | 'never';
  for: string;
  when: string;
  without: string | null;
  android: string[];
  ios: Record<string, string>;
  web: string[];
  /** Not there yet, and what it waits for. */
  waitsFor?: string;
  /** Not in YuhShi Lite. */
  lite?: false;
  only?: 'web' | 'android';
  stores?: { google: StoreLine[]; apple: StoreLine[] };
}
export const permissions = { ...data, permissions: data.permissions as unknown as Permission[] };
export const permission = (id: PermissionId): Permission => permissions.permissions.find((p) => p.id === id)!;

/** Every Android permission the app may carry; anything else fails the build. */
export const androidAllowed = (): string[] => [...permissions.permissions.flatMap((p) => p.android), ...permissions.givenWithoutAsking.android.map((p) => p.name)];
/** Every reason an iPhone shows, by its key. */
export const iosReasons = (): Record<string, string> => Object.assign({}, ...permissions.permissions.map((p) => p.ios));
/** The Permissions-Policy header of one web address. */
export function pagePolicy(page: 'app' | 'site' | 'console'): string {
  const open = permissions.pages[page] as string[];
  return [...open.map((f) => `${f}=(self)`), ...permissions.pages.shut.filter((f) => !open.includes(f)).map((f) => `${f}=()`)].join(', ');
}
/** The lines for the two stores' privacy labels that come from permissions, each once. */
export function storeLabels(store: 'google' | 'apple'): StoreLine[] {
  const out = new Map<string, StoreLine>();
  for (const p of permissions.permissions) for (const l of p.stores?.[store] ?? []) if (!out.has(l.data)) out.set(l.data, l);
  return [...out.values()];
}

/** What the phone or browser says about a permission. "ask" also when it won't say. */
export type SystemSays = 'granted' | 'ask' | 'blocked';
/** What this person answered in YuhShi on this device, and when. */
export type Said = { answer: 'yes' | 'sound' | 'no'; at: number };
/** go: open it. explain: say why first. without: they said no lately, so go on without it. blocked: only the phone's settings can change it. */
export function nextStep(o: { system: SystemSays; said: Said | null; again: boolean; now: number }): 'go' | 'explain' | 'without' | 'blocked' {
  if (o.system === 'blocked') return 'blocked';
  if (o.said?.answer === 'yes') return 'go';
  if (o.said && !o.again && o.now - o.said.at < permissions.againAfterDays * 864e5) return 'without';
  return 'explain';
}

export type Browser = 'chromium' | 'safari-mac' | 'safari-ios' | 'firefox' | 'other';
/** Which steps to show, from the browser's own name for itself. */
export function browserOf(ua: string, touchPoints = 0): Browser {
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1)) return 'safari-ios';
  if (/Firefox\//.test(ua)) return 'firefox';
  if (/Chrome\/|Chromium\/|Edg\/|OPR\/|SamsungBrowser\//.test(ua)) return 'chromium';
  if (/Macintosh/.test(ua) && /Safari\//.test(ua)) return 'safari-mac';
  return 'other';
}
/** The computer's own switch: only Windows and macOS have one for browsers. */
export const computerOf = (ua: string, touchPoints = 0): 'windows' | 'mac' | null => (/Windows/.test(ua) ? 'windows' : /Macintosh/.test(ua) && touchPoints < 2 ? 'mac' : null);
