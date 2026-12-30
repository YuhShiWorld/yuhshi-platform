/**
 * Settings kept on the device: read before the first screen draws (no flash of the wrong language or
 * theme) and written when the app is idle, so a tap never waits on storage. Names and limits come from
 * the storage register (yuh_lang, yuh_country, yuh_prefs, yuh_last_signin).
 */
import { currencies, storageItem } from '@yuhshi/registers';
import { chooseableLanguages, isPseudo, makePseudo, pickLanguage } from '@yuhshi/i18n';
import type { CalendarChoice } from '@yuhshi/registers/calendars';
import type { GenderPreference } from '@yuhshi/registers/now';
import type { Platform, PrefName } from './platform';

export type ThemeChoice = 'system' | 'light' | 'dark';
export type LiteChoice = 'auto' | 'on' | 'off';

export interface Prefs {
  /** Menu pins (menu-order, owner 2026-12-18): up to 3 items a person pinned in a long menu, by menu; never YuhShi's own. */
  menuPins?: Record<string, string[]>;
  /** From YuhShi (YuhBlog): when the card was last shown and which post, so it comes at most once a week (device only). */
  blogCard?: { at: number; slug: string };
  theme: ThemeChoice;
  /** High contrast: with the device, always, or never. */
  contrast?: 'auto' | 'on' | 'off';
  /** More room between letters, words and lines. */
  roomy?: boolean;
  /** Simple mode (registers/simple.v1.json): fewer things on a page; everything stays in Search. */
  simple?: boolean;
  /** Another calendar beside whole dates (registers/calendars.v1.json); left out means the one the person's place uses. */
  calendar?: CalendarChoice;
  lite: LiteChoice;
  /** Send photos and video on slow connections (off saves data). */
  mediaOnWeak: boolean;
  /** Video data (L28): Balanced for anyone who has not chosen; Data Saver by choice (owner, 2026-12-03). */
  videoQuality: 'data-saver' | 'balanced' | 'high';
  /** Who sees a new post at first (owner, 2026-12-08): Keep ups only unless the person makes Public the default. */
  postAudience?: 'connected' | 'everyone';
  /** Download for later on mobile data too (off: downloads wait for Wi-Fi). */
  downloadsOnMobileData: boolean;
  /** Keep the newest Watch later videos downloaded for offline, on Wi-Fi (owner, 2026-12-17; on unless switched off). */
  laterOffline?: boolean;
  /** Even volume: also bring sudden loud moments down while a video plays (on by default; the overall turn-down is always on). */
  evenVolume: boolean;
  /** Which side the player's actions sit on: auto (the end side, mirrored in right-to-left), left or right. */
  playerHand: 'auto' | 'left' | 'right';
  /**
   * Videos start muted (rule "autoplay-sound"; off by default): set by Settings › Videos › Start videos muted and by the
   * player's own mute, and remembered until the person turns sound back on. Otherwise every video plays with sound.
   */
  videoMuted?: boolean;
  /** The floating player (owner, 2026-12-23): its remembered size and place on this device, separately for upright and wide videos. */
  floating?: Partial<Record<'upright' | 'wide', { width: number; side: 'start' | 'end'; down: number }>>;
  /** Float when I leave YuhShi (on unless switched off in Settings › Videos). */
  floatOnLeave?: boolean;
  /** Replay and play next (owner, 2026-12-23; rule "auto-next"): on unless the person turns it off in Settings › Videos. */
  autoNext?: boolean;
  /** Captions on videos (on by default; off from More while watching or in Settings › Videos). */
  captions: boolean;
  /** Captions in the video's own words instead of the person's language (owner, 2026-12-11: one language at a time). */
  originalCaptions: boolean;
  /**
   * The language captions are shown in (owner, 2026-12-11: "the option to change to any of the 122 languages"): unset
   * follows the app's language. A language the video has no captions in yet shows the video's own words until it does.
   */
  captionLanguage?: string | null;
  /** ＋ Create: the camera opens on YuhShi the first time, then on the mode used last (owner, 2026-12-09). */
  cameraMode?: 'glints' | 'yarns' | 'yuhshi' | 'live' | 'lessons';
  /** ＋ Create: each recording mode remembers its own length, in seconds. */
  cameraLengths?: Partial<Record<string, number>>;
  /** The viewer's first-time gesture guide was seen (owner, 2026-12-03). */
  gestureGuideSeen?: boolean;
  /** The controls circle's one-time hint "Slide to a control and let go" was seen (owner, 2026-12-10). */
  circleHintSeen?: boolean;
  /** The layout a YuhDrop opens in (registers/video.v1.json drops.layouts); this device only. */
  dropLayout?: 'grid' | 'stack' | 'side' | 'turns';
  /** Discover's Drops · Glints switch: opens on Drops, then remembers the last choice (owner, 2026-12-08). */
  discoverSide?: 'drops' | 'glints' | 'watch';
  /** YuhMarket's row on YuhHome (owner, 2026-12-25): on unless they took it off, and the last items they said no to. This device only. */
  homeMarket?: boolean;
  homeMarketNo?: string[];
  /** YuhHop: who the person last chose to meet and the language they practise, kept for the next start. */
  nowWants?: GenderPreference;
  nowLearning?: string | null;
  /** The emoji picker (owner, 2026-12-11): the skin tone chosen (0 plain, 1 to 5 light to dark) and the emoji used last. */
  emojiTone?: 0 | 1 | 2 | 3 | 4 | 5;
  emojiRecent?: string[];
  /** Stickers used last (owner, 2026-12-17): kept on the device only, never sent to YuhShi. */
  stickerRecent?: string[];
  /** Unsent YuhComment words per video (owner, 2026-12-17): kept on the device only until sent or cleared. */
  commentDrafts?: Record<string, string>;
  /** The YuhComments order last chosen (Newest, The creator's first, Replies to you). */
  commentOrder?: 'top' | 'newest' | 'creator' | 'toYou';
}

export const DEFAULT_PREFS: Prefs = { theme: 'system', lite: 'auto', mediaOnWeak: false, videoQuality: 'balanced', downloadsOnMobileData: false, evenVolume: true, playerHand: 'auto', captions: true, originalCaptions: false };

export interface DeviceSettings {
  lang: string;
  /** The language that was asked for, when its words couldn't be reached at the start and English stands in for now. */
  meant?: string;
  country: string | null;
  prefs: Prefs;
  lastSignIn: string | null;
}

const COUNTRIES = new Set(Object.keys((currencies as { countries: Record<string, unknown> }).countries));

export function isCountry(code: string | null | undefined): code is string {
  return !!code && COUNTRIES.has(code.toUpperCase());
}

/** Preview builds (app previews and the L20 checks) also offer language packs still going through the translation testing. */
export const PREVIEW = process.env.EXPO_PUBLIC_PREVIEW === '1';

export function readSettings(p: Platform): DeviceSettings {
  const ok = new Set(chooseableLanguages(PREVIEW).map((l) => l.code));
  const savedLang = p.prefs.get('yuh_lang');
  // The screen checks' pretend languages: only in a preview, and only when a check asks for one by its code.
  const pretend = PREVIEW && isPseudo(savedLang);
  if (pretend) makePseudo(savedLang);
  const lang = savedLang && (pretend || ok.has(savedLang)) ? savedLang : pickLanguage(p.preferredLanguages(), PREVIEW);
  const savedCountry = p.prefs.get('yuh_country');
  const region = p.region();
  const country = isCountry(savedCountry) ? savedCountry.toUpperCase() : isCountry(region) ? region.toUpperCase() : null;
  let prefs = DEFAULT_PREFS;
  try {
    const raw = p.prefs.get('yuh_prefs');
    if (raw) prefs = { ...DEFAULT_PREFS, ...(JSON.parse(raw) as Partial<Prefs>) };
  } catch {
    // A damaged value falls back to the defaults.
  }
  return { lang, country, prefs, lastSignIn: p.prefs.get('yuh_last_signin') };
}

const idle = (fn: () => void) => {
  const g = globalThis as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void };
  if (g.requestIdleCallback) g.requestIdleCallback(fn, { timeout: 1000 });
  else setTimeout(fn, 0);
};

/** Writes one setting when the app is idle, never beyond the register's size budget. */
export function writeSetting(p: Platform, name: PrefName, value: string | null): void {
  idle(() => {
    if (value === null) return p.prefs.remove(name);
    const budget = (storageItem(name) as { sizeBudget?: number } | undefined)?.sizeBudget ?? 0;
    if (new TextEncoder().encode(value).length > budget) return;
    p.prefs.set(name, value);
  });
}

/** Lite mode is on when chosen, or automatically on low-memory phones and with data saver (L9). */
export function liteOn(prefs: Prefs, lowMemory: boolean): boolean {
  return prefs.lite === 'on' || (prefs.lite === 'auto' && lowMemory);
}
