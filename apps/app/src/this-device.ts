/**
 * What YuhShi keeps on this device, kind by kind, and removing one of them (NOTICE 124 and 125;
 * registers/this-device.v1.json). All of it is read and removed here on the device; nothing is told to YuhShi. What waits
 * to be sent is counted and never removed (`session.letGo`).
 */
import type { AppContextValue } from './context';
import type { PrefName } from './platform';
import { DEFAULT_PREFS } from './settings';
import { listDownloads, removeDownload } from './downloads';
import { forgetSounds, soundsBytes } from './tones/store';
import { tellTones } from './tones/tell';

export type HeldId = 'videos' | 'yarns' | 'media' | 'copies' | 'drafts' | 'sounds' | 'resume' | 'trail' | 'coming' | 'recent' | 'call-back' | 'opportunity' | 'ads-less' | 'last-sign-in' | 'trusted' | 'links' | 'settings';
type Here = Pick<AppContextValue, 'platform' | 'session' | 'snap' | 'prefs' | 'setPrefs' | 'startAgain' | 'forgetLastSignIn'>;

const NAMES: Partial<Record<HeldId, PrefName[]>> = {
  resume: ['yuh_resume'],
  trail: ['yuh_yarn_trail'],
  coming: ['yuh_coming'],
  'call-back': ['yuh_call_back'],
  opportunity: ['yuh_opportunity'],
  'ads-less': ['yuh_ads_less'],
  'last-sign-in': ['yuh_last_signin'],
  trusted: ['yuh_trusted_device'],
  links: ['yuh_invite', 'yuh_partner' as PrefName],
};
const long = (x: unknown): number => new TextEncoder().encode(JSON.stringify(x)).length;
const none = (x: unknown): boolean => x === undefined || x === null || (typeof x === 'object' && !Object.keys(x).length);
/** Kept with the settings, but a kind of its own or never removed with them (register, keptPrefs). */
const APART = ['commentDrafts', 'emojiRecent', 'stickerRecent', 'discreet', 'alerts'];

export type OnDevice = { bytes: Partial<Record<HeldId, number>>; waiting: number; cart: boolean };

/** How much of each kind is here; a kind with nothing in it is left out. */
export async function onDevice(a: Here): Promise<OnDevice> {
  const me = a.snap.me?.userId ?? '';
  const [held, videos, yarns, sounds] = await Promise.all([
    a.session.held().catch(() => null),
    listDownloads(me).catch(() => []),
    listDownloads(me, 'yarns').catch(() => []),
    soundsBytes(me).catch(() => 0),
  ]);
  const small = (id: HeldId) => (NAMES[id] ?? []).reduce((n, k) => n + (a.platform.prefs.get(k)?.length ?? 0), 0);
  const p = a.prefs as unknown as Record<string, unknown>;
  const start = DEFAULT_PREFS as unknown as Record<string, unknown>;
  const changed = Object.fromEntries(Object.entries(p).filter(([k, v]) => !APART.includes(k) && !none(v) && JSON.stringify(v) !== JSON.stringify(start[k])));
  const recent = [a.prefs.emojiRecent, a.prefs.stickerRecent].filter((x) => !none(x));
  const all: Record<HeldId, number> = {
    videos: videos.reduce((n, d) => n + d.bytes, 0),
    yarns: yarns.reduce((n, d) => n + d.bytes, 0),
    media: held?.media ?? 0,
    copies: held?.copies ?? 0,
    drafts: (held?.drafts ?? 0) + (none(a.prefs.commentDrafts) ? 0 : long(a.prefs.commentDrafts)),
    sounds,
    resume: small('resume'), trail: small('trail'), coming: small('coming'), 'call-back': small('call-back'),
    opportunity: small('opportunity'), 'ads-less': small('ads-less'), 'last-sign-in': small('last-sign-in'), trusted: small('trusted'), links: small('links'),
    recent: recent.length ? long(recent) : 0,
    settings: Object.keys(changed).length ? long(changed) : 0,
  };
  return { bytes: Object.fromEntries(Object.entries(all).filter(([, n]) => n > 0)), waiting: held?.waiting ?? 0, cart: held?.cart ?? false };
}

function tellOnceConnected(session: Here['session']): void {
  void tellTones(session, {}).then((r) => {
    if (r.ok || r.kind !== 'offline') return;
    const off = session.subscribe(() => {
      if (session.getSnapshot().connection === 'offline') return;
      off();
      if (session.getSnapshot().status === 'signed-in') void tellTones(session, {});
    });
  }).catch(() => undefined);
}

/** Removes one kind and nothing else. */
export async function removeHeld(id: HeldId, a: Here): Promise<void> {
  const me = a.snap.me?.userId ?? '';
  if (id === 'videos' || id === 'yarns') {
    for (const d of await listDownloads(me, id === 'yarns' ? 'yarns' : 'chosen')) await removeDownload(d.id);
  } else if (id === 'media' || id === 'copies' || id === 'drafts') {
    await a.session.letGo(id);
    if (id === 'drafts') a.setPrefs({ commentDrafts: {} });
  } else if (id === 'sounds') {
    await forgetSounds(me);
    // Alerts go back to the device's own sound; YuhShi knows only which of its sounds rang, never a sound of someone's own.
    tellOnceConnected(a.session);
  } else if (id === 'recent') a.setPrefs({ emojiRecent: [], stickerRecent: [] });
  else if (id === 'settings') a.startAgain();
  else if (id === 'last-sign-in') a.forgetLastSignIn();
  else for (const k of NAMES[id] ?? []) a.platform.prefs.remove(k);
}
