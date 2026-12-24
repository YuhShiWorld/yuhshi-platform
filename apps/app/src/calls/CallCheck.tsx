/**
 * YuhCheck in a call (MVP2 6.6, owner 2026-12-16; registers/calls.v1.json): the timing, the pill and what each
 * choice does. Every call screen (YuhHop, YuhGo, G-YuhGo) and, for the host only, YuhPub, YuhEvents rooms and
 * YuhSpace rooms (owner, 2026-12-23) places <CallCheck> between its top bar and its bottom tools on phones, and at
 * the top middle on tablets and computers, so it never covers Leave, Mute, Camera, Mic, Block, Report or captions,
 * and handles the choices that end or pause the call itself. Keep going, Change topic and Try a game are handled here.
 * Answers never leave this phone (registers/calls.v1.json private): nothing here is sent or kept.
 */
import { useEffect, useMemo, useState } from 'react';
import { AppState, Platform, View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { answerSeconds, calls as CALLS, checkpointMinutes, checkWaits, choicesFor, dueCheckpoint, nextCard, type CallKind, type CheckChoice } from '@yuhshi/registers/calls';
import { cinemaFor, parts, space } from '@yuhshi/tokens';
import { CheckInPill, Icon, PassThroughPill, Text, useScreenReader } from '@yuhshi/ui';
import { useApp } from '../context';
import { usePermissionCard } from '../permission-card';
import { PREVIEW } from '../settings';

/** In the preview, call time runs this many times faster, so the check-ins can be seen without waiting minutes. */
export const PREVIEW_SPEED = 20;

/** Choices whose feature is built (the others stay hidden until they are: registers/calls.v1.json needs). */
const BUILT = new Set<string>();

/** Seconds into the call, ticking once a second from `since` (the moment the call began on this phone). */
export function useCallSeconds(since: number | null): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (since === null) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [since]);
  if (since === null) return 0;
  return Math.max(0, ((now - since) / 1000) * (PREVIEW ? PREVIEW_SPEED : 1));
}

type Card = { kind: 'topic' | 'game'; id: string };

/**
 * The check-ins already handled in each call on this phone, so a call that went small (the floating player) and came
 * back never asks an answered one again. Kept in memory only, never stored or sent (registers/calls.v1.json private).
 */
const handledIn = new Map<string, ReadonlySet<number>>();

/** How often a choice that needs the server (Wrap up for everyone) is tried again while there is no connection. */
export const RETRY_MS = 5000;

/**
 * Sends a check-in choice that needs the server (Wrap up for everyone) and, with no connection, keeps it and tries
 * again every RETRY_MS until it goes through or the call is over (`alive`), saying "Waiting for connection" meanwhile
 * (`waiting`). Other answers never leave the phone.
 */
export function sendWhenBack<T>(send: () => Promise<{ ok: true; data: T } | { ok: false; kind: string }>, o: { waiting: (on: boolean) => void; alive: () => boolean; done?: (data: T) => void; wait?: (ms: number) => Promise<void> }): Promise<void> {
  const wait = o.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const go = async (): Promise<void> => {
    if (!o.alive()) return;
    const r = await send();
    if (r.ok) {
      o.waiting(false);
      o.done?.(r.data);
      return;
    }
    if (r.kind !== 'offline') return o.waiting(false);
    o.waiting(true);
    await wait(RETRY_MS);
    return go();
  };
  return go();
}

/** Whether YuhShi is in front: in the background (or a hidden browser tab) a due check-in waits for the person. */
export function useInFront(): boolean {
  const [front, setFront] = useState(() => (Platform.OS === 'web' && typeof document !== 'undefined' ? document.visibilityState !== 'hidden' : AppState.currentState !== 'background'));
  useEffect(() => {
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      const on = () => setFront(document.visibilityState !== 'hidden');
      document.addEventListener('visibilitychange', on);
      return () => document.removeEventListener('visibilitychange', on);
    }
    const sub = AppState.addEventListener('change', (s) => setFront(s === 'active'));
    return () => sub.remove();
  }, []);
  return front;
}

export function CallCheck({ kind, since, deferred, onChoice, onShown, reported = false, small = false, offsetMinutes }: {
  kind: CallKind;
  since: number | null;
  deferred: boolean;
  onChoice: (choice: CheckChoice) => void;
  /** Whether the pill or a card is showing (small screens give it the full width). */
  onShown?: (shown: boolean) => void;
  /** After Report: no more check-ins in this call. */
  reported?: boolean;
  /** In the floating player: a due check-in waits until the call is full size again. */
  small?: boolean;
  /** Event rooms: minutes from joining to the event's planned end (`plannedEndOffset`). */
  offsetMinutes?: number;
}) {
  const { w } = useApp();
  const cinema = cinemaFor('dark');
  const seconds = useCallSeconds(since);
  const reader = useScreenReader();
  const front = useInFront();
  const memo = `${kind}:${since ?? ''}`;
  const [handled, setHandledState] = useState<ReadonlySet<number>>(() => handledIn.get(memo) ?? new Set());
  const setHandled = (f: (s: ReadonlySet<number>) => ReadonlySet<number>) =>
    setHandledState((s) => {
      const next = f(s);
      handledIn.set(memo, next);
      return next;
    });
  const [card, setCard] = useState<Card | null>(null);
  // Never two notices at once: it waits under the card that says the camera is off, too.
  const underCard = usePermissionCard();
  const waits = checkWaits({ sheet: deferred || underCard, otherNotice: card !== null, small, background: !front });
  const from = { offsetMinutes };
  const point = since === null ? null : dueCheckpoint({ kind, elapsedSeconds: seconds, handled, deferred: waits, reported, offsetMinutes });
  const choices = useMemo(() => (point ? choicesFor(kind, point, BUILT) : []), [kind, point]);
  const shown = point !== null || card !== null;
  useEffect(() => {
    onShown?.(shown);
  }, [shown, onShown]);

  // Handled: this checkpoint and every one before it, so an older one never comes back.
  const close = () => point && setHandled((s) => new Set([...s, ...checkpointMinutes(kind, point.minute, from)]));
  const choose = (c: CheckChoice) => {
    close();
    if (c === 'keep-going') return;
    if (c === 'change-topic') return setCard({ kind: 'topic', id: nextCard(CALLS.yuhcheck.topics, null) });
    if (c === 'try-game' || c === 'start-game') return setCard({ kind: 'game', id: nextCard(CALLS.yuhcheck.games, null) });
    onChoice(c);
  };

  if (card) {
    const list = card.kind === 'topic' ? CALLS.yuhcheck.topics : CALLS.yuhcheck.games;
    return (
      <View
        style={{ alignSelf: 'center', width: '100%', maxWidth: parts.yuhCheck.maxWidth, gap: space.sm, padding: parts.yuhCheck.paddingInline, borderRadius: parts.yuhCheck.radius, backgroundColor: cinema.glassStrong, borderWidth: 1, borderColor: cinema.glassBorder }}
        accessibilityLiveRegion="polite"
        testID="yuhcheck-card"
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
          <Icon name="idea" color={cinema.ink} />
          <Text variant="meta.footnote" color={cinema.inkSoft} style={{ fontWeight: '600' }}>{w.t(card.kind === 'topic' ? 'yuhcheck.topicTitle' : 'yuhcheck.gameTitle')}</Text>
        </View>
        <Text variant="body.primary" color={cinema.ink} testID="yuhcheck-card-text">{w.t(`yuhcheck.${card.kind}.${card.id}` as WordKey)}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          <PassThroughPill icon="redo" label={w.t('yuhcheck.another')} onPress={() => setCard({ kind: card.kind, id: nextCard(list, card.id) })} testID="yuhcheck-card-another" />
          <PassThroughPill icon="check" label={w.t('yuhcheck.done')} onPress={() => setCard(null)} testID="yuhcheck-card-done" />
        </View>
      </View>
    );
  }
  if (!point) return null;
  return (
    <CheckInPill
      key={point.minute}
      title={w.t('yuhcheck.checkIn')}
      stage={w.t('yuhcheck.stageAt', { stage: w.t(`yuhcheck.stage.${point.stage}` as WordKey), minutes: point.minute })}
      question={w.t('yuhcheck.question')}
      yes={w.t('yuhcheck.yes')}
      no={w.t('yuhcheck.no')}
      choices={choices.map((c) => ({ id: c, label: w.t(`yuhcheck.choice.${c}` as WordKey) }))}
      seconds={answerSeconds(reader)}
      keys={!deferred}
      onYes={close}
      onChoice={(id) => choose(id as CheckChoice)}
      onTimeout={close}
    />
  );
}
