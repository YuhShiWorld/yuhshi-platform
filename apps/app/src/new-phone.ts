/**
 * New phone (NOTICE, point 67; registers/new-phone.v1.json): the choices kept on this device, sealed for the next one.
 * The key is made here and stands only in the code on the screen, after the #, which a browser never sends.
 */
import { MOVES, newPhone } from '@yuhshi/registers/new-phone';
import { isTone, NOTICE_GROUPS } from '@yuhshi/registers/notice';
import { aesGcmSealer } from '@yuhshi/sync';
import { isCountry, type Prefs } from './settings';
import { keepChoices, keepFavourites, keepPeople, readChoices, readFavourites, readPeople, type Choices, type PersonChoice } from './tones/store';

export type Bag = { v: 1; prefs: Partial<Prefs>; lang: string; country: string | null; sounds: { choices: Choices; people: Record<string, PersonChoice>; favourites: string[] }; /** Sounds of their own that couldn't travel. */ own: boolean; discreet: boolean };
export type Held = { code: string; key: string };

const CODE = /^[A-Z0-9]{10}$/;
const KEY = /^[\w-]{43}$/;
let held: Held | null = null;
let agreed = false;
/** From the scanned address: kept in memory only, until the person says yes. False: not such a code. */
export function hold(hash: Record<string, string>): boolean {
  if (!CODE.test(hash.code ?? '') || !KEY.test(hash.key ?? '')) return false;
  held = { code: hash.code!, key: hash.key! };
  agreed = false;
  return true;
}
/** The yes was given while signing in with it. */
export const agree = (): void => void (agreed = held !== null);
export const hasAgreed = (): boolean => agreed;
export const peekHeld = (): Held | null => held;
export function takeHeld(): Held | null {
  const h = held;
  held = null;
  agreed = false;
  return h;
}

const makeKey = (): string => {
  const b = (globalThis as { crypto: Crypto }).crypto.getRandomValues(new Uint8Array(32));
  let s = '';
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

export const movingPrefs = (p: Partial<Prefs>): Partial<Prefs> => Object.fromEntries(Object.entries(p).filter(([k, v]) => MOVES.includes(k) && v !== undefined));

export async function packBag(me: string, now: { prefs: Prefs; lang: string; country: string | null }): Promise<Bag> {
  const [choices, people, favourites] = await Promise.all([readChoices(me), readPeople(me), readFavourites(me)]);
  const ours = <T extends { tone: string }>(all: Record<string, T | undefined>) => Object.fromEntries(Object.entries(all).filter(([, c]) => c && c.tone !== 'own')) as Record<string, T>;
  const own = [...Object.values(choices), ...Object.values(people)].some((c) => c?.tone === 'own') || favourites.some((f) => f.startsWith('own:'));
  return { v: 1, prefs: movingPrefs(now.prefs), lang: now.lang, country: now.country, sounds: { choices: ours(choices) as Choices, people: ours(people), favourites: favourites.filter((f) => !f.startsWith('own:')) }, own, discreet: now.prefs.discreet === true };
}
/** Sealed for the server to carry, with the key for the code. */
export async function sealBag(bag: Bag): Promise<{ sealed: string; key: string }> {
  const key = makeKey();
  return { sealed: await aesGcmSealer(key).seal(JSON.stringify(bag)), key };
}
export const scanAddress = (url: string, h: Held): string => `${url}#code=${h.code}&key=${h.key}`;

const plain = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
/** Read again on the new phone as if a stranger had written it: only what is on the list, and only what has its shape. */
export async function openBag(sealed: string, key: string): Promise<Bag | null> {
  let b: unknown;
  try {
    const text = await aesGcmSealer(key).open(sealed);
    b = text && text.length <= newPhone.maxBytes ? JSON.parse(text) : null;
  } catch {
    return null;
  }
  if (!plain(b) || b.v !== 1 || !plain(b.prefs) || !plain(b.sounds)) return null;
  const s = b.sounds;
  const tones = (v: unknown, name: boolean) => Object.fromEntries(Object.entries(plain(v) ? v : {}).filter(([k, c]) => plain(c) && isTone(c.tone) && c.tone !== 'own' && (name ? typeof c.name === 'string' : k.startsWith('kind:') || (NOTICE_GROUPS as readonly string[]).includes(k))));
  return {
    v: 1,
    prefs: movingPrefs(b.prefs as Partial<Prefs>),
    lang: typeof b.lang === 'string' ? b.lang : '',
    country: typeof b.country === 'string' && isCountry(b.country) ? b.country : null,
    sounds: { choices: tones(s.choices, false) as Choices, people: tones(s.people, true) as Record<string, PersonChoice>, favourites: Array.isArray(s.favourites) ? s.favourites.filter((f): f is string => isTone(f) && f !== 'own') : [] },
    own: b.own === true,
    discreet: b.discreet === true,
  };
}

export type Sounds = Bag['sounds'];
export const soundsHere = async (me: string): Promise<Sounds> => {
  const [choices, people, favourites] = await Promise.all([readChoices(me), readPeople(me), readFavourites(me)]);
  return { choices, people, favourites };
};
export const keepSounds = (me: string, s: Sounds): Promise<unknown> => Promise.all([keepChoices(me, s.choices), keepPeople(me, s.people), keepFavourites(me, s.favourites)]);
/** What the moved settings were here before, so they can go back; what wasn't set goes back to not set. */
export const prefsBefore = (now: Prefs, came: Partial<Prefs>): Partial<Prefs> => Object.fromEntries(Object.keys(came).map((k) => [k, now[k as keyof Prefs]]));
