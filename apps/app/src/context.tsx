import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { directionOf, hasLanguage, loadLanguage, words, type Words } from '@yuhshi/i18n';
import { currencyFor } from '@yuhshi/registers';
import { calendarShown } from '@yuhshi/registers/calendars';
import { KEPT_PREFS } from '@yuhshi/registers/this-device';
import type { Platform } from './platform';
import { DEFAULT_PREFS, liteOn, readSettings, writeSetting, type DeviceSettings, type Prefs } from './settings';
import type { PrefName } from './platform';
import type { AppSession, Snapshot } from './session';

export interface AppContextValue {
  platform: Platform;
  session: AppSession;
  snap: Snapshot;
  w: Words;
  lang: string;
  /** False when that language's words can't be reached now (no internet): nothing has changed then. */
  setLang(lang: string): Promise<boolean>;
  country: string | null;
  setCountry(code: string): void;
  currency: string | null;
  prefs: Prefs;
  setPrefs(p: Partial<Prefs>): void;
  lite: boolean;
  lastSignIn: string | null;
  rememberSignIn(way: string): void;
  /** Phones need a restart to switch reading direction. */
  restartNeeded: boolean;
  /** Quick hide (YuhSafe): a neutral screen at once; nothing is cleared. */
  hidden: boolean;
  setHidden(on: boolean): void;
  /** Clear my settings: language, country, display and "Last used" on this device. Never waiting work or drafts. */
  clearSettings(): void;
  /** Look, sound and the like as YuhShi starts; discreet mode, alerts and unsent words stay. */
  startAgain(): void;
  forgetLastSignIn(): void;
}

const Ctx = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp outside AppProvider');
  return v;
}

export function AppProvider({ platform, session, initial, children }: { platform: Platform; session: AppSession; initial: DeviceSettings; children: ReactNode }) {
  const snap = useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot);
  const [lang, setLangState] = useState(initial.lang);
  const [country, setCountryState] = useState(initial.country);
  const [prefs, setPrefsState] = useState(initial.prefs);
  const [lastSignIn, setLast] = useState(initial.lastSignIn);
  const [restartNeeded, setRestart] = useState(false);
  const [hidden, setHidden] = useState(false);
  // Before the first screen names itself, so the tab never says it even for a moment.
  useMemo(() => platform.setDiscreet?.(prefs.discreet === true), [platform, prefs.discreet]);
  // Started in English because the person's language couldn't be reached: it comes back by itself with the connection.
  const meant = initial.meant;
  useEffect(() => {
    if (!meant || lang !== initial.lang || snap.connection === 'offline') return;
    void loadLanguage(meant).then((here) => {
      if (!here) return;
      setLangState(meant);
      if (platform.applyLanguage(meant, directionOf(meant))) setRestart(true);
    });
  }, [meant, lang, initial.lang, snap.connection, platform]);
  const lowMemory = useMemo(() => platform.lowMemory(), [platform]);

  // Made again only for another language or calendar. Made with the rest, it was new at every change of the session (each sync, the
  // connection), and every list that loads "when the words change" emptied and loaded again: it blinked, and a tap in that
  // moment was lost (2026-12-24, seen as lost taps in Firefox and WebKit).
  const calendar = calendarShown(prefs.calendar, country);
  const w = useMemo(() => words(lang, calendar), [lang, calendar]);
  const value = useMemo<AppContextValue>(() => {
    // Unsent YuhComment words, discreet mode and what is known about alerts are never lost with the settings.
    const startAgain = () =>
      setPrefsState((old) => {
        const next: Prefs = { ...DEFAULT_PREFS, ...(Object.fromEntries(Object.entries(old).filter(([k]) => KEPT_PREFS.includes(k))) as Partial<Prefs>) };
        writeSetting(platform, 'yuh_prefs', JSON.stringify(next));
        return next;
      });
    return {
      platform,
      session,
      snap,
      w,
      lang,
      setLang(next) {
        const use = () => {
          setLangState(next);
          writeSetting(platform, 'yuh_lang', next);
          if (platform.applyLanguage(next, directionOf(next))) setRestart(true);
          return true;
        };
        // At once when its words are here; never the screen half in one language and half in another.
        return hasLanguage(next) ? Promise.resolve(use()) : loadLanguage(next).then((here) => here && use());
      },
      country,
      setCountry(code) {
        setCountryState(code);
        writeSetting(platform, 'yuh_country', code);
      },
      // The currency follows the country, never the language (owner rule, PR #29).
      currency: country ? currencyFor(country) : null,
      prefs,
      setPrefs(p) {
        setPrefsState((old) => {
          const next = { ...old, ...p };
          writeSetting(platform, 'yuh_prefs', JSON.stringify(next));
          return next;
        });
      },
      lite: liteOn(prefs, lowMemory),
      lastSignIn,
      rememberSignIn(way) {
        setLast(way);
        writeSetting(platform, 'yuh_last_signin', way);
      },
      restartNeeded,
      hidden,
      setHidden,
      clearSettings() {
        for (const name of ['yuh_lang', 'yuh_country', 'yuh_last_signin', 'yuh_last_place', 'yuh_recovery_wait', 'yuh_trusted_device', 'yuh_resume', 'yuh_yarn_trail', 'yuh_ads_less', 'yuh_invite', 'yuh_call_back', 'yuh_coming', 'yuh_opportunity', 'yuh_parts'] as PrefName[]) platform.prefs.remove(name);
        startAgain();
        const fresh = readSettings(platform);
        const use = () => {
          setLangState(fresh.lang);
          if (platform.applyLanguage(fresh.lang, directionOf(fresh.lang))) setRestart(true);
        };
        if (hasLanguage(fresh.lang)) use();
        else void loadLanguage(fresh.lang).then((here) => here && use());
        setCountryState(fresh.country);
        setLast(null);
      },
      startAgain,
      forgetLastSignIn() {
        platform.prefs.remove('yuh_last_signin');
        setLast(null);
      },
    };
  }, [platform, session, snap, w, lang, country, prefs, lowMemory, lastSignIn, restartNeeded, hidden]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
