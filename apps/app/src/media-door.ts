/**
 * The browser's side of permissions (registers/permissions.v1.json; build session M1): what it says about each one, and
 * the only place that opens the camera, the microphone and a screen to show in a call. Phones use media-door.native.ts with
 * the same shape. Everything asks through permissions.ts, which says why first.
 */
import { browserOf, computerOf, type Browser, type SystemSays } from '@yuhshi/registers/permissions';

export type Kind = 'camera' | 'microphone';
/** The screen checks and tests say what the browser would answer. */
type Pretend = Partial<Record<Kind | 'keep', SystemSays>> & { said?: 'yes' };
const pretend = (): Pretend | null => (typeof window === 'undefined' ? null : ((window as { __yuhPermissions?: Pretend }).__yuhPermissions ?? null));

const status = async (name: Kind) => {
  try {
    return (await navigator.permissions?.query?.({ name: name as PermissionName })) ?? null;
  } catch {
    // A browser that doesn't say: YuhShi asks as if nothing was chosen.
    return null;
  }
};
export async function systemSays(kind: Kind): Promise<SystemSays> {
  const fixed = pretend()?.[kind];
  if (fixed) return fixed;
  const s = await status(kind);
  return s?.state === 'granted' ? 'granted' : s?.state === 'denied' ? 'blocked' : 'ask';
}
/** Tells when someone changes it in the browser's own settings. */
export function onSystemChange(tell: () => void): () => void {
  if (typeof navigator === 'undefined') return () => undefined;
  let live = true;
  const heard: PermissionStatus[] = [];
  for (const kind of ['camera', 'microphone'] as const)
    void status(kind).then((s) => {
      if (!live || !s?.addEventListener) return;
      s.addEventListener('change', tell);
      heard.push(s);
    });
  return () => {
    live = false;
    for (const s of heard) s.removeEventListener('change', tell);
  };
}
export const pretendSaid = (): boolean => pretend()?.said === 'yes';
export const canOpenMedia = (): boolean => typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);
export const openStream = (c: MediaStreamConstraints): Promise<MediaStream> => navigator.mediaDevices.getUserMedia(c);
/**
 * Showing a screen in a call (registers/permissions.v1.json "screen"): where the browser can (computers; phones' browsers
 * can't), it asks every time and the person picks what to show. Never the computer's sound: only the picture.
 */
export const canShowScreen = (): boolean => typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getDisplayMedia === 'function';
export const openScreen = (): Promise<MediaStream> => navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 15, max: 30 } }, audio: false });
/** The phone's own question, for what isn't a stream. Browsers ask when the thing itself starts. */
export const askSystem = async (_kinds: readonly Kind[]): Promise<void> => undefined;

export const where = (): { browser: Browser | 'phone'; computer: 'windows' | 'mac' | null } => (typeof navigator === 'undefined' ? { browser: 'other', computer: null } : { browser: browserOf(navigator.userAgent, navigator.maxTouchPoints), computer: computerOf(navigator.userAgent, navigator.maxTouchPoints) });
/** A browser has no settings page that a site can open. */
export const canOpenSettings = false;
export const openSettings = (): void => undefined;

/** Whether what is saved here is safe from the browser clearing it by itself; null where it can't say. */
export async function keptSafe(): Promise<boolean | null> {
  const fixed = pretend()?.keep;
  if (fixed) return fixed === 'granted';
  return (await navigator.storage?.persisted?.().catch(() => null)) ?? null;
}
export const keepSafe = async (): Promise<boolean> => (await navigator.storage?.persist?.().catch(() => false)) ?? false;
/** Firefox asks the person; the others decide by themselves, without a question. */
export const keepAsks = (): boolean => where().browser === 'firefox';

export const smallWindow = (): boolean => typeof document !== 'undefined' && ('documentPictureInPicture' in window || document.pictureInPictureEnabled === true);

/**
 * Quick hide: nothing is heard while YuhShi is covered, also from a player that starts meanwhile. What was playing with
 * sound gets it back on Continue.
 */
export function hush(): () => void {
  if (typeof document === 'undefined') return () => undefined;
  const mine = new Set<HTMLMediaElement>();
  const quiet = (el: HTMLMediaElement) => {
    if (el.muted) return;
    mine.add(el);
    el.muted = true;
  };
  document.querySelectorAll<HTMLMediaElement>('audio, video').forEach(quiet);
  if (document.pictureInPictureElement) void document.exitPictureInPicture().catch(() => undefined);
  const hear = (e: Event) => e.target instanceof HTMLMediaElement && quiet(e.target);
  for (const name of ['play', 'volumechange']) document.addEventListener(name, hear, true);
  return () => {
    for (const name of ['play', 'volumechange']) document.removeEventListener(name, hear, true);
    for (const el of mine) el.muted = false;
  };
}
