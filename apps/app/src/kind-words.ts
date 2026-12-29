/**
 * Kind Words on this device (registers/kind-words.v1.json): the steps of each chat, kept here only and never the words;
 * what the two people agreed on ("This is fine between us") and a Warning from a person at YuhShi, asked of the server.
 */
import { useCallback, useEffect, useState } from 'react';
import { freshSteps, hurts, kindCheck, mayBeJoking, pausedUntil, stepBack, stepSent, worstOf, type KindFlag, type KindSteps } from '@yuhshi/registers/kind-words';
import { useApp } from './context';

declare module './settings' {
  interface Prefs {
    /** Kind Words: for each chat of each account, when hurtful words were sent anyway and the pause. This device only. */
    kindSteps?: Record<string, KindSteps>;
    /** Hurtful messages arrive covered: on unless switched off. */
    kindCover?: boolean;
    /** Hide strong language too: off unless switched on (owner, 2026-12-08). */
    kindMask?: boolean;
    /** Chats where strong language was noted once already. */
    kindNoted?: string[];
  }
}

export type KindState = { fine: boolean; theirs: boolean; warned: string | null };
const NONE: KindState = { fine: false, theirs: false, warned: null };

/** The most serious thing in the words, or null. */
export const flagOf = (words: string): KindFlag | null => (words ? worstOf(kindCheck(words)) : null);
/** For a public place, where only hurtful words are asked about. */
export const hurtful = (words: string): KindFlag | null => {
  const f = flagOf(words);
  return hurts(f) ? f : null;
};

/** The steps of the chat with one person: pause, what sending would do, and taking a step back. */
export function useKindSteps(to: string) {
  const { snap, prefs, setPrefs } = useApp();
  const key = `${snap.me?.userId ?? ''}:${to}`;
  const steps = prefs.kindSteps?.[key];
  const [now, setNow] = useState(() => Date.now());
  const until = pausedUntil(steps, now);
  // The pause ends by itself, with nothing to press.
  useEffect(() => {
    setNow(Date.now());
    if (!steps?.until || steps.until <= Date.now()) return;
    const t = setTimeout(() => setNow(Date.now()), Math.min(steps.until - Date.now() + 50, 2_000_000_000));
    return () => clearTimeout(t);
  }, [steps?.until]);
  const keep = (next: KindSteps) => {
    const at = Date.now();
    const all = Object.fromEntries(Object.entries({ ...(prefs.kindSteps ?? {}), [key]: next }).filter(([, s]) => freshSteps(s, at).sent.length || (s.until ?? 0) > at));
    setPrefs({ kindSteps: all });
  };
  return {
    steps, until,
    sent: (f: KindFlag, id: string) => keep(stepSent(steps, f, id, Date.now())),
    back: (id: string) => steps?.sent.some((x) => x.id === id) && keep(stepBack(steps, id, Date.now())),
    noted: (prefs.kindNoted ?? []).includes(key),
    note: () => setPrefs({ kindNoted: [...(prefs.kindNoted ?? []).filter((x) => x !== key), key].slice(-200) }),
  };
}

/** What the server knows: never the words, only the two choices and a Warning. Offline it is asked again later. */
export function useKindState(to: string): KindState & { setFine: (on: boolean) => Promise<boolean> } {
  const { session, snap } = useApp();
  const [state, setState] = useState<KindState>(NONE);
  const offline = snap.connection === 'offline';
  useEffect(() => {
    if (!to || offline) return;
    let on = true;
    void session.api.get<Partial<KindState>>(`/v1/chat/with/${to}/kind`).then((r) => on && r.ok && setState({ fine: r.data.fine === true, theirs: r.data.theirs === true, warned: r.data.warned ?? null }));
    return () => void (on = false);
  }, [session, to, offline]);
  const setFine = useCallback(async (fine: boolean) => {
    const r = await session.api.post(`/v1/chat/with/${to}/kind`, { fine });
    if (r.ok) setState((s) => ({ ...s, fine }));
    return r.ok;
  }, [session, to]);
  return { ...state, setFine };
}

/** What stands covered for the reader, or null: their own choice first, then what is fine between the two. */
export function coverFor(words: string, o: { cover?: boolean | undefined; mask?: boolean | undefined; fine?: boolean | undefined }): KindFlag | null {
  const f = flagOf(words);
  if (!f || (o.fine && mayBeJoking(f))) return null;
  if (f.level === 1) return o.mask ? f : null;
  return o.cover === false ? null : f;
}
