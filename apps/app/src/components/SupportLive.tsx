/**
 * YuhLive Support in the conversation (owner approved, 2026-12-24; registers/support.v1.json changes): the bar that says
 * who is with you, one small line for each change ("John joined", "John transferred you to Mercy"), and YuhAssist
 * helping while you wait. The bar and the lines come from the same record, so they never disagree.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, Platform, Pressable, useWindowDimensions, View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { assistAnswers, foldLines, supportLine, type SupportLine } from '@yuhshi/registers/support';
import type { AssistFact } from '@yuhshi/registers/assist';
import { borderWidth, parts, space, touchTarget } from '@yuhshi/tokens';
import { Button, Card, Icon, IconButton, Text, useReducedMotion, useSpacing, useTheme, type IconName } from '@yuhshi/ui';
import { openAssist } from '../assist';
import { useApp } from '../context';
import { AssistFace } from './AssistFace';
import { SupportFace } from './SupportFace';

const L = parts.liveSupport;
export type Live = { state: 'looking' | 'queue' | 'next' | 'passing' | 'on' | 'away' | 'idle' | 'closed'; names: string[]; leave: boolean; tell: boolean; other: boolean };
type W = ReturnType<typeof useApp>['w'];

/** The state in words: who is with you, or what is happening now. */
export function liveWords(w: W, live: Live | undefined, reconnecting: boolean): string {
  if (reconnecting) return w.t('support.live.reconnecting');
  if (!live) return w.t('support.fromTeam');
  const [name = w.t('support.name'), other] = live.names;
  if (live.state === 'on' && other) return w.t('support.live.onTwo', { name, other });
  return w.t(`support.live.${live.state}` as WordKey, { name } as never);
}

/** Always in sight above the messages: the emblem, YuhLive Support and its state; the ring turns only while someone is found. */
export function SupportBar({ live, reconnecting, onMore }: { live: Live | undefined; reconnecting: boolean; onMore?: () => void }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const { edge } = useSpacing();
  const { width, height, fontScale } = useWindowDimensions();
  // Little room (very large text, a phone on its side): the state alone, so the messages keep the screen.
  const little = width < L.littleBelow.width || height < L.littleBelow.height || fontScale >= 1.6;
  const reduced = useReducedMotion();
  const busy = reconnecting || ['looking', 'queue', 'next', 'passing'].includes(live?.state ?? '');
  const turn = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!busy || reduced) return turn.setValue(0);
    const a = Animated.loop(Animated.timing(turn, { toValue: 1, duration: parts.signs.turnMs, easing: Easing.linear, useNativeDriver: Platform.OS !== 'web' }));
    a.start();
    return () => a.stop();
  }, [busy, reduced, turn]);
  const size = parts.chat.face;
  const out = size + L.ringOut * 2;
  const words = liveWords(w, live, reconnecting);
  const dot = busy ? colors.state.warning.bright : live?.state === 'on' ? colors.state.success.bright : colors.border.control;
  return (
    <View style={{ backgroundColor: colors.background.card, borderBottomWidth: borderWidth.hairline, borderBottomColor: colors.border.subtle }}>
      <View style={{ width: '100%', maxWidth: parts.page.readingWidth, alignSelf: 'center', minHeight: little ? touchTarget.min : L.header, flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: edge, paddingVertical: little ? 0 : space.xs }} testID="support-bar">
        {little ? null : <View style={{ width: out, height: out, alignItems: 'center', justifyContent: 'center' }}>
          {busy ? <Animated.View pointerEvents="none" aria-hidden style={{ position: 'absolute', width: out, height: out, borderRadius: out / 2, borderWidth: L.ring, borderColor: colors.selected.fill, borderTopColor: colors.brand.bright, transform: [{ rotate: turn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }] }} testID="support-ring" /> : null}
          <SupportFace size={size} />
        </View>}
        <View style={{ flex: 1 }}>
          {little ? null : <Text variant="body.primary" style={{ fontWeight: '700' }} accessibilityRole="header">{w.t('support.live.name')}</Text>}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
            {live ? <View aria-hidden style={{ width: L.dot, height: L.dot, borderRadius: L.dot / 2, backgroundColor: dot }} /> : null}
            <Text variant="meta.footnote" tone="secondary" style={{ flexShrink: 1 }} testID="support-state">{words}</Text>
          </View>
        </View>
        {onMore ? <IconButton icon="more" accessibilityLabel={w.t('support.live.more')} onPress={onMore} testID="support-more" /> : null}
      </View>
    </View>
  );
}

const ICONS: Record<string, [IconName, 'good' | 'warn' | 'move' | null]> = {
  looking: ['search', null], queue: ['pending', null], next: ['pending', null], joined: ['check', 'good'], fresh: ['check', 'good'], passing: ['exchange', 'move'], moved: ['exchange', 'move'],
  specialist: ['add', 'good'], senior: ['rising', 'move'], lost: ['offline', 'warn'], left: ['leave', null], out: ['leave', null], stays: ['leave', null], other: ['search', null], leftQueue: ['leave', null],
  nobody: ['pending', 'warn'], both: ['translate', null], quiet: ['pending', null], reopened: ['undo', null], closedBy: ['check', null], closedYou: ['check', null], back: ['synced', 'good'], assist: ['idea', null],
};
/** One change: small, centred, never like a message. Read aloud once when it is new. */
export function LineRow({ line, fresh }: { line: SupportLine; fresh: boolean }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const [icon, tone] = ICONS[line.kind] ?? ['text', null];
  const words = supportLine(line, (k, v) => w.t(k as WordKey, v as never));
  const ago = w.ago(line.at);
  const color = tone === 'good' ? colors.state.success.text : tone === 'warn' ? colors.state.warning.text : tone === 'move' ? colors.brand.text : colors.text.secondary;
  return (
    <View accessible {...(fresh ? { accessibilityLiveRegion: 'polite' as const } : {})} accessibilityLabel={`${words}. ${ago.spoken}`} style={{ alignSelf: 'center', maxWidth: L.lineShare, flexDirection: 'row', gap: space.xs }} testID={`support-line-${line.kind}`} {...({ dataSet: { part: 'support-line' } } as object)}>
      <View style={{ paddingTop: 1 }}><Icon name={icon} size={L.icon} color={color} /></View>
      <Text variant="meta.footnote" tone="secondary" style={{ flexShrink: 1, textAlign: 'center', ...(Platform.OS === 'web' ? ({ textWrap: 'balance' } as object) : {}) }}>{`${words} · ${ago.short}`}</Text>
    </View>
  );
}
/** Changes in a row; many of them fold and the newest always show. */
export function Lines({ lines, seen }: { lines: SupportLine[]; seen: string | null }) {
  const { w } = useApp();
  const [open, setOpen] = useState(false);
  const { hidden, shown } = foldLines(lines, open);
  return (
    <View style={{ gap: space.sm }}>
      {hidden ? (
        <Pressable accessibilityRole="button" accessibilityLabel={w.t('support.live.earlier', { n: hidden })} onPress={() => setOpen(true)} style={{ alignSelf: 'center', minHeight: touchTarget.min, justifyContent: 'center', paddingHorizontal: space.sm }} testID="support-earlier">
          <Text variant="meta.footnote" tone="link" style={{ fontWeight: '600' }}>{w.t('support.live.earlier', { n: hidden })}</Text>
        </Pressable>
      ) : null}
      {shown.map((l) => <LineRow key={l.id} line={l} fresh={seen !== null && l.at > seen} />)}
    </View>
  );
}

/**
 * YuhAssist while someone waits: everything they wrote so far, answered on their own phone, one answer at a time.
 * "That's not it" shows the next and tells YuhSupport this one didn't help; nothing else is told.
 */
export function AssistWait({ caseId, words, t, also, draw, onSolved }: { caseId: string; words: string; t: (key: string) => string; also?: (key: string) => string; draw: (f: AssistFact) => ReactNode; onSolved: () => void }) {
  const { w, session } = useApp();
  const [no, setNo] = useState<string[]>([]);
  const found = useMemo(() => assistAnswers(words, t, 4, also), [words, t, also]);
  const left = found.filter((f) => !no.includes(f.id));
  const f = left[0];
  if (!found.length) return null;
  return (
    <Card style={{ gap: space.sm }} testID="support-assist-card">
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
        <AssistFace size={32} />
        <View style={{ flexShrink: 1 }}>
          <Text variant="label.control" accessibilityRole="header">{w.t('support.assistTitle')}</Text>
          <Text variant="meta.footnote" tone="secondary">{w.t('support.assistFrom')}</Text>
        </View>
      </View>
      {f ? draw(f) : <Text variant="body.primary" accessibilityLiveRegion="polite" testID="support-assist-none">{w.t('support.assistNext')}</Text>}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        {f ? (
          <>
            <Button size="sm" variant="secondary" icon="check" label={w.t('support.assistSolved')} onPress={onSolved} testID="support-assist-solved" />
            <Button size="sm" variant="secondary" label={w.t('support.assistNo')} accessibilityHint={w.t('support.assistNoHint')} onPress={() => {
              setNo((l) => [...l, f.id]);
              void session.api.post(`/v1/me/support/${caseId}/tried`, { fact: f.id });
            }} testID="support-assist-no" />
          </>
        ) : <Button size="sm" variant="secondary" icon="idea" label={w.t('support.assistAsk')} onPress={() => openAssist()} testID="support-assist-ask" />}
      </View>
    </Card>
  );
}
