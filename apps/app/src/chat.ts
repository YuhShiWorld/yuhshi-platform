/**
 * The door to YuhChat for every other place (claude/build-split-m1-m5.md, "Doors between sessions"):
 *
 *   canChat(userId)                          true only for people who keep up with each other
 *   useCanChat(userId)                       the same inside a screen, kept fresh
 *   openChat({ with: userId, about })        opens your YuhChat with them, about a thing if you give one
 *
 * Show a Chat button only where `canChat` is true. `openChat` never opens a chat with anyone else.
 */
import { useEffect, useState } from 'react';
import type { AppSession } from './session';

/** What a chat is about: a video, a YuhYarn (with the moment in seconds), a listing, a lesson… */
export type ChatAbout = { kind: string; id: string; at?: number };
export type ChatRequest = { with: string; about?: ChatAbout };
export type ChatPerson = { userId: string; username: string | null; displayName: string | null; country: string | null };

let me: string | null = null;
let known: ReadonlyMap<string, ChatPerson> = new Map();
let loading: Promise<void> | null = null;
let loadedAt = 0;
const listeners = new Set<() => void>();
const FRESH_MS = 60_000;

/** Who you can chat with, from YuhShi; offline, from what this phone kept. Another account never sees the last one's. */
export function loadChatPeople(session: AppSession, force = false): Promise<void> {
  const now = session.getSnapshot().me?.userId ?? null;
  if (now !== me) {
    me = now;
    known = new Map();
    loadedAt = 0;
    loading = null;
  }
  if (!now) return Promise.resolve();
  if (!force && Date.now() - loadedAt < FRESH_MS) return Promise.resolve();
  loading ??= (async () => {
    const r = await session.api.get<{ people: ChatPerson[] }>('/v1/chat/people');
    const list = r.ok ? r.data.people : known.size ? null : await session.kept<ChatPerson[]>('chat:people');
    if (r.ok) void session.keep('chat:people', r.data.people);
    if (me !== now) return;
    if (list) known = new Map(list.map((p) => [p.userId, p]));
    if (r.ok) loadedAt = Date.now();
    listeners.forEach((l) => l());
  })().finally(() => {
    loading = null;
  });
  return loading;
}

export function canChat(userId: string | null | undefined): boolean {
  return !!userId && userId !== me && known.has(userId);
}
export function chatPeople(): ChatPerson[] {
  return [...known.values()];
}
export function chatPerson(userId: string): ChatPerson | null {
  return known.get(userId) ?? null;
}
export function onChatPeople(l: () => void): () => void {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function useCanChat(session: AppSession, userId: string | null | undefined): boolean {
  const [can, setCan] = useState(() => canChat(userId));
  useEffect(() => {
    const look = () => setCan(canChat(userId));
    look();
    const off = onChatPeople(look);
    void loadChatPeople(session).then(look);
    return off;
  }, [session, userId]);
  return can;
}

type Listener = (r: ChatRequest) => void;
let host: Listener | null = null;
let waiting: ChatRequest | null = null;
let now: ChatRequest | null = null;
const requestListeners = new Set<() => void>();

/** Opens YuhChat with one person. Asked before the app is ready, it opens as soon as it is. */
export function openChat(r: ChatRequest): void {
  now = r;
  requestListeners.forEach((l) => l());
  if (host) host(r);
  else waiting = r;
}
/** The chat being asked for: read by the chat screen. */
export function chatRequest(): ChatRequest | null {
  return now;
}
export function clearChatRequest(): void {
  now = null;
}
export function onChatChanged(l: () => void): () => void {
  requestListeners.add(l);
  return () => {
    requestListeners.delete(l);
  };
}
/** Listened to once, by the app's shell (ChatHost). */
export function onChatRequest(l: Listener): () => void {
  host = l;
  if (waiting) {
    const r = waiting;
    waiting = null;
    l(r);
  }
  return () => {
    if (host === l) host = null;
  };
}
