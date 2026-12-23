/** Listens for `openChat` and sends what still waits; kept apart from the chat screens so the app's start stays light. */
import { useEffect } from 'react';
import { useApp } from '../context';
import { onAssist } from '../assist';
import { onChatRequest } from '../chat';
import { loadOutgoing, sendWaiting } from '../chat-store';
import type { Navigate } from '../screens/Shell';

/** Mounted once with the app: `openChat` from anywhere opens the chat, and messages still waiting go by themselves. */
export function ChatHost({ nav }: { nav: Navigate }) {
  const { session, snap } = useApp();
  const me = snap.status === 'signed-in' ? (snap.me?.userId ?? null) : null;
  useEffect(() => onChatRequest(() => nav.open('keepups.chat.with')), [nav]);
  useEffect(() => onAssist(() => nav.open('profile.assist')), [nav]);
  useEffect(() => {
    if (me) void loadOutgoing(session);
  }, [session, me]);
  useEffect(() => {
    if (me && snap.connection !== 'offline') void sendWaiting(session);
  }, [session, me, snap.connection]);
  return null;
}
