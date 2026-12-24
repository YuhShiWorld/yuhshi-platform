/**
 * Message signs in YuhTurns (registers/chat.v1.json signs; M's list, 2026-12-23): what the other person is doing in
 * this YuhShi right now and the sign on your newest turn, asked every couple of seconds while the YuhShi is on screen;
 * and telling them what you are doing. Only the kind is sent ("writing"), never the words, and it ends by itself.
 * Both follow Settings › Message signs, both ways, on the server.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { chat as C, type ChatDoing } from '@yuhshi/registers/chat';
import { useApp } from './context';
import { lookingNow, onLook } from './chat-signs';

const S = C.signs;
export type TurnSign = 'sent' | 'received' | 'read';

/** What they are doing and my newest turn's sign; nothing is asked offline, behind another app or when `on` is off. */
export function useTurnNow(exchangeId: string, on: boolean): { doing: ChatDoing | null; sign: TurnSign | null } {
  const { session, snap } = useApp();
  const [now, setNow] = useState<{ doing: ChatDoing | null; sign: TurnSign | null }>({ doing: null, sign: null });
  const can = on && snap.connection !== 'offline';
  useEffect(() => {
    if (!can) return setNow((n) => (n.doing ? { ...n, doing: null } : n));
    let live = true;
    const ask = async () => {
      if (!lookingNow()) return;
      const r = await session.api.get<{ doing: ChatDoing | null; sign: TurnSign | null }>(`/v1/exchanges/${exchangeId}/now`);
      if (live && r.ok) setNow({ doing: r.data.doing ?? null, sign: r.data.sign ?? null });
    };
    void ask();
    const id = setInterval(() => void ask(), S.lookEverySeconds * 1000);
    const off = onLook(() => void ask());
    return () => {
      live = false;
      clearInterval(id);
      off();
    };
  }, [can, exchangeId, session]);
  return now;
}

/** What I am doing in this YuhShi, told while it lasts: writing ends 4 seconds after the last letter, choosing after 30. */
export function useTellTurnDoing(exchangeId: string, on: boolean): (what: ChatDoing | null) => void {
  const { session, snap } = useApp();
  const can = on && snap.connection !== 'offline';
  const live = useRef<{ what: ChatDoing; end: ReturnType<typeof setTimeout>; again: ReturnType<typeof setInterval> } | null>(null);
  const post = useCallback((what: ChatDoing | null) => void session.api.post(`/v1/exchanges/${exchangeId}/doing`, { doing: what }), [session, exchangeId]);
  const stop = useCallback((say: boolean) => {
    if (!live.current) return;
    clearTimeout(live.current.end);
    clearInterval(live.current.again);
    live.current = null;
    if (say) post(null);
  }, [post]);
  useEffect(() => () => stop(true), [stop]);
  return useCallback((what) => {
    if (!what || !can) return stop(can);
    const end = setTimeout(() => stop(true), what === 'writing' ? S.writingEndsMs : S.choosingEndsMs);
    if (live.current?.what === what) {
      clearTimeout(live.current.end);
      live.current.end = end;
      return;
    }
    stop(false);
    live.current = { what, end, again: setInterval(() => post(what), S.tellEverySeconds * 1000) };
    post(what);
  }, [can, post, stop]);
}
