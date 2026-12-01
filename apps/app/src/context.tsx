import { createContext, useContext, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { directionOf, words, type Words } from '@yuhshi/i18n';
import { currencyFor } from '@yuhshi/registers';
import type { Platform } from './platform';
import { liteOn, writeSetting, type DeviceSettings, type Prefs } from './settings';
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
  const lowMemory = useMemo(() => platform.lowMemory(), [platform]);

  const value = useMemo<AppContextValue>(() => {
    const w = words(lang);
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
    };
  }, [platform, session, snap, lang, country, prefs, lowMemory, lastSignIn, restartNeeded]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
