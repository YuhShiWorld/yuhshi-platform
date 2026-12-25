/**
 * Signing in within the 30 days before an account is deleted is coming back (registers/leave.v1.json; owner approved,
 * 2026-12-23): the app says so to YuhShi by itself, once, and tells the person everything is back.
 */
import { useEffect, useState } from 'react';
import { Button, Text } from '@yuhshi/ui';
import { useApp } from '../context';
import { usePopUp } from '../popups';
import { AppSheet } from './AppSheet';

export function LeaveHost() {
  const { w, session, snap } = useApp();
  const [back, setBack] = useState(false);
  const me = snap.status === 'signed-in' ? (snap.me?.userId ?? null) : null;
  const online = snap.connection !== 'offline';
  useEffect(() => {
    if (!me || !online) return;
    void session.api.post<{ back: boolean }>('/v1/me/leaving/back').then((r) => {
      if (!r.ok || !r.data.back) return;
      setBack(true);
      void session.refreshMe();
    });
  }, [session, me, online]);
  const mine = usePopUp('welcome-back', back);
  return (
    <AppSheet open={mine} title={w.t('leave.welcome')} onClose={() => setBack(false)} footer={<Button fullWidth label={w.t('leave.welcomeOk')} onPress={() => setBack(false)} testID="leave-welcome-ok" />} testID="leave-welcome">
      <Text variant="body.primary">{w.t('leave.welcomeBody')}</Text>
    </AppSheet>
  );
}
