/**
 * What this phone keeps for YuhChat: the messages waiting to go, and small helpers the chat screens and the YuhYarn
 * replies share. A message is written to the phone first, waits the 5 seconds of Undo send, then goes; with no
 * connection it stays "Waiting to send" and goes by itself later. It carries the ID made here, so one sent twice after
 * a dropped connection is never doubled (the server knows it).
 */
import { wasUseful } from './popups';
import { useSyncExternalStore } from 'react';
import { newId } from '@yuhshi/contracts';
import { edits } from '@yuhshi/registers/edits';
import type { AppSession } from './session';

export type ChatAttachment = { kind: 'photo' | 'audio' | 'video' | 'sticker' | 'gif'; id: string; seconds?: number; title?: string };
export type ChatReaction = { kind: 'sticker' | 'flag'; id: string };
export type ChatBody = {
  words?: string;
  attachment?: ChatAttachment;
  about?: { kind: string; id: string; at?: number | null; answer?: boolean };
  reaction?: ChatReaction;
  replyTo?: string;
};
export type Outgoing = {
  id: string;
  to: string;
  body: ChatBody;
  at: string;
  /** When Undo ends and it may go (ms). */
  goAt: number;
  /** holding: Undo still works. waiting: no connection. sent: on YuhShi, until the chat shows it. refused: say why. */
  state: 'holding' | 'sending' | 'waiting' | 'sent' | 'refused';
  problem?: string;
};

const KIND = 'chat-out';
export const UNDO_MS = edits.words.undoSendSeconds * 1000;
const RETRY_MS = 15_000;

let owner: string | null = null;
let list: readonly Outgoing[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
let busy = false;
const listeners = new Set<() => void>();
const sentListeners = new Set<(to: string) => void>();

function put(next: readonly Outgoing[]) {
  list = next;
  listeners.forEach((l) => l());
}
const change = (id: string, to: Partial<Outgoing>) => put(list.map((o) => (o.id === id ? { ...o, ...to } : o)));

/** Another account on this phone never sees or sends the last one's messages. */
function mine(session: AppSession): string | null {
  const me = session.getSnapshot().me?.userId ?? null;
  if (me !== owner) {
    owner = me;
    if (timer) clearTimeout(timer);
    timer = null;
    put([]);
  }
  return me;
}

/** At the app's start: what was still waiting when it closed. */
export async function loadOutgoing(session: AppSession): Promise<void> {
  const me = mine(session);
  if (!me) return;
  const kept = await session.drafts(KIND);
  if (owner !== me) return;
  const known = new Set(list.map((o) => o.id));
  const back = kept.map((d) => d.body as unknown as Outgoing).filter((o) => o?.id && !known.has(o.id)).map((o) => ({ ...o, state: o.state === 'refused' ? o.state : ('waiting' as const) }));
  if (back.length) put([...list, ...back].sort((a, b) => a.at.localeCompare(b.at)));
  void sendWaiting(session);
}

/** The ID of what was written last, for the bar that sent it (Kind Words steps). */
let lastId: string | null = null;
export const lastWritten = (): string | null => lastId;

export function sendChat(session: AppSession, to: string, body: ChatBody): string {
  mine(session);
  const now = Date.now();
  const o: Outgoing = { id: newId('message'), to, body, at: new Date(now).toISOString(), goAt: now + UNDO_MS, state: 'holding' };
  lastId = o.id;
  put([...list, o]);
  wasUseful('message-sent');
  void session.saveDraft(o.id, KIND, o as unknown as Record<string, unknown>);
  plan(session);
  return o.id;
}

/** Undo send, or taking back one that is waiting or was refused. False once it has gone. */
export function takeBack(session: AppSession, id: string): Outgoing | null {
  const o = list.find((x) => x.id === id);
  if (!o || o.state === 'sending' || o.state === 'sent') return null;
  put(list.filter((x) => x.id !== id));
  void session.removeDraft(id);
  return o;
}

/** A refused message tried again (after a limit has passed). */
export function tryAgain(session: AppSession, id: string): void {
  change(id, { state: 'waiting', goAt: Date.now(), problem: undefined });
  void sendWaiting(session);
}

/** The chat shows these now: their waiting copies leave. */
export function shownInChat(ids: ReadonlySet<string>): void {
  if (list.some((o) => ids.has(o.id))) put(list.filter((o) => !ids.has(o.id)));
}

function plan(session: AppSession) {
  if (timer) clearTimeout(timer);
  timer = null;
  const next = list.filter((o) => o.state === 'holding' || o.state === 'waiting');
  if (!next.length) return;
  const soonest = Math.min(...next.map((o) => (o.state === 'waiting' ? Date.now() + RETRY_MS : o.goAt)));
  timer = setTimeout(() => void sendWaiting(session), Math.max(0, soonest - Date.now()) + 20);
}

/** Sends everything whose Undo has ended, in the order it was written. */
export async function sendWaiting(session: AppSession): Promise<void> {
  if (busy || !mine(session)) return;
  busy = true;
  const me = owner;
  try {
    for (;;) {
      const o = list.find((x) => (x.state === 'holding' && x.goAt <= Date.now()) || (x.state === 'waiting' && x.goAt <= Date.now()));
      if (!o || owner !== me) break;
      change(o.id, { state: 'sending' });
      const { attachment, ...rest } = o.body;
      const r = await session.api.post<{ id: string }>(`/v1/chat/with/${o.to}/messages`, { id: o.id, ...rest, ...(attachment ? { attachment: { kind: attachment.kind, id: attachment.id } } : {}) });
      if (owner !== me) break;
      if (r.ok) {
        void session.removeDraft(o.id);
        change(o.id, { state: 'sent' });
        sentListeners.forEach((l) => l(o.to));
      } else if (r.kind === 'refused' && r.code !== 'rateLimited') {
        const refused = { ...o, state: 'refused' as const, ...(r.message ? { problem: r.message } : {}) };
        change(o.id, refused);
        void session.saveDraft(o.id, KIND, refused as unknown as Record<string, unknown>);
      } else {
        // No connection, or YuhShi is busy: it waits and goes by itself.
        change(o.id, { state: 'waiting', goAt: Date.now() + (r.kind === 'offline' ? 0 : RETRY_MS) });
        break;
      }
    }
  } finally {
    busy = false;
    plan(session);
  }
}

export function onChatSent(l: (to: string) => void): () => void {
  sentListeners.add(l);
  return () => void sentListeners.delete(l);
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
export function outgoing(): readonly Outgoing[] {
  return list;
}
export function useOutgoing(): readonly Outgoing[] {
  return useSyncExternalStore(subscribe, outgoing, outgoing);
}

/** "0:07" */
export const clockTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.max(0, Math.floor(s)) % 60).padStart(2, '0')}`;

/** The day a message belongs to on this phone's own clock, for the lines between days. */
export function dayOf(at: string): string {
  const d = new Date(at);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}
