/**
 * Reports and blocks made in a call, room or YuhPub are never lost (rule "safety"). They go at once with the last seconds of
 * the picture. With no connection a report is kept on this phone and tried again every few seconds, also after YuhShi
 * was closed (`startSafety`, mounted with the app); if the call has gone by then, it goes as an ordinary report about the
 * person. A block that can't go at once joins what waits to be sent. A refusal is said on screen.
 */
import { newId } from '@yuhshi/contracts';
import type { useApp } from '../context';

type Session = ReturnType<typeof useApp>['session'];
type Kept = { path: string; target: string | null; body: { reason: string; alsoBlock: boolean } & Record<string, unknown> };
const KEY = 'safety:waiting';
const AGAIN_MS = 5000;

let kept: Kept[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
let lastKept = false;
/** Whether the report just made is still on this phone, so the words on screen stay true. */
export const reportIsKept = () => lastKept;
export const reportedKey = () => (lastKept ? ('now.reportedKept' as const) : ('now.reported' as const));

const away = (r: { kind?: string }) => r.kind === 'offline' || r.kind === 'server';

async function tryKept(session: Session): Promise<void> {
  timer = null;
  for (const k of [...kept]) {
    const r = await session.api.post(k.path, k.body);
    if (!r.ok && (away(r) || r.kind === 'signed-out')) break;
    // The call or room is gone: the report still reaches the safety team, about the person.
    if (!r.ok && k.target) {
      await session.queue('report.filed', newId('report'), { subjectKind: 'person', userId: k.target, reason: k.body.reason, alsoBlock: k.body.alsoBlock });
    }
    kept = kept.filter((x) => x !== k);
    await session.keep(KEY, kept);
  }
  if (kept.length) timer = setTimeout(() => void tryKept(session), AGAIN_MS);
}

/** With the app's start, and after signing in: whatever was kept goes now. */
export async function startSafety(session: Session): Promise<void> {
  if (timer) clearTimeout(timer);
  kept = (await session.kept<Kept[]>(KEY)) ?? [];
  if (kept.length) await tryKept(session);
}

export async function sendReport(session: Session, path: string, target: string | null, body: Kept['body']): Promise<{ ok: true } | { ok: false; message: string | null }> {
  const r = await session.api.post(path, body);
  lastKept = !r.ok && away(r);
  if (r.ok) return { ok: true };
  if (!lastKept) return { ok: false, message: r.message };
  kept = [...kept, { path, target, body }];
  await session.keep(KEY, kept);
  if (!timer) timer = setTimeout(() => void tryKept(session), AGAIN_MS);
  return { ok: true };
}

export async function sendBlock(session: Session, path: string, target: string | null, body?: Record<string, unknown>): Promise<{ ok: true } | { ok: false; message: string | null }> {
  const r = await session.api.post(path, body);
  if (r.ok) return { ok: true };
  if (target && (await session.queue('block.added', newId('block'), { userId: target }))) return { ok: true };
  return { ok: false, message: r.message };
}
