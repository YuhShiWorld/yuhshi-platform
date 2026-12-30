/**
 * A YuhGo or G-YuhGo coming in (owner 2026-12-08, 2026-12-16 and 2026-12-25; registers/calls.v1.json incoming). While
 * the app is open, signed in and online, it asks every few seconds who rings; only people who keep up with you (both
 * ways) can. It comes as a banner over the page in use, also while another call is on, and opens to the full screen.
 * The app holds every answered call here, so it goes on over any screen. A call you started yourself is shown where
 * you started it.
 */
import { part } from '../part';
import { endHeldGroup, endHeldHop, endHeldRoom, holdGroup, useHeldGroup, useHeldHop, useHeldRoom } from './held';
import { isRoom, useAnswer } from './answer';
import { waitsInApp } from './here';
import { NotInAppSheet } from './NotInApp';
import { leaveLock, onPhone, PHONE_SHOWS, phoneCall, phoneQuiet, phoneStop, usePhoneNow } from './phone';
import { GoodbyeCard, useGoodbye } from './Goodbye';
import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Platform, View } from 'react-native';
import { calls as CALLS, laterNow, weakToAnswer, type CallAbout, type Later } from '@yuhshi/registers/calls';
import { promptMs, space } from '@yuhshi/tokens';
import { Button, MenuGroup, Row, Text } from '@yuhshi/ui';
import { useApp } from '../context';
import { sendChat } from '../chat-store';
import { startSafety } from './keep-safety';
import { AppSheet } from '../components/AppSheet';
import { languageName, type HopCallView } from '../components/HopChoices';
import type { RoomView } from './GroupStage';
import type { Navigate } from '../screens/Shell';
import { useBusy, usePopUp } from '../popups';
import { buzzPattern } from '../haptics';
import { onCame } from '../push';
import { ringFor, stopTone } from '../tones/play';
import { soundsOn } from '../tones/ring-prefs';
import { BannerFrame, Glow, IncomingBanner, type Coming } from './IncomingParts';
import { showOver, useCallOn } from './over';
import { OverPage } from './over-page';
// The call screen loads only when a call is answered, never with the app's first screen.
const CallStage = part('Now.CallStage', () => import('../screens/Now').then((m) => m.CallStage));
const GroupStage = part('GroupStage.GroupStage', () => import('./GroupStage').then((m) => m.GroupStage));
const EventStage = part('EventStage.EventStage', () => import('./EventStage').then((m) => m.EventStage));
const IncomingFull = part('IncomingFull.IncomingFull', () => import('./IncomingFull').then((m) => m.IncomingFull));

declare module '../settings' {
  interface Prefs {
    /** Easier to notice (device only): the caller's name said by the device, and a slow light round the screen. */
    callSay?: boolean;
    callGlow?: boolean;
  }
}
/** A group call ringing for you: who is calling and how many others are in it. */
type Invite = { roomId: string; host: { userId: string; username: string | null; displayName: string | null; country: string | null; languages?: string[] } | null; others: number; about?: CallAbout | null };
type Rings = { call: HopCallView | null; invite?: Invite | null; moving?: HopCallView | null; movingRoom?: { roomId: string } | null };
/** The camera and microphone as they were on the other device. */
type As = { camera: boolean; mic: boolean };

const visible = () => Platform.OS !== 'web' || typeof document === 'undefined' || document.visibilityState !== 'hidden';
const zone = () => new Intl.DateTimeFormat().resolvedOptions().timeZone;
const line = () => (globalThis.navigator as { connection?: { effectiveType?: string; saveData?: boolean } } | undefined)?.connection;
const canSay = () => Platform.OS === 'web' && typeof speechSynthesis !== 'undefined';

export function IncomingCalls({ nav }: { nav?: Navigate } = {}) {
  const { w, session, snap, platform, prefs } = useApp();
  const [ringing, setRinging] = useState<HopCallView | null>(null);
  const [invite, setInvite] = useState<Invite | null>(null);
  const [moving, setMoving] = useState<{ id: string; other: HopCallView['other'] | null } | null>(null);
  const [call, setCall] = useState<{ view: HopCallView; camera: boolean; mic?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [full, setFull] = useState(false);
  const [quiet, setQuiet] = useState<string | null>(null);
  const [notHere, setNotHere] = useState<string | null>(null);
  const [reply, setReply] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const [weak, setWeak] = useState(false);
  const trips = useRef<number[]>([]);
  // Already answered, declined or let go here: an answer from the server that is still on its way brings none back.
  const done = useRef(new Set<string>());
  const hop = useHeldHop();
  const heldRoom = useHeldRoom();
  // Every G-YuhGo on now, answered here or started in ＋, is held by the app (rule 63).
  const room = useHeldGroup();
  const on = useCallOn();
  // The ring a phone gives by itself, also locked (phone.ts); in a browser there is none.
  const phone = usePhoneNow();
  const look = useRef<() => void>(() => undefined);

  useEffect(() => {
    if (snap.status !== 'signed-in' || snap.connection === 'offline') return;
    let live = true;
    const check = async () => {
      if (!visible()) return;
      const from = Date.now();
      const r = await session.api.get<Rings>('/v1/go/ringing');
      if (!live || !r.ok) return;
      const c = r.data.call && !done.current.has(r.data.call.id) ? r.data.call : null;
      const i = !c && r.data.invite && !done.current.has(r.data.invite.roomId) ? r.data.invite : null;
      trips.current = c || i ? [...trips.current, Date.now() - from].slice(-4) : [];
      setWeak((was) => (c || i ? was || weakToAnswer({ type: line()?.effectiveType, trips: trips.current }) : false));
      setRinging(c);
      setInvite(i);
      setMoving(r.data.moving ? { id: r.data.moving.id, other: r.data.moving.other } : r.data.movingRoom ? { id: r.data.movingRoom.roomId, other: null } : null);
    };
    look.current = () => void check();
    void check();
    const t = setInterval(() => void check(), CALLS.yuhgo.incomingCheckMs);
    const off = onCame(() => void check());
    return () => {
      live = false;
      clearInterval(t);
      off();
    };
  }, [session, snap.status, snap.connection]);

  // A report made with no connection, also before YuhShi was closed, goes as soon as it can.
  useEffect(() => {
    if (snap.status === 'signed-in' && snap.connection !== 'offline') void startSafety(session);
  }, [session, snap.status, snap.connection]);

  const tell = useCallback((words: string) => {
    setSaid(words);
    AccessibilityInfo.announceForAccessibility(words);
  }, []);
  useEffect(() => {
    if (!said) return;
    const t = setTimeout(() => setSaid(null), promptMs * 2);
    return () => clearTimeout(t);
  }, [said]);

  const goodbye = useGoodbye(tell);
  const seen = (p: { userId: string; username: string | null; displayName: string | null; country: string | null } | null | undefined) => (p ? [{ userId: p.userId, username: p.username, displayName: p.displayName, country: p.country }] : []);

  const last = useRef(on);
  last.current = on;
  const answerNow = useCallback(async (id: string, camera: boolean) => {
    setBusy(true);
    done.current.add(id);
    phoneStop(id);
    // One call at a time: the one that is on is left first, as the button says.
    if (last.current) await last.current.end();
    const r = await session.api.post<{ call?: HopCallView; room?: RoomView }>(isRoom(id) ? `/v1/go/rooms/${id}/join` : `/v1/now/calls/${id}/answer`);
    setBusy(false);
    setFull(false);
    setRinging(null);
    setInvite(null);
    if (r.ok && r.data.call) setCall({ view: r.data.call, camera });
    else if (r.ok && r.data.room) holdGroup({ room: r.data.room, onDone: () => undefined, camera });
    else {
      // Answered on another device, over, or no connection: said, never a blank screen.
      if (!r.ok && r.kind === 'offline') done.current.delete(id);
      phoneCall(false);
      tell(w.t(!r.ok && r.status === 409 ? 'ring.over' : 'ring.failed'));
    }
  }, [session, tell, w]);

  // Answer was pressed on the alert: answered at once, without asking again here.
  const byAlert = useCallback((id: string) => {
    if (last.current === null) void answerNow(id, true);
  }, [answerNow]);
  useAnswer(byAlert);
  const signedIn = snap.status === 'signed-in';
  // What was pressed on the phone's own call notice or screen. Answer there ends the call that is on, as it says.
  useEffect(() => (signedIn ? onPhone({
    ring: () => look.current(),
    answer: (id) => void answerNow(id, true),
    declined: (id) => {
      done.current.add(id);
      setRinging((c) => (c?.id === id ? null : c));
      setInvite((i) => (i?.roomId === id ? null : i));
    },
    quiet: setQuiet,
    end: () => void last.current?.end(),
  }) : undefined), [signedIn, answerNow]);
  // The phone knows a call is on, so it goes on with the screen off; and gives its lock screen back when there is none.
  const calling = on !== null;
  const was = useRef(false);
  useEffect(() => {
    if (calling !== was.current) phoneCall(calling);
    was.current = calling;
  }, [calling]);
  const idle = !calling && !busy && call === null && room === null && phone.ringing === null;
  useEffect(() => {
    if (!idle) return;
    // A moment for the next thing to come: an answer on its way, or a call that is only changing hands.
    const t = setTimeout(leaveLock, promptMs);
    return () => clearTimeout(t);
  }, [idle, phone.locked]);
  useEffect(() => {
    if (!signedIn) return;
    const id = platform.location.takeQuery('answer');
    if (id && /^[a-z]+_[A-Za-z0-9]+$/.test(id)) byAlert(id);
  }, [signedIn, platform, byAlert]);

  const id = ringing?.id ?? invite?.roomId ?? null;
  const other = invite ? invite.host : ringing?.other;
  const name = other?.displayName ?? (other?.username ? `@${other.username}` : w.t('video.someone'));
  const rings = id !== null;
  const goesOn = !rings && on === null && moving !== null && moving.id !== notHere ? moving : null;
  const mine = usePopUp('call', rings || goesOn !== null);
  useBusy('call', call !== null || room !== null || hop !== null || heldRoom !== null);
  const isQuiet = quiet === id;
  // Once the phone rang for it, YuhShi never starts a ring of its own, also not in the moment it is being answered.
  const byPhone = useRef<string | null>(null);
  if (phone.ringing) byPhone.current = phone.ringing;
  const phoneRings = id !== null && byPhone.current === id;
  // It rings with what the person chose for calls, or for this person, until it is answered, declined or over.
  const me = snap.me?.userId ?? '';
  const from = other?.userId ?? null;
  const inCall = on !== null;
  useEffect(() => {
    // In a call, the ring would be heard by the other person: the banner and a short buzz say it.
    if (!rings || isQuiet || phoneRings) return;
    if (inCall) return buzzPattern([200]);
    void ringFor(me, 'calls', { onScreen: true, sounds: soundsOn(), from });
    return stopTone;
  }, [rings, me, from, isQuiet, inCall, phoneRings]);
  // Easier to notice: this device's own voice says who it is.
  const says = rings && !isQuiet && !inCall && prefs.callSay === true;
  useEffect(() => {
    if (!says || !canSay()) return;
    const u = new SpeechSynthesisUtterance(w.t('ring.said', { name }));
    u.lang = w.lang;
    speechSynthesis.speak(u);
    return () => speechSynthesis.cancel();
  }, [says, name, w]);
  // The call that was open is over, or another one rings now.
  useEffect(() => {
    setFull(false);
    setReply(false);
  }, [id]);

  const decline = async (how: { later?: Later; words?: string } = {}) => {
    if (!id) return;
    setBusy(true);
    done.current.add(id);
    phoneStop(id);
    const r = await session.api.post(isRoom(id) ? `/v1/go/rooms/${id}/decline` : `/v1/now/calls/${id}/decline`, how.later ? { later: how.later, zone: zone() } : how.words ? { wrote: true } : {});
    setBusy(false);
    if (how.words && other) sendChat(session, other.userId, { words: how.words });
    if (how.words) tell(w.t('ring.wrote', { name }));
    else if (how.later) tell(w.t(r.ok ? 'ring.reminded' : 'ring.failed', { name }));
    setReply(false);
    setFull(false);
    setRinging(null);
    setInvite(null);
  };
  const take = async (id: string) => {
    setBusy(true);
    const r = await session.api.post<{ call?: HopCallView; room?: RoomView; as?: As }>(isRoom(id) ? `/v1/go/rooms/${id}/take` : `/v1/now/calls/${id}/take`);
    setBusy(false);
    setMoving(null);
    const as = (r.ok && r.data.as) || { camera: true, mic: true };
    if (r.ok && r.data.call) setCall({ view: r.data.call, ...as });
    else if (r.ok && r.data.room) holdGroup({ room: r.data.room, onDone: () => undefined, ...as });
    else tell(w.t('ring.failed'));
  };

  const coming: Coming | null = id ? {
    id, group: invite !== null, name, userId: from, username: other?.username ?? null, country: other?.country ?? null,
    languages: (other?.languages ?? []).slice(0, 3).map((l) => languageName(l, w.lang)).join(w.lang === 'ar' ? '، ' : ', '),
    line: invite ? w.tn('group.incomingLine', invite.others) : null,
    about: (invite ? invite.about : ringing?.about) ?? null, weak, quiet: isQuiet, ends: inCall,
  } : null;
  const doing = { onAnswer: (camera: boolean) => void (id && answerNow(id, camera)), onDecline: () => void decline(), onReply: () => setReply(true), onQuiet: () => { setQuiet(id); if (phoneRings) phoneQuiet(); }, busy };
  const movingWords = goesOn && isRoom(goesOn.id) ? w.t('ring.movingGroup') : w.t('ring.moving', { name: goesOn?.other?.displayName ?? w.t('video.someone') });
  // The iPhone shows it on its own screen; over a locked phone it is always the whole screen, answered with a swipe.
  const shows = mine && coming !== null && !(PHONE_SHOWS && phoneRings);
  const over = shows && coming && !full && !reply && !phone.locked ? (
    <IncomingBanner key={coming.id} c={coming} d={doing} inCall={on?.slot === true} onFull={() => setFull(true)} />
  ) : mine && goesOn ? (
    <BannerFrame inCall={false} label={movingWords} testID="go-moving" foot={(
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        <Button size="sm" icon="call" label={w.t('ring.here')} loading={busy} onPress={() => void take(goesOn.id)} testID="go-here" />
        <Button size="sm" variant="secondary" label={w.t('ring.notHere')} onPress={() => setNotHere(goesOn.id)} testID="go-not-here" />
      </View>
    )}>
      <View style={{ gap: space.xxs }}>
        <Text variant="heading.card">{movingWords}</Text>
        <Text variant="body.secondary" tone="secondary">{w.t('ring.movingLine')}</Text>
      </View>
    </BannerFrame>
  ) : said ? (
    <BannerFrame inCall={on?.slot === true} label={said} testID="go-said"><Text variant="body.primary" align="center">{said}</Text></BannerFrame>
  ) : null;
  // A stage that covers the app draws it inside its own window.
  const slot = on?.slot === true;
  useEffect(() => {
    showOver(slot ? over : null);
  });
  useEffect(() => () => showOver(null), []);

  return (
    <>
      {slot || !over ? null : (
        <OverPage>
          {shows && prefs.callGlow && !isQuiet ? <Glow /> : null}
          {over}
        </OverPage>
      )}
      {shows && coming && (full || phone.locked) && !reply ? (
        <Suspense fallback={null}>
          <IncomingFull c={coming} d={doing} glow={prefs.callGlow === true && !isQuiet} {...(phone.locked ? { locked: true, names: phone.named } : { onSmall: () => setFull(false) })} />
        </Suspense>
      ) : null}
      <AppSheet open={mine && coming !== null && reply} title={w.t('ring.replyTitle', { name })} onClose={() => setReply(false)} testID="go-reply-sheet">
        <View style={{ gap: space.md }}>
          <Text variant="body.secondary" tone="secondary">{w.t('ring.replyLine')}</Text>
          {invite ? null : (
            <View style={{ gap: space.sm }}>
              <Text variant="label.control">{w.t('ring.back')}</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                {laterNow(zone(), new Date()).map((l) => <Button key={l} size="sm" variant="secondary" icon="timer" label={w.t(`ring.later.${l}`)} disabled={busy} onPress={() => void decline({ later: l })} testID={`go-later-${l}`} />)}
              </View>
            </View>
          )}
          <Text variant="label.control">{w.t('ring.write')}</Text>
          <MenuGroup>
            {(['cant', 'soon'] as const).map((l) => <Row key={l} icon="send" title={w.t(`ring.line.${l}`)} action onPress={() => void decline({ words: w.t(`ring.line.${l}`) })} testID={`go-line-${l}`} />)}
          </MenuGroup>
        </View>
      </AppSheet>
      <GoodbyeCard card={goodbye.card} onClose={goodbye.close} />
      {call ? (
        <Suspense fallback={null}>
          <CallStage key={call.view.id} call={call.view} camera={call.camera} mic={call.mic !== false} plus={false} onDone={(how) => { setCall(null); if (how === 'moved') tell(w.t('go.movedAway')); void goodbye.after(call.view.id, how, seen(call.view.other)); }} />
        </Suspense>
      ) : null}
      {/* The YuhEvent or YuhSpace room on now, held here the same way. */}
      {heldRoom && waitsInApp('room') ? <NotInAppSheet onClose={() => endHeldRoom('left')} /> : heldRoom ? (
        <Suspense fallback={null}>
          <EventStage key={`${heldRoom.base ?? ''}${heldRoom.eventId}`} eventId={heldRoom.eventId} title={heldRoom.title} {...(heldRoom.base ? { base: heldRoom.base } : {})} {...(heldRoom.kind ? { kind: heldRoom.kind } : {})} onDone={endHeldRoom} />
        </Suspense>
      ) : null}
      {/* The YuhHop on now, held here so it outlives its screen (rule "floating-player"). */}
      {hop ? (
        <Suspense fallback={null}>
          <CallStage key={hop.call.id} call={hop.call} plus={hop.plus} onDone={(how) => { endHeldHop(how); void goodbye.after(hop.call.id, how, seen(hop.call.other)); }} />
        </Suspense>
      ) : null}
      {room ? (
        <Suspense fallback={null}>
          <GroupStage key={room.room.id} room={room.room} onDone={(how) => { endHeldGroup(how); if (how === 'moved') tell(w.t('go.movedAway')); void goodbye.after(room.room.id, how, room.room.people.filter((p) => !p.isYou).flatMap(seen)); }} {...(room.camera === false ? { camera: false } : {})} {...(room.mic === false ? { mic: false } : {})} {...(nav ? { nav } : {})} />
        </Suspense>
      ) : null}
    </>
  );
}
