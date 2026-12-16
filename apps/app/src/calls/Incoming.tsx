/**
 * A YuhGo coming in (owner 2026-12-08, MVP2; registers/calls.v1.json). While the app is open, signed in and online,
 * it asks every few seconds whether someone who keeps up with you (both ways) is ringing; only they can. The person
 * answers or declines in one sheet; Answer opens the call. A call you started yourself is shown where you started it.
 */
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Platform, View } from 'react-native';
import { calls as CALLS } from '@yuhshi/registers/calls';
import { space } from '@yuhshi/tokens';
import { Button, Flag, Text } from '@yuhshi/ui';
import { useApp } from '../context';
import { AppSheet } from '../components/AppSheet';
import type { HopCallView } from '../components/HopChoices';
// The call screen loads only when a call is answered, never with the app's first screen.
const CallStage = lazy(() => import('../screens/Now').then((m) => ({ default: m.CallStage })));

const visible = () => Platform.OS !== 'web' || typeof document === 'undefined' || document.visibilityState !== 'hidden';

export function IncomingCalls() {
  const { w, session, snap } = useApp();
  const [ringing, setRinging] = useState<HopCallView | null>(null);
  const [call, setCall] = useState<HopCallView | null>(null);
  const [busy, setBusy] = useState<'answer' | 'decline' | null>(null);
  const inCall = useRef(false);
  inCall.current = call !== null;

  useEffect(() => {
    if (snap.status !== 'signed-in' || snap.connection === 'offline') return;
    let live = true;
    const check = async () => {
      if (inCall.current || !visible()) return;
      const r = await session.api.get<{ call: HopCallView | null }>('/v1/now/call');
      if (!live || !r.ok) return;
      const c = r.data.call;
      setRinging(c && c.kind === 'go' && c.ringing && !c.youCalled ? c : null);
    };
    void check();
    const t = setInterval(() => void check(), CALLS.yuhgo.incomingCheckMs);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [session, snap.status, snap.connection]);

  const answer = async (yes: boolean) => {
    if (!ringing) return;
    setBusy(yes ? 'answer' : 'decline');
    const r = await session.api.post<{ call?: HopCallView }>(`/v1/now/calls/${ringing.id}/${yes ? 'answer' : 'decline'}`);
    setBusy(null);
    setRinging(null);
    if (yes && r.ok && r.data.call) setCall(r.data.call);
  };

  const other = ringing?.other;
  const name = other?.displayName ?? (other?.username ? `@${other.username}` : w.t('video.someone'));
  return (
    <>
      <AppSheet open={ringing !== null && call === null} title={w.t('go.incoming', { name })} onClose={() => void answer(false)} testID="go-incoming">
        <View style={{ gap: space.md }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
            {other?.country ? <Flag code={other.country} size={24} /> : null}
            <Text variant="body.secondary" tone="secondary" style={{ flexShrink: 1 }}>{w.t('go.incomingLine')}</Text>
          </View>
          {/* A form's main button keeps its fill (rule 30): Answer filled, Decline beside it. */}
          <Button fullWidth icon="video" label={w.t('go.answer')} loading={busy === 'answer'} disabled={busy !== null} onPress={() => void answer(true)} testID="go-answer" />
          <Button fullWidth variant="secondary" icon="close" label={w.t('go.decline')} loading={busy === 'decline'} disabled={busy !== null} onPress={() => void answer(false)} testID="go-decline" />
        </View>
      </AppSheet>
      {call ? (
        <Suspense fallback={null}>
          <CallStage call={call} plus={false} onDone={() => setCall(null)} />
        </Suspense>
      ) : null}
    </>
  );
}
