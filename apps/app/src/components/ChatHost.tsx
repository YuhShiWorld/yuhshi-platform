/** Listens for `openChat` and sends what still waits; kept apart from the chat screens so the app's start stays light. */
import { useEffect } from 'react';
import { useApp } from '../context';
import { onAssist } from '../assist';
import { onChatRequest } from '../chat';
import { chat as C } from '@yuhshi/registers/chat';
import { lookingNow, onLook, tellReceived } from '../chat-signs';
import { PushHost } from './PushHost';
import { PermissionsHost } from './PermissionsHost';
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
  // Messages reach this phone while the app is open: their writers see Received.
  useEffect(() => {
    if (!me || snap.connection === 'offline') return;
    const tell = () => lookingNow() && tellReceived(session);
    tell();
    const off = onLook(tell);
    const t = setInterval(tell, C.refreshSeconds.list * 1000);
    return () => {
      off();
      clearInterval(t);
    };
  }, [session, me, snap.connection]);
  return (
    <>
      <PushHost nav={nav} />
      <PermissionsHost />
    </>
  );
}
