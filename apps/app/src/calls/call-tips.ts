/**
 * Tips from YuhAssist in a call (registers/calls.v1.json assistTips; the topics and lines are YuhAssist's own,
 * registers/assist.v1.json tips.calls, chosen by `callTip`). Only the live captions already on this phone are read, in
 * the reader's language: nothing is kept past the call, quoted or sent. A new tip waits first in the Phrases sheet,
 * with YuhShi's spark on the Phrases tile until it is read; it never covers the pictures and never makes a sound.
 */
import { useEffect, useRef, useState } from 'react';
import { assist, callTip, type AssistWords } from '@yuhshi/registers/assist';
import calls from '../../../../registers/calls.v1.json';

const T = calls.assistTips;
const KEEP = assist.tips.calls.captionsRead;

export type TipState = { heard: string[]; shown: string[]; lastAt: number | null; tip: string | null; unread: boolean };
export const NO_TIP: TipState = { heard: [], shown: [], lastAt: null, tip: null, unread: false };

/**
 * What one new caption line does: it joins the last few lines heard, and a tip that fits takes the place of the last
 * one only when the last came long enough ago and the call still has tips left.
 */
export function heardLine(s: TipState, line: string, now: number, w: AssistWords): TipState {
  const text = line.trim();
  if (!text || s.heard[s.heard.length - 1] === text) return s;
  const heard = [...s.heard, text].slice(-KEEP);
  if (s.shown.length >= T.perCall || (s.lastAt !== null && now - s.lastAt < T.minSecondsApart * 1000)) return { ...s, heard };
  const next = callTip(heard, new Set(s.shown), w);
  if (!next) return { ...s, heard };
  return { heard, shown: [...s.shown, next.key], lastAt: now, tip: next.key, unread: true };
}

/**
 * The call's tip: `lines` are the words on screen now (theirs, already in the reader's language, and the reader's own).
 * Off with tips switched off or captions off; a call that ends forgets everything.
 */
export function useCallTip(lines: readonly string[], on: boolean, w: AssistWords): { tip: string | null; unread: boolean; read: () => void } {
  const [s, setS] = useState<TipState>(NO_TIP);
  const words = useRef(w);
  words.current = w;
  const key = lines.join('\n');
  useEffect(() => {
    if (!on) return;
    setS((cur) => lines.reduce((acc, l) => heardLine(acc, l, Date.now(), words.current), cur));
    // Only new words matter; `lines` is read through its joined text.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, on]);
  return { tip: on ? s.tip : null, unread: on && s.unread, read: () => setS((cur) => (cur.unread ? { ...cur, unread: false } : cur)) };
}
