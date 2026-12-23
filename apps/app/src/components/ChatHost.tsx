/** Listens for `openChat` and sends what still waits; kept apart from the chat screens so the app's start stays light. */
import { useEffect, useState } from 'react';
import { Button, Text } from '@yuhshi/ui';
import { useApp } from '../context';
import { AppSheet } from './AppSheet';
import { onAssist } from '../assist';
import { onChatRequest } from '../chat';
import { chat as C } from '@yuhshi/registers/chat';
import { lookingNow, onLook, tellReceived } from '../chat-signs';
import { loadOutgoing, sendWaiting } from '../chat-store';
import type { Navigate } from '../screens/Shell';

/** Mounted once with the app: `openChat` from anywhere opens the chat, and messages still waiting go by themselves. */
export function ChatHost({ nav }: { nav: Navigate }) {
  const { w, session, snap } = useApp();
  const [back, setBack] = useState(false);
  const me = snap.status === 'signed-in' ? (snap.me?.userId ?? null) : null;
  useEffect(() => onChatRequest(() => nav.open('keepups.chat.with')), [nav]);
  useEffect(() => onAssist(() => nav.open('profile.assist')), [nav]);
  // Signing in within the 30 days before an account is deleted is coming back (registers/leave.v1.json).
  const online = snap.connection !== 'offline';
  useEffect(() => {
    if (!me || !online) return;
    void session.api.post<{ back: boolean }>('/v1/me/leaving/back').then((r) => {
      if (!r.ok || !r.data.back) return;
      setBack(true);
      void session.refreshMe();
    });
  }, [session, me, online]);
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
    <AppSheet open={back} title={w.t('leave.welcome')} onClose={() => setBack(false)} footer={<Button fullWidth label={w.t('leave.welcomeOk')} onPress={() => setBack(false)} testID="leave-welcome-ok" />} testID="leave-welcome">
      <Text variant="body.primary">{w.t('leave.welcomeBody')}</Text>
    </AppSheet>
  );
}
