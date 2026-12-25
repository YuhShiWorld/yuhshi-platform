/**
 * Showing your screen in a call (registers/calls.v1.json screenShare; registers/permissions.v1.json "screen"): in a
 * YuhGo, a G-YuhGo, and for people on stage in YuhEvents and YuhSpace rooms, on computers whose browser can. Never in a
 * YuhHop (people you don't know yet) or a YuhPub (everyone watching).
 *
 * The screen takes the place of your camera's picture in what is sent, through the same one way media goes out
 * (`sendMedia`, `roomSender`); your sound stays. It is never in a YuhDrop or a replay: those record only your camera, on
 * your own phone. Only the picture: never the computer's sound. The others are told by a small message on the call's
 * own `yuh-screen` line (between the two phones, or the room's topic), said again every few seconds so someone who
 * joins later knows too, and forgotten when it stops coming.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { calls } from '@yuhshi/registers/calls';
import { useApp } from '../context';
import { canShowScreen, showScreen } from '../permissions';
import type { CaptionLink } from './live-captions';

const S = calls.screenShare;
/** The room's topic for it, beside the captions' (rooms on YuhShi's own room server). */
export const SCREEN_TOPIC = 'yuh-screen';
export type ScreenWhere = (typeof S.where)[number];
/** Whether this kind of call may show a screen at all, and whether this person may (on stage, where there is one). */
export const screenAllowed = (where: string, onStage = true): boolean => (S.where as readonly string[]).includes(where) && onStage;

type Said = { screen: 0 | 1 };
export const screenMessage = (on: boolean): string => JSON.stringify({ screen: on ? 1 : 0 } satisfies Said);
export function readScreenMessage(raw: string): boolean | null {
  try {
    const m = JSON.parse(raw) as Partial<Said>;
    return m.screen === 1 ? true : m.screen === 0 ? false : null;
  } catch {
    return null;
  }
}

/** Who is showing a screen now, from what was last heard; a message not heard again within `forgetMs` is forgotten. */
export function sharingNow(heard: ReadonlyMap<string, { on: boolean; at: number }>, now: number): Set<string> {
  return new Set([...heard].filter(([, h]) => h.on && now - h.at < S.forgetMs).map(([id]) => id));
}

export function useScreenShare(o: { local: MediaStream | null; link: CaptionLink | null; allowed: boolean }) {
  // Quick hide shuts a shown screen at once, like the camera and the microphone.
  const { hidden } = useApp();
  const allowed = o.allowed && !hidden;
  const [track, setTrack] = useState<MediaStreamTrack | null>(null);
  const trackRef = useRef<MediaStreamTrack | null>(null);
  trackRef.current = track;
  const [heard, setHeard] = useState<Map<string, { on: boolean; at: number }>>(new Map());
  const [clock, setClock] = useState(0);
  const can = allowed && canShowScreen();

  const stop = useCallback(() => {
    const t = trackRef.current;
    if (!t) return;
    t.onended = null;
    t.stop();
    setTrack(null);
    o.link?.send(screenMessage(false));
  }, [o.link]);

  const start = useCallback(async (): Promise<boolean> => {
    if (!can || trackRef.current) return false;
    const t = await showScreen();
    if (!t) return false;
    // The browser's own Stop sharing ends it too.
    t.onended = () => {
      setTrack(null);
      o.link?.send(screenMessage(false));
    };
    setTrack(t);
    o.link?.send(screenMessage(true));
    return true;
  }, [can, o.link]);

  // Said again while it goes on, so someone who joins or reconnects knows; stopped when the call no longer allows it.
  useEffect(() => {
    if (!track) return;
    const t = setInterval(() => o.link?.send(screenMessage(true)), S.repeatMs);
    return () => clearInterval(t);
  }, [track, o.link]);
  useEffect(() => {
    if (!allowed && trackRef.current) stop();
  }, [allowed, stop]);
  useEffect(() => () => {
    const t = trackRef.current;
    if (t) {
      t.onended = null;
      t.stop();
    }
  }, []);

  // What the others say.
  useEffect(() => {
    if (!o.link) return;
    return o.link.listen((raw, who) => {
      const on = readScreenMessage(raw);
      if (on === null) return;
      setHeard((old) => new Map(old).set(who, { on, at: Date.now() }));
    });
  }, [o.link]);
  useEffect(() => {
    if (![...heard.values()].some((h) => h.on)) return;
    const t = setInterval(() => setClock((n) => n + 1), S.repeatMs);
    return () => clearInterval(t);
  }, [heard]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const theirs = useMemo(() => sharingNow(heard, Date.now()), [heard, clock]);

  // What goes out: your sound and, while showing, your screen in place of the camera's picture.
  const sending = useMemo(() => (track ? new MediaStream([...(o.local?.getAudioTracks() ?? []), track]) : o.local), [track, o.local]);
  return { can, sharing: !!track, start, stop, sending, theirs };
}
