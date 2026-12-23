/**
 * The door to YuhAssist for every other place: `openAssist('dark mode')` opens it with the question already asked, and
 * `useAssistTips()` says whether "Tips from YuhAssist" is on (on this device, on unless switched off).
 */
import { useApp } from './context';

declare module './settings' {
  interface Prefs {
    /** Tips from YuhAssist (new chats, calls): on unless the person turns them off. */
    assistTips?: boolean;
    /** When "What's new?" was last looked at (device only). */
    assistNewsAt?: number;
  }
}

let asked: string | null = null;
let host: (() => void) | null = null;
export function openAssist(question?: string): void {
  asked = question?.trim() || null;
  host?.();
}
/** The question it was opened with, once. */
export function takeQuestion(): string | null {
  const q = asked;
  asked = null;
  return q;
}
export function onAssist(open: () => void): () => void {
  host = open;
  return () => {
    if (host === open) host = null;
  };
}

export function useAssistTips(): { on: boolean; set: (on: boolean) => void } {
  const { prefs, setPrefs, lite } = useApp();
  // Lite phones keep to the fixed cards and lists (decided 2026-12-08).
  return { on: prefs.assistTips !== false && !lite, set: (on) => setPrefs({ assistTips: on }) };
}
