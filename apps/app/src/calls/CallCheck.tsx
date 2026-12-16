/**
 * YuhCheck in a call (MVP2 6.6, owner 2026-12-16; registers/calls.v1.json): the timing, the pill and what each
 * choice does. Every call screen (YuhHop, YuhGo, later G-YuhGo) places <CallCheck> between its top bar and its
 * bottom tools, so it never covers Leave, Mute, Camera, Mic, Block or Report, and handles the choices that end or
 * pause the call itself. Keep going, Change topic and Try a game are handled here.
 */
import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { calls as CALLS, checkpointMinutes, choicesFor, dueCheckpoint, nextCard, type CallKind, type CheckChoice } from '@yuhshi/registers/calls';
import { cinemaFor, parts, space } from '@yuhshi/tokens';
import { Icon, PassThroughPill, Text, YuhCheckPill } from '@yuhshi/ui';
import { useApp } from '../context';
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

export function CallCheck({ kind, since, deferred, onChoice, onShown }: { kind: CallKind; since: number | null; deferred: boolean; onChoice: (choice: CheckChoice) => void; /** Whether the pill or a card is showing (small screens give it the full width). */ onShown?: (shown: boolean) => void }) {
  const { w } = useApp();
  const cinema = cinemaFor('dark');
  const seconds = useCallSeconds(since);
  const [handled, setHandled] = useState<ReadonlySet<number>>(() => new Set());
  const [card, setCard] = useState<Card | null>(null);
  const point = since === null ? null : dueCheckpoint({ kind, elapsedSeconds: seconds, handled, deferred: deferred || card !== null });
  const choices = useMemo(() => (point ? choicesFor(kind, point, BUILT) : []), [kind, point]);
  const shown = point !== null || card !== null;
  useEffect(() => {
    onShown?.(shown);
  }, [shown, onShown]);

  // Handled: this checkpoint and every one before it, so an older one never comes back.
  const close = () => point && setHandled((s) => new Set([...s, ...checkpointMinutes(kind, point.minute)]));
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
    <YuhCheckPill
      key={point.minute}
      stage={w.t('yuhcheck.stageAt', { stage: w.t(`yuhcheck.stage.${point.stage}` as WordKey), minutes: point.minute })}
      question={w.t('yuhcheck.question')}
      yes={w.t('yuhcheck.yes')}
      no={w.t('yuhcheck.no')}
      choices={choices.map((c) => ({ id: c, label: w.t(`yuhcheck.choice.${c}` as WordKey) }))}
      seconds={CALLS.yuhcheck.answerSeconds}
      onYes={close}
      onChoice={(id) => choose(id as CheckChoice)}
      onTimeout={close}
    />
  );
}
