/**
 * The invitation someone opened, kept on this device through sign-up (storage item yuh_invite; registers/invites.v1.json):
 * joining by email opens a new page, and the address would be lost. It is sent only if they choose to tell who invited them.
 */
import { Platform, Share } from 'react-native';
import { invites as I, type CoverId } from '@yuhshi/registers/invites';
import { isCode } from '@yuhshi/registers/links';
import type { Platform as AppPlatform, PrefName } from './platform';

export type InviteView = { id: string; code: string; note: string | null; cover: CoverId; link: string; at: string; endsAt: string };
export type Invites = { covers: CoverId[]; invites: InviteView[]; joined: { userId: string; displayName: string | null; username: string | null; country: string | null }[] };
export type InviteFrom = { name: string | null; country: string | null; note: string | null; cover: CoverId };

const KEY = 'yuh_invite' as PrefName;
const DAY = 86_400_000;
type Prefs = AppPlatform['prefs'];

/** From app.yuhshi.com/?invite=code, before anyone is signed in. A code never replaces a newer one by a reload. */
export function keepInvite(prefs: Prefs, search: string, now: number): void {
  const code = new URLSearchParams(search).get('invite')?.toLowerCase();
  if (code && isCode(code) && !readInvite(prefs, now)?.startsWith(code)) prefs.set(KEY, `${code} ${now}`);
}
export function readInvite(prefs: Prefs, now: number): string | null {
  const [code, at] = (prefs.get(KEY) ?? '').split(' ');
  if (!code) return null;
  if (isCode(code) && now - Number(at) < I.claim.keepOnDeviceDays * DAY) return code;
  prefs.remove(KEY);
  return null;
}
export const forgetInvite = (prefs: Prefs): void => prefs.remove(KEY);

/** The phone's own share sheet; where there is none, the link is copied. */
export async function shareInvite(link: string, words: string): Promise<'shared' | 'copied' | 'closed' | 'failed'> {
  try {
    if (Platform.OS !== 'web') return (await Share.share({ message: `${words}\n${link}` })).action === Share.dismissedAction ? 'closed' : 'shared';
    if (navigator.share) {
      try {
        await navigator.share({ text: words, url: link });
        return 'shared';
      } catch (e) {
        if ((e as Error).name === 'AbortError') return 'closed';
      }
    }
    await navigator.clipboard.writeText(link);
    return 'copied';
  } catch {
    return 'failed';
  }
}
