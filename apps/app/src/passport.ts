/** YuhPassport on this device (registers/passport.v1.json): kept each time it is read, so it opens without a connection. */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { StampKind } from '@yuhshi/registers/passport';
import { useApp } from './context';

export type Stamp = { country: string; kind: StampKind; awardedAt: string };
export type Moment = {
  id: string;
  at: string;
  /** Your colour and the other person's, as places in the spectrum. */
  hues: [number, number];
  countries: [string | null, string | null];
  /** Null once they can't be seen any more; never why. */
  name: string | null;
  card: { possible: boolean; word: string | null; chosenBy: 'me' | 'them' | null; mine: boolean; both: boolean };
};
export type Passport = { stamps: Stamp[]; memories: Record<string, string>; cover: string; covers: string[]; moments: Moment[]; art: Record<string, { id: string; artist: string; meaning: string; /** What the artist hid in it, in their words; shown only when asked for. */ hidden?: string | null }> };
const KEY = 'passport';

/** An answer from before this version, or one half kept, never stops the page. */
const whole = (d: Partial<Passport>): Passport => ({ stamps: d.stamps ?? [], memories: d.memories ?? {}, cover: d.cover ?? 'plain', covers: d.covers ?? ['plain'], moments: d.moments ?? [], art: d.art ?? {} });

/** The passport as YuhShi has it, or as this device kept it (`kept`), or neither (`failed`). */
export function usePassport(): { data: Passport | null; kept: boolean; failed: boolean; again: () => void; change: (f: (p: Passport) => Passport) => void } {
  const { session, snap } = useApp();
  const [data, setData] = useState<Passport | null>(null);
  const [state, setState] = useState<'new' | 'kept' | 'none'>('new');
  const turn = useRef(0);
  const again = useCallback(async () => {
    const mine = ++turn.current;
    // What the device has shows at once; YuhShi's own answer takes its place.
    const kept = await session.kept<Partial<Passport>>(KEY).catch(() => null);
    if (mine !== turn.current) return;
    if (kept) setData((was) => was ?? whole(kept));
    const r = await session.api.get<Partial<Passport>>('/v1/passport');
    if (mine !== turn.current) return;
    if (r.ok) {
      const p = whole(r.data);
      setData(p);
      setState('new');
      void session.keep(KEY, p);
    } else setState(kept ? 'kept' : 'none');
  }, [session]);
  useEffect(() => {
    void again();
    return () => void turn.current++;
  }, [again, snap.connection]);
  const change = useCallback((f: (p: Passport) => Passport) => setData((was) => {
    if (!was) return was;
    const next = f(was);
    void session.keep(KEY, next);
    return next;
  }), [session]);
  return { data, kept: state === 'kept', failed: state === 'none' && !data, again: () => void again(), change };
}
