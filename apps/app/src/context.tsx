import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { directionOf, languageReady, loadLanguage, words, type Words } from '@yuhshi/i18n';
import { currencyFor } from '@yuhshi/registers';
import { calendarShown } from '@yuhshi/registers/calendars';
import type { Platform } from './platform';
import { liteOn, readSettings, writeSetting, type DeviceSettings, type Prefs } from './settings';
import type { PrefName } from './platform';
import type { AppSession, Snapshot } from './session';

export interface AppContextValue {
  platform: Platform;
  session: AppSession;
  snap: Snapshot;
  w: Words;
  lang: string;
  setLang(lang: string): void;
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
  const lowMemory = useMemo(() => platform.lowMemory(), [platform]);

  // Made again only for another language or calendar. Made with the rest, it was new at every change of the session (each sync, the
  // connection), and every list that loads "when the words change" emptied and loaded again: it blinked, and a tap in that
  // moment was lost (2026-12-24, seen as lost taps in Firefox and WebKit).
  const calendar = calendarShown(prefs.calendar, country);
  // A language's words come on their own (packages/i18n/src/made.ts). The words shown stay until the new ones are here;
  // at the start nothing shows for that moment, so nobody sees English flash by. Without a connection it is English.
  const [spoken, setSpoken] = useState(languageReady(initial.lang) ? initial.lang : null);
  useEffect(() => {
    let live = true;
    void loadLanguage(lang).then(() => live && setSpoken(lang));
    return () => {
      live = false;
    };
  }, [lang]);
  const said = languageReady(lang) ? lang : (spoken ?? lang);
  const w = useMemo(() => words(said, calendar), [said, calendar, spoken]);
  const value = useMemo<AppContextValue>(() => {
    return {
      platform,
      session,
      snap,
      w,
      lang,
      setLang(next) {
        setLangState(next);
        writeSetting(platform, 'yuh_lang', next);
        if (platform.applyLanguage(next, directionOf(next))) setRestart(true);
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
        for (const name of ['yuh_lang', 'yuh_country', 'yuh_prefs', 'yuh_last_signin', 'yuh_last_place', 'yuh_recovery_wait', 'yuh_trusted_device', 'yuh_resume', 'yuh_yarn_trail', 'yuh_invite', 'yuh_call_back', 'yuh_coming', 'yuh_opportunity'] as PrefName[]) platform.prefs.remove(name);
        const fresh = readSettings(platform);
        setLangState(fresh.lang);
        setCountryState(fresh.country);
        setPrefsState(fresh.prefs);
        setLast(null);
        if (platform.applyLanguage(fresh.lang, directionOf(fresh.lang))) setRestart(true);
      },
    };
  }, [platform, session, snap, w, lang, country, prefs, lowMemory, lastSignIn, restartNeeded, hidden]);

  return <Ctx.Provider value={value}>{spoken === null && !languageReady(lang) ? null : children}</Ctx.Provider>;
}
