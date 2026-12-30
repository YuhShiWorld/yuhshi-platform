/**
 * A violation in plain words (registers/violations.v1.json; owner, 2026-12-29: "alert sent to user for violation with
 * consequences to be faced"): what it was, the rule, what follows and until when, what comes if it happens again, and
 * how to disagree. The same words in the window that opens by itself and in Account status. Never who reported.
 */
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { newId, type DecisionAboutMe } from '@yuhshi/contracts';
import type { WordKey } from '@yuhshi/i18n';
import { safety } from '@yuhshi/registers';
import { isFeature, ladder, ruleHow, TRACKS, violations as V, type Feature, type Track } from '@yuhshi/registers/violations';
import { iconSize, parts, space } from '@yuhshi/tokens';
import { Banner, Button, Choice, Icon, Segmented, Text, TextField, useSpacing, useTheme, type IconName } from '@yuhshi/ui';
import { useAccountStatus, useLimited, closeLimited, useOff } from '../account-status';
import { onLook } from '../chat-signs';
import { useApp } from '../context';
import { onUnread } from '../dots';
import { needChoice } from '../needs';
import { usePopUp } from '../popups';
import { isolate } from '../text-breaks';
import type { Navigate } from '../screens/Shell';
import { AppSheet } from './AppSheet';

type W = ReturnType<typeof useApp>['w'];
export const FEATURE_ICONS: Record<Feature, IconName> = { ads: 'market', comments: 'rail-comments', gifts: 'rail-gift', groups: 'friends', live: 'live', meet: 'call', messages: 'text', posts: 'video', selling: 'market' };
export const featureName = (w: W, f: string) => w.t(`acct.f.${f}` as WordKey);
export const ruleWords = (w: W, rule: string) => w.t(`safety.guideline.${rule}` as WordKey);
export const dayOf = (w: W, at: string) => w.date(at, { day: 'numeric', month: 'long' });
const WHATS = Object.keys(V.featureOf);
const whatWords = (w: W, what: string | undefined) => w.t(`acct.what.${what && WHATS.includes(what) && !['person', 'listing', 'space', 'space-room', 'event', 'game', 'gift', 'live', 'work-job', 'course', 'experience'].includes(what) ? what : 'other'}` as WordKey);
const daysWords = (w: W, d: number) => (d === 1 ? w.t('acct.day') : d === 30 ? w.t('acct.days30') : w.t('acct.days', { n: w.number(d) }));
/** Everything people make and do together is said in four words, never as a list of seven. */
const thingsWords = (w: W, limits: readonly string[]) => (limits.length > 4 ? w.t('acct.n.create') : new Intl.ListFormat(w.lang, { type: 'conjunction' }).format(limits.map((f) => (isFeature(f) ? featureName(w, f) : w.t('acct.n.here')))));

/** What follows, as sentences: what is off, until when; or that it is only a warning. */
export function followsOf(w: W, d: DecisionAboutMe): string[] {
  if (ruleHow(d.rule).how === 'care') return [w.t('acct.c.care')];
  if (d.closing) return [w.t('acct.c.closing')];
  if (d.outcome === 'removal') return [w.t('acct.c.closed')];
  if (d.outcome === 'suspension') return [d.until ? w.t('acct.c.paused', { date: dayOf(w, d.until) }) : w.t('acct.c.closing')];
  if (d.outcome === 'warning') return [d.until ? w.t('acct.c.warningWords', { date: dayOf(w, d.until) }) : w.t('acct.c.warning')];
  if (d.outcome === 'content-removed') return [w.t('acct.c.removed')];
  if (d.outcome === 'reminder') return [w.t('acct.c.reminder')];
  if (!d.limits) return [w.t(`safety.outcome.${d.outcome}.person` as WordKey)];
  const line = (limits: string[], until: string | undefined) => w.t(until ? 'acct.c.offUntil' : 'acct.c.offAppeal', { things: thingsWords(w, limits), date: until ? dayOf(w, until) : '' });
  return [line(d.limits, d.until), ...(d.more ? [line(d.more.limits, d.more.until)] : [])];
}
export function nextOf(w: W, n: NonNullable<DecisionAboutMe['next']>): string {
  if (n.closing) return w.t('acct.n.close');
  if (n.outcome === 'warning') return w.t('acct.n.warning');
  const things = n.limits?.length ? thingsWords(w, n.limits) : w.t('acct.n.create');
  return n.days === null ? w.t('acct.n.offAppeal', { things }) : w.t('acct.n.off', { things, time: daysWords(w, n.days) });
}
/** Long outcomes stand on their own: what an ordinary step brings, for reading before anything happens. */
const stepWords = (w: W, s: { outcome: string; days: number | null; limits: string[] }) =>
  nextOf(w, { outcome: s.outcome, days: s.days, limits: s.limits, closing: s.outcome === 'removal' });

export const titleOf = (w: W, d: DecisionAboutMe): string =>
  w.t(d.outcome === 'removal' ? 'acct.w.titleClosed' : d.outcome === 'suspension' ? 'acct.w.titlePaused' : d.number === undefined && d.taken ? 'acct.w.titleTaken' : d.what && whatWords(w, d.what) !== w.t('acct.what.other') ? 'acct.w.title' : 'acct.w.titleDid');

/** The rule with one thing that is fine and one that isn't. */
export function RuleCard({ rule, testID }: { rule: string; testID?: string }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const line = (ok: boolean) => (
    <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' }} accessible accessibilityLabel={`${w.t(ok ? 'acct.fine' : 'acct.not')}. ${w.t(`acct.r.${rule}.${ok ? 'ok' : 'no'}` as WordKey)}`}>
      <Icon name={ok ? 'check' : 'block'} size={20} color={ok ? colors.state.success.bright : colors.state.error.bright} />
      <Text variant="body.secondary" style={{ flex: 1 }}>{w.t(`acct.r.${rule}.${ok ? 'ok' : 'no'}` as WordKey)}</Text>
    </View>
  );
  return (
    <View style={{ gap: space.sm }} testID={testID}>
      <Text variant="body.primary" style={{ fontWeight: '700' }}>{ruleWords(w, rule)}</Text>
      <Text variant="body.secondary" tone="secondary">{w.t(`acct.r.${rule}.why` as WordKey)}</Text>
      {line(true)}
      {line(false)}
    </View>
  );
}

export function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: space.xs }}>
      <Text variant="heading.card" accessibilityRole="header">{title}</Text>
      {children}
    </View>
  );
}

/** One decision, read from top to bottom in the order people ask: what, which rule, what now, what next. */
export function ViolationView({ d }: { d: DecisionAboutMe }) {
  const { w } = useApp();
  const over = d.reversed || d.learned;
  return (
    <View style={{ gap: space.lg }} testID={`violation-${d.id}`}>
      <View style={{ gap: space.xxs }}>
        <Text variant="body.primary" style={{ fontWeight: '700' }}>{whatWords(w, d.what)}</Text>
        <Text variant="body.secondary" tone="secondary">{[d.org ? w.t('acct.org', { name: isolate(d.org) }) : null, w.date(d.decidedAt), d.taken ? w.t('acct.taken') : null].filter(Boolean).join(' · ')}</Text>
        {d.its ? <Text variant="body.secondary" numberOfLines={3} style={{ writingDirection: 'auto' } as object} testID="violation-its">{isolate(`“${d.its}”`)}</Text> : null}
      </View>
      {over ? <Banner tone="success" icon="check" message={w.t(d.reversed ? 'acct.reversed' : 'acct.learned')} /> : (
        <Block title={w.t('acct.follows')}>
          {followsOf(w, d).map((x) => <Text key={x} variant="body.primary" testID="violation-follows">{x}</Text>)}
        </Block>
      )}
      {!over && d.next && d.counting ? (
        <Block title={w.t('acct.next')}><Text variant="body.primary" testID="violation-next">{nextOf(w, d.next)}</Text></Block>
      ) : null}
      <Block title={w.t('acct.rule')}><RuleCard rule={d.rule} testID="violation-rule" /></Block>
    </View>
  );
}

/** Appeal in place: an optional note, sent through the outbox, so it works offline. */
export function AppealForm({ decisionId, onDone, onCancel }: { decisionId: string; onDone: () => void; onCancel: () => void }) {
  const { w, session } = useApp();
  const [note, setNote] = useState('');
  const [full, setFull] = useState(false);
  return (
    <View style={{ gap: space.md }}>
      <Text variant="body.secondary" tone="secondary">{w.t('acct.appeals')}</Text>
      <TextField label={w.t('safety.appealNote')} value={note} onChangeText={setNote} multiline maxLength={safety.appeals.noteMaxChars} testID={`appeal-note-${decisionId}`} />
      {full ? <Banner tone="warning" icon="storage" message={w.t('safety.phoneFull')} /> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
        <Button label={w.t('safety.appealSend')} onPress={() => void session.queue('appeal.filed', newId('appeal'), { decisionId, ...(note.trim() ? { note: note.trim() } : {}) }).then((ok) => (ok ? onDone() : setFull(true)))} testID={`appeal-send-${decisionId}`} />
        <Button label={w.t('common.cancel')} variant="ghost" onPress={onCancel} />
      </View>
    </View>
  );
}

/** The short lesson: the rule, one question, and the first warning is gone. */
export function Lesson({ d, onDone, onCancel }: { d: DecisionAboutMe; onDone: () => void; onCancel: () => void }) {
  const { w, session } = useApp();
  const [answer, setAnswer] = useState<'ok' | 'breaks' | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const send = async () => {
    if (answer === 'ok') return setProblem(w.t('acct.clearWrong'));
    setBusy(true);
    const r = await session.api.post(`/v1/me/decisions/${d.id}/learned`, { answer });
    setBusy(false);
    if (r.ok) onDone();
    else setProblem(r.kind === 'offline' ? w.t('safety.needsConnection') : (r.message ?? w.t('common.somethingWrong')));
  };
  return (
    <View style={{ gap: space.lg }} testID="lesson">
      <View style={{ gap: space.xs }}>
        <Text variant="body.primary" style={{ fontWeight: '700' }}>{ruleWords(w, d.rule)}</Text>
        <Text variant="body.primary">{w.t(`acct.r.${d.rule}.why` as WordKey)}</Text>
      </View>
      <Choice order={{ fixed: 'pairs' }} layout="list" flush label={w.t('acct.clearAsk')} value={answer} onChange={(x: 'ok' | 'breaks') => {
        setAnswer(x);
        setProblem(null);
      }} options={[{ value: 'ok' as const, label: w.t(`acct.r.${d.rule}.ok` as WordKey) }, { value: 'breaks' as const, label: w.t(`acct.r.${d.rule}.no` as WordKey) }]} testID="lesson-answer" />
      {problem ? <Banner tone="warning" icon="yuh-faq" message={problem} testID="lesson-problem" /> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
        <Button label={w.t('acct.clearCheck')} loading={busy} needs={[needChoice(w, answer, { label: w.t('acct.clearAsk'), field: 'lesson-answer' })]} onPress={() => void send()} testID="lesson-send" />
        <Button label={w.t('common.cancel')} variant="ghost" onPress={onCancel} />
      </View>
    </View>
  );
}

/** Steps from the mildest to the last, joined by a line; the words carry it, never the colour alone. */
export function Steps({ steps, testID }: { steps: { label: string; words: string }[]; testID?: string }) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: space.md }} testID={testID}>
      {steps.map((s, i) => (
        <View key={s.label} style={{ flexDirection: 'row', gap: space.md }}>
          <View style={{ alignItems: 'center', width: space.md }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <View style={{ width: space.sm, height: space.sm, borderRadius: space.sm, marginTop: space.xs, backgroundColor: i === 0 ? colors.state.info.bright : i === steps.length - 1 ? colors.state.error.bright : colors.state.warning.bright }} />
            {i < steps.length - 1 ? <View style={{ flex: 1, width: 2, backgroundColor: colors.border.subtle }} /> : null}
          </View>
          <View style={{ flex: 1 }}>
            <Text variant="meta.footnote" tone="secondary">{s.label}</Text>
            <Text variant="body.primary">{s.words}</Text>
          </View>
        </View>
      ))}
    </View>
  );
}

const LOOK: Record<string, { icon: IconName; tone: 'success' | 'info' | 'warning' | 'error' }> = {
  good: { icon: 'check', tone: 'success' }, warned: { icon: 'safety', tone: 'info' }, limited: { icon: 'lock', tone: 'warning' }, risk: { icon: 'failed', tone: 'error' }, paused: { icon: 'pause', tone: 'error' }, closed: { icon: 'lock', tone: 'error' },
};
/** How an account or a YuhSpace stands, in one card. */
export function StandingCard({ standing, title, body }: { standing: string; title: string; body: string }) {
  const { colors } = useTheme();
  const { cardPadding } = useSpacing();
  const look = LOOK[standing]!;
  return (
    <View accessibilityRole="summary" style={{ flexDirection: 'row', gap: space.md, alignItems: 'flex-start', padding: cardPadding ?? parts.card.padding, borderRadius: parts.card.radius, backgroundColor: colors.background.card, borderWidth: 1, borderColor: colors.border.subtle }} testID={`standing-${standing}`}>
      <Icon name={look.icon} size={iconSize.lg} color={colors.state[look.tone].bright} />
      <View style={{ flex: 1, minWidth: 0, gap: space.xxs }}>
        <Text variant="heading.card" accessibilityRole="header">{title}</Text>
        <Text variant="body.secondary" tone="secondary">{body}</Text>
      </View>
    </View>
  );
}

/** Everything that can happen, before anything did: each count with its steps, and what is always true. */
export function HowItWorks({ open, onClose, first = 'community' }: { open: boolean; onClose: () => void; first?: Track }) {
  const { w } = useApp();
  const [track, setTrack] = useState<Track>(first);
  const steps = ladder(track);
  const nth = (s: { from: number; to: number | null }) => (s.to === null ? w.t('acct.nthOn', { n: w.number(s.from) }) : s.to === s.from ? w.t('acct.nth', { n: w.number(s.from) }) : w.t('acct.nths', { a: w.number(s.from), b: w.number(s.to) }));
  return (
    <AppSheet open={open} title={w.t('acct.how')} onClose={onClose} testID="how-sheet">
      <View style={{ gap: space.lg }}>
        <Segmented showLabel={false} label={w.t('acct.howRow')} value={track} onChange={setTrack} options={TRACKS.map((t) => ({ value: t, label: w.t(`acct.track.${t}` as WordKey) }))} testID="how-track" />
        <Text variant="body.secondary" tone="secondary">{w.t(`acct.trackHint.${track}` as WordKey)}</Text>
        <Steps testID={`how-steps-${track}`} steps={steps.map((s) => ({ label: nth(s), words: stepWords(w, s) }))} />
        <View style={{ gap: space.sm }}>
          {(track === 'community' ? ['acct.serious', 'acct.zero', 'acct.once', 'acct.old', 'acct.person', 'acct.appeals', 'acct.always'] : ['acct.person', 'acct.appeals', 'acct.always'] as const).map((k) => (
            <Text key={k} variant="body.secondary" tone="secondary">{w.t(k as WordKey)}</Text>
          ))}
        </View>
      </View>
    </AppSheet>
  );
}

/** In the place of a writing bar while writing there is off: what, until when, and why. Reading goes on. */
export function OffBar({ feature, testID }: { feature: Feature; testID: string }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const off = useOff(feature);
  if (!off) return null;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm, paddingVertical: space.sm }} accessibilityLiveRegion="polite" testID={testID}>
      {/* The way to the reason goes under the words where both don't fit (large text). */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, flexGrow: 1, flexShrink: 1, flexBasis: 200, minWidth: 0 }}>
        <Icon name="lock" color={colors.text.secondary} />
        <Text variant="body.secondary" style={{ flex: 1 }}>{off.until ? w.t('acct.c.offUntil', { things: featureName(w, feature), date: dayOf(w, off.until) }) : w.t('acct.c.offAppeal', { things: featureName(w, feature) })}</Text>
      </View>
      <Button size="sm" variant="secondary" label={w.t('acct.lim.why')} onPress={() => openAccountStatus()} testID={`${testID}-why`} />
    </View>
  );
}
let go: Navigate | null = null;
export const openAccountStatus = (): void => {
  closeLimited();
  go?.open('settings.safety.decisions');
};

/**
 * Two windows, one host: a new decision opens once by itself, on whichever device comes first, before anything else that
 * waits; and whatever is refused because it is off says so with the date and the way to the reason.
 */
export function ViolationHost({ nav }: { nav: Navigate }) {
  const { w, session, snap } = useApp();
  const { status, reload } = useAccountStatus(true);
  const [done, setDone] = useState<string[]>([]);
  const [appeal, setAppeal] = useState(false);
  const [sent, setSent] = useState(false);
  const limited = useLimited();
  useEffect(() => {
    go = nav;
    return () => void (go = null);
  }, [nav]);
  // A notice about it came while YuhShi was open.
  useEffect(() => {
    if (limited) void reload();
  }, [limited, reload]);
  // Decided while YuhShi is open: the window comes with its notice, or when the person is back in YuhShi.
  useEffect(() => {
    let had = 0;
    const heard = onUnread((n) => {
      if (n > had) void reload();
      had = n;
    });
    const back = onLook(() => void reload());
    return () => {
      heard();
      back();
    };
  }, [reload]);
  const d = snap.status === 'signed-in' ? (status?.decisions.find((x) => x.seen === false && !x.reversed && !x.learned && !done.includes(x.id)) ?? null) : null;
  const mine = usePopUp('violation', d !== null);
  const close = () => {
    if (!d) return;
    setDone((l) => [...l, d.id]);
    setAppeal(false);
    setSent(false);
    void session.api.post(`/v1/me/decisions/${d.id}/seen`).then(() => reload());
  };
  const off = status?.off.find((x) => x.feature === limited);
  return (
    <>
      <AppSheet
        open={mine && d !== null}
        title={d ? titleOf(w, d) : ''}
        onClose={close}
        testID="violation-window"
        footer={appeal ? undefined : (
          <View style={{ gap: space.sm }}>
            <Button fullWidth label={w.t('acct.w.ok')} onPress={close} testID="violation-ok" />
            {sent || !d || d.appeal || d.rule === 'intellectual-property' || new Date(d.appealUntil) < new Date() ? (
              <Button fullWidth variant="ghost" label={w.t('acct.w.see')} onPress={() => {
                close();
                nav.open('settings.safety.decisions');
              }} testID="violation-see" />
            ) : <Button fullWidth variant="ghost" label={w.t('acct.w.disagree')} onPress={() => setAppeal(true)} testID="violation-disagree" />}
          </View>
        )}
      >
        {d ? (
          appeal ? <AppealForm decisionId={d.id} onDone={() => {
            setAppeal(false);
            setSent(true);
          }} onCancel={() => setAppeal(false)} /> : (
            <View style={{ gap: space.lg }}>
              {sent ? <Banner tone="success" icon="check" message={w.t('safety.appealSent')} testID="violation-appealed" /> : null}
              <ViolationView d={d} />
            </View>
          )
        ) : null}
      </AppSheet>
      <AppSheet open={limited !== null && !(mine && d)} title={limited ? w.t('acct.lim.title', { thing: featureName(w, limited) }) : ''} onClose={closeLimited} testID="limited-window" footer={<Button fullWidth label={w.t('acct.lim.why')} onPress={openAccountStatus} testID="limited-why" />}>
        <View style={{ gap: space.sm }}>
          <Text variant="body.primary">{off?.until ? w.t('acct.until', { date: dayOf(w, off.until) }) : w.t('acct.untilAppeal')}{off?.org ? ` · ${w.t('acct.org', { name: isolate(off.org) })}` : ''}</Text>
          <Text variant="body.secondary" tone="secondary">{w.t('acct.always')}</Text>
        </View>
      </AppSheet>
    </>
  );
}
