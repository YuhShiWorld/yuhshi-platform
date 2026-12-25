/**
 * A YuhGo or G-YuhGo coming in (owner 2026-12-08 and 2026-12-16, MVP2; registers/calls.v1.json). While the app is open,
 * signed in and online, it asks every few seconds whether someone who keeps up with you (both ways) is ringing; only
 * they can. The person answers or declines in one sheet; Answer opens the call. A call you started yourself is shown
 * where you started it.
 */
import { endHeldGroup, endHeldHop, endHeldRoom, holdGroup, useHeldGroup, useHeldHop, useHeldRoom } from './held';
import { isRoom, useAnswer } from './answer';
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Platform, View } from 'react-native';
import { calls as CALLS } from '@yuhshi/registers/calls';
import { space } from '@yuhshi/tokens';
import { Button, Flag, Text } from '@yuhshi/ui';
import { useApp } from '../context';
import { startSafety } from './keep-safety';
import { AppSheet } from '../components/AppSheet';
import type { HopCallView } from '../components/HopChoices';
import type { RoomView } from './GroupStage';
import type { Navigate } from '../screens/Shell';
import { useBusy, usePopUp } from '../popups';
import { ringFor, stopTone } from '../tones/play';
import { soundsOn } from '../tones/ring-prefs';
// The call screen loads only when a call is answered, never with the app's first screen.
const CallStage = lazy(() => import('../screens/Now').then((m) => ({ default: m.CallStage })));
const GroupStage = lazy(() => import('./GroupStage').then((m) => ({ default: m.GroupStage })));
const EventStage = lazy(() => import('./EventStage').then((m) => ({ default: m.EventStage })));

/** A group call ringing for you: who is calling and how many others are in it. */
type Invite = { roomId: string; host: { userId: string; username: string | null; displayName: string | null; country: string | null } | null; others: number };

const visible = () => Platform.OS !== 'web' || typeof document === 'undefined' || document.visibilityState !== 'hidden';

export function IncomingCalls({ nav }: { nav?: Navigate } = {}) {
  const { w, session, snap, platform } = useApp();
  const [ringing, setRinging] = useState<HopCallView | null>(null);
  const [invite, setInvite] = useState<Invite | null>(null);
  const [call, setCall] = useState<HopCallView | null>(null);
  const [busy, setBusy] = useState<'answer' | 'decline' | null>(null);
  const hop = useHeldHop();
  const heldRoom = useHeldRoom();
  // Every G-YuhGo on now, answered here or started in ＋, is held by the app (rule 63).
  const room = useHeldGroup();
  const inCall = useRef(false);
  inCall.current = call !== null || room !== null;

  useEffect(() => {
    if (snap.status !== 'signed-in' || snap.connection === 'offline') return;
    let live = true;
    const check = async () => {
      if (inCall.current || !visible()) return;
      const r = await session.api.get<{ call: HopCallView | null; invite?: Invite | null }>('/v1/now/call');
      if (!live || !r.ok) return;
      const c = r.data.call;
      setRinging(c && c.kind === 'go' && c.ringing && !c.youCalled ? c : null);
      setInvite(c ? null : (r.data.invite ?? null));
    };
    void check();
    const t = setInterval(() => void check(), CALLS.yuhgo.incomingCheckMs);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [session, snap.status, snap.connection]);

  // A report made with no connection, also before YuhShi was closed, goes as soon as it can.
  useEffect(() => {
    if (snap.status === 'signed-in' && snap.connection !== 'offline') void startSafety(session);
  }, [session, snap.status, snap.connection]);

  // Answer was pressed on the alert: answered at once, without asking again here.
  const byAlert = useCallback((id: string) => {
    if (inCall.current) return;
    void session.api.post<{ call?: HopCallView; room?: RoomView }>(isRoom(id) ? `/v1/go/rooms/${id}/join` : `/v1/now/calls/${id}/answer`).then((r) => {
      if (!r.ok) return;
      setRinging(null);
      setInvite(null);
      if (r.data.call) setCall(r.data.call);
      if (r.data.room) holdGroup({ room: r.data.room, onDone: () => undefined });
    });
  }, [session]);
  useAnswer(byAlert);
  const signedIn = snap.status === 'signed-in';
  useEffect(() => {
    if (!signedIn) return;
    const id = platform.location.takeQuery('answer');
    if (id && /^[a-z]+_[A-Za-z0-9]+$/.test(id)) byAlert(id);
  }, [signedIn, platform, byAlert]);

  const rings = (ringing !== null || invite !== null) && call === null && room === null;
  const mine = usePopUp('call', rings);
  useBusy('call', call !== null || room !== null || hop !== null || heldRoom !== null);
  // It rings with what the person chose for calls, until it is answered, declined or over.
  const me = snap.me?.userId ?? '';
  useEffect(() => {
    if (!rings) return;
    void ringFor(me, 'calls', { onScreen: true, sounds: soundsOn() });
    return stopTone;
  }, [rings, me]);

  const answer = async (yes: boolean) => {
    if (invite) return answerRoom(yes);
    if (!ringing) return;
    setBusy(yes ? 'answer' : 'decline');
    const r = await session.api.post<{ call?: HopCallView }>(`/v1/now/calls/${ringing.id}/${yes ? 'answer' : 'decline'}`);
    setBusy(null);
    setRinging(null);
    if (yes && r.ok && r.data.call) setCall(r.data.call);
  };

  const answerRoom = async (yes: boolean) => {
    if (!invite) return;
    setBusy(yes ? 'answer' : 'decline');
    const r = await session.api.post<{ room?: RoomView }>(`/v1/go/rooms/${invite.roomId}/${yes ? 'join' : 'decline'}`);
    setBusy(null);
    setInvite(null);
    if (yes && r.ok && r.data.room) holdGroup({ room: r.data.room, onDone: () => undefined });
  };

  const other = invite ? invite.host : ringing?.other;
  const name = other?.displayName ?? (other?.username ? `@${other.username}` : w.t('video.someone'));
  return (
    <>
      <AppSheet open={mine} title={w.t(invite ? 'group.incoming' : 'go.incoming', { name })} onClose={() => void answer(false)} testID="go-incoming">
        <View style={{ gap: space.md }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
            {other?.country ? <Flag code={other.country} size={24} /> : null}
            <Text variant="body.secondary" tone="secondary" style={{ flexShrink: 1 }}>{invite ? w.tn('group.incomingLine', invite.others) : w.t('go.incomingLine')}</Text>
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
      {/* The YuhEvent or YuhSpace room on now, held here the same way. */}
      {heldRoom ? (
        <Suspense fallback={null}>
          <EventStage key={`${heldRoom.base ?? ''}${heldRoom.eventId}`} eventId={heldRoom.eventId} title={heldRoom.title} {...(heldRoom.base ? { base: heldRoom.base } : {})} {...(heldRoom.kind ? { kind: heldRoom.kind } : {})} onDone={endHeldRoom} />
        </Suspense>
      ) : null}
      {/* The YuhHop on now, held here so it outlives its screen (rule "floating-player"). */}
      {hop ? (
        <Suspense fallback={null}>
          <CallStage key={hop.call.id} call={hop.call} plus={hop.plus} onDone={endHeldHop} />
        </Suspense>
      ) : null}
      {room ? (
        <Suspense fallback={null}>
          <GroupStage key={room.room.id} room={room.room} onDone={endHeldGroup} {...(nav ? { nav } : {})} />
        </Suspense>
      ) : null}
    </>
  );
}
