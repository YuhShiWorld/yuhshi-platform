/** Unavailable for 1 hour (NOTICE, point 119): what holds now, the same for the list of alerts and the icon's menu. */
import { useEffect, useState } from 'react';
import type { Words } from '@yuhshi/i18n';
import type { ProfileState } from '@yuhshi/registers/profile-modes';
import { untilWords } from './profile-mode';
import type { AppSession } from './session';

export interface QuietNow { state: ProfileState; chosen: boolean; until: string | null }
let now: QuietNow | null = null;
const heard = new Set<() => void>();
const tell = (n: QuietNow | null) => {
  now = n;
  heard.forEach((f) => f());
};
/** Signed out or someone else signed in: nothing of the last person stays. */
export const forgetQuiet = () => tell(null);
export async function loadQuiet(session: Pick<AppSession, 'api'>): Promise<void> {
  const r = await session.api.get<QuietNow>('/v1/me/quiet-hour');
  if (r.ok) tell(r.data);
}
/** On for an hour, or back. Says why when it couldn't be done; `began` when there is something to undo. */
export async function setQuiet(session: Pick<AppSession, 'api'>, on: boolean): Promise<{ ok: true; began: boolean; now: QuietNow } | { ok: false; offline: boolean; message?: string }> {
  const r = await session.api.post<QuietNow & { began?: boolean }>('/v1/me/quiet-hour', { on });
  if (!r.ok) return { ok: false, offline: r.kind === 'offline', ...(r.message ? { message: r.message } : {}) };
  tell(r.data);
  return { ok: true, began: r.data.began === true, now: r.data };
}
/** What holds now; asked again the moment the time is over. */
export function useQuietNow(session: Pick<AppSession, 'api'>): QuietNow | null {
  const [, draw] = useState(0);
  useEffect(() => {
    const f = () => draw((n) => n + 1);
    heard.add(f);
    return () => void heard.delete(f);
  }, []);
  const until = now?.until ?? null;
  useEffect(() => {
    const left = until ? Date.parse(until) - Date.now() : null;
    // A day at most: longer than that, YuhShi is opened again before it is over.
    if (left === null || left > 86_400_000) return;
    const t = setTimeout(() => void loadQuiet(session), Math.max(left, 0) + 1500);
    return () => clearTimeout(t);
  }, [until, session]);
  return now;
}
export function quietWords(w: Words, q: QuietNow): string {
  if (q.state === 'here') return w.t('pmode.now.here');
  if (q.state === 'hidden') return q.until ? w.t('pmode.now.hiddenUntil', { when: untilWords(w, q.until) }) : w.t('pmode.now.hidden');
  return q.until ? w.t('pmode.now.awayUntil', { when: untilWords(w, q.until) }) : w.t('pmode.now.away');
}
