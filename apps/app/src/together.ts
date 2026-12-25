/**
 * A mini app shown to everyone in a G-YuhGo (registers/store.v1.json together; owner approved, 2026-12-25). The server
 * says what is shown and who joined (apps/api/src/store/together.ts); what people do in the app goes straight between
 * the phones of people who joined, through the call's own group server, and is kept only while the app is open.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { lookMessage, readWire, Shared, together as T } from '@yuhshi/registers/together';
import { useApp } from './context';
import { storeProblem } from './store';

/** How messages travel in the call: words out, words in with who sent them (the same link live captions use). */
export type AppLink = { send: (raw: string) => void; listen: (fn: (raw: string, from: string) => void) => () => void };
export type ShownApp = { id: string; app: { id: string; name: string }; by: string; mayStop: boolean; seat: number | null; needsApp: boolean; people: { userId: string; seat: number }[] };
export type AppTogether = {
  shown: ShownApp | null;
  /** The shared values while this person has joined. */
  shared: Shared | null;
  /** Chosen Not now for what is shown: only this phone knows. */
  quiet: boolean;
  /** What ended while this person was in it, for one passing line. */
  ended: { key: number; name: string } | null;
  problem: string | null;
  busy: boolean;
  show: (appId: string) => Promise<boolean>;
  join: () => Promise<boolean>;
  leave: () => void;
  stop: () => Promise<void>;
  notNow: () => void;
};

export function useAppTogether(room: string, link: AppLink | null): AppTogether {
  const { w, session } = useApp();
  const [shown, setShown] = useState<ShownApp | null>(null);
  const [quietFor, setQuietFor] = useState<string | null>(null);
  const [ended, setEnded] = useState<AppTogether['ended']>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const now = useRef<{ shown: ShownApp | null; shared: Shared | null; link: AppLink | null }>({ shown: null, shared: null, link });
  now.current.link = link;
  // Answers can come back in another order than they were asked: an older one never undoes a newer one.
  const turn = useRef(0);
  const leaving = useRef(false);
  const take = useCallback((at: number, next: ShownApp | null) => {
    if (at !== turn.current) return;
    const had = now.current.shown;
    if (had?.seat && (!next || next.id !== had.id || !next.seat) && !leaving.current) setEnded({ key: Date.now(), name: had.app.name });
    leaving.current = false;
    now.current.shown = next;
    // At once, not with the next drawing: someone who just joined asks how things are in the same moment.
    if (next?.seat && had?.id === next.id && had.seat === next.seat) now.current.shared?.setSeats(next.people.map((p) => p.seat));
    setShown((x) => (JSON.stringify(x) === JSON.stringify(next) ? x : next));
  }, []);
  const look = useCallback(async () => {
    const at = (turn.current += 1);
    const r = await session.api.get<{ shown: ShownApp | null }>(`/v1/store/together/${room}`);
    // Without a connection what is open stays open: it goes on by itself when the connection is back.
    if (r.ok) take(at, r.data.shown ?? null);
  }, [room, session, take]);
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const go = async () => {
      await look();
      if (live) timer = setTimeout(() => void go(), T.lookSeconds * 1000);
    };
    void go();
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
    };
  }, [look]);

  const key = shown?.seat ? `${shown.id}/${shown.seat}` : null;
  const shared = useMemo(() => {
    const s = now.current.shown;
    return key && s?.seat ? new Shared({ id: s.id, seat: s.seat, seats: s.people.map((p) => p.seat), send: (raw) => now.current.link?.send(raw) }) : null;
  }, [key]);
  now.current.shared = shared;
  useEffect(() => {
    if (shared && shown) shared.setSeats(shown.people.map((p) => p.seat));
  }, [shared, shown]);
  useEffect(() => {
    if (!link) return;
    return link.listen((raw, from) => {
      const m = readWire(raw);
      if (!m) return;
      if (m.k === 'look') return void look();
      const seatOf = () => now.current.shown?.people.find((p) => p.userId === from)?.seat;
      const seat = seatOf();
      if (seat) return now.current.shared?.hear(raw, seat);
      // Someone who just joined: the server says which seat is theirs before anything of theirs is heard.
      if (now.current.shared && m.id === now.current.shown?.id) void look().then(() => { const s = seatOf(); if (s) now.current.shared?.hear(raw, s); });
    });
  }, [link, look]);
  // Just joined, or the connection came back: the others say how things are now.
  useEffect(() => {
    if (shared && link) shared.catchUp();
  }, [shared, link]);

  const act = async (what: '' | '/join' | '/leave' | '/stop', body?: Record<string, unknown>): Promise<boolean> => {
    const at = (turn.current += 1);
    setBusy(true);
    setProblem(null);
    const r = await session.api.post<{ shown: ShownApp | null }>(`/v1/store/together/${room}${what}`, body);
    setBusy(false);
    if (r.ok) {
      take(at, r.data.shown ?? null);
      now.current.link?.send(lookMessage());
      return true;
    }
    leaving.current = false;
    setProblem(storeProblem(w, r));
    void look();
    return false;
  };
  return {
    shown,
    shared,
    quiet: shown !== null && quietFor === shown.id,
    ended,
    problem,
    busy,
    show: (appId) => act('', { app: appId }),
    join: () => act('/join'),
    leave: () => {
      if (!now.current.shown?.seat) return;
      leaving.current = true;
      setQuietFor(now.current.shown.id);
      void act('/leave');
    },
    stop: async () => {
      leaving.current = true;
      await act('/stop');
    },
    notNow: () => setQuietFor(now.current.shown?.id ?? null),
  };
}
