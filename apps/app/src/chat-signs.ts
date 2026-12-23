/**
 * Message signs on the phone (registers/chat.v1.json signs; owner approved, 2026-12-23): your two choices, what the
 * other person is doing, and telling them what you are doing. Only the kind is ever sent ("writing"), never the words,
 * and it ends by itself.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { chat as C, type ChatDoing, type SignState } from '@yuhshi/registers/chat';
import { useApp } from './context';
import type { AppSession } from './session';

const S = C.signs;
export type { ChatDoing, SignState };

/** Whether the person is looking at the app now: nothing counts as read, and nothing is asked, behind another app. */
export const lookingNow = (): boolean => (Platform.OS === 'web' ? typeof document === 'undefined' || document.visibilityState !== 'hidden' : AppState.currentState !== 'background');
export function onLook(l: () => void): () => void {
  if (Platform.OS === 'web') {
    if (typeof document === 'undefined') return () => undefined;
    const back = () => lookingNow() && l();
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }
  const sub = AppState.addEventListener('change', (s) => s === 'active' && l());
  return () => sub.remove();
}

/** Tells their writers that this phone has the messages (Received). */
export const tellReceived = (session: AppSession) => void session.api.post('/v1/chat/received');

/**
 * What I am doing, told to one person while it lasts: writing ends 4 seconds after the last letter, choosing when the
 * panel closes. Nobody is told while offline.
 */
export function useTellDoing(to: string, on: boolean): (what: ChatDoing | null) => void {
  const { session, snap } = useApp();
  const can = on && snap.connection !== 'offline';
  const live = useRef<{ what: ChatDoing; told: number; end: ReturnType<typeof setTimeout>; again: ReturnType<typeof setInterval> } | null>(null);
  const post = useCallback((what: ChatDoing | null) => void session.api.post(`/v1/chat/with/${to}/doing`, { doing: what }), [session, to]);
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
    live.current = { what, told: Date.now(), end, again: setInterval(() => post(what), S.tellEverySeconds * 1000) };
    post(what);
  }, [can, post, stop]);
}

/** Who is doing what in your list of chats. */
export function useDoingList(): Record<string, ChatDoing> {
  const { session, snap } = useApp();
  const [doing, setDoing] = useState<Record<string, ChatDoing>>({});
  useEffect(() => {
    if (snap.connection === 'offline') return setDoing({});
    const look = () => {
      if (!lookingNow()) return;
      void session.api.get<{ doing: Record<string, ChatDoing> }>('/v1/chat/doing').then((r) => {
        const next = r.ok ? (r.data.doing ?? {}) : {};
        setDoing((was) => (JSON.stringify(was) === JSON.stringify(next) ? was : next));
      });
    };
    look();
    const t = setInterval(look, S.listEverySeconds * 1000);
    return () => clearInterval(t);
  }, [session, snap.connection]);
  return doing;
}

export type SignChoices = { read: boolean; doing: boolean };
/** Your two choices, from YuhShi (null: not known yet, or no connection). */
export function useSignChoices(open: boolean): { choices: SignChoices | null; set: (c: Partial<SignChoices>) => Promise<boolean> } {
  const { session } = useApp();
  const [choices, setChoices] = useState<SignChoices | null>(null);
  useEffect(() => {
    if (open) void session.api.get<SignChoices>('/v1/me/chat-signs').then((r) => r.ok && setChoices({ read: r.data.read, doing: r.data.doing }));
  }, [open, session]);
  const set = async (c: Partial<SignChoices>) => {
    const was = choices;
    if (was) setChoices({ ...was, ...c });
    const r = await session.api.put<SignChoices>('/v1/me/chat-signs', c);
    if (!r.ok) setChoices(was);
    return r.ok;
  };
  return { choices, set };
}

type W = ReturnType<typeof useApp>['w'];
export const signWords = (w: W, s: SignState) => w.t(`sign.${s}` as WordKey);
export const doingWords = (w: W, d: ChatDoing, name: string) => w.t(`sign.doing.${d}` as WordKey, { name });
