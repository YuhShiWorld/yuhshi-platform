/**
 * More on a notice (Keep up settings, improvements 5 and 21, LOCKED; build session M1): the same buttons as on the
 * alert, "Why did I get this?" in one plain sentence, and the way to change it. What was done is said in the button's
 * own place, so nothing jumps and nothing pops up.
 */
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { isAnswer, readyOf, remindChoices, type AlertAction, type AnswerAction, type RemindWhen } from '@yuhshi/registers/push';
import { space } from '@yuhshi/tokens';
import { Button, Row, Text, type IconName } from '@yuhshi/ui';
import { useApp } from '../context';
import type { Note } from '../screens/Notifications';
import type { Navigate } from '../screens/Shell';
import { AppSheet } from './AppSheet';
import { openEventAlerts } from './EventAlerts';
import { openKeepUpSettings } from './KeepUp';
import { openThingAlerts } from './ThingAlerts';
import { thingName } from '../things';

const ICONS: Record<Exclude<AlertAction, AnswerAction>, IconName> = { join: 'live', 'remind-1h': 'notifications', 'watch-later': 'timer', pause: 'pause', answer: 'video', decline: 'close', stop: 'close', later: 'timer' };

const isToday = (at: string) => new Date(at).toDateString() === new Date().toDateString();

export function NoticeMore({ note, name, nav, onOpen, onDone, onClose }: { note: Note; name: string; nav: Navigate; onOpen: () => void; onDone: () => void; onClose: () => void }) {
  const { w, session, lang, platform, setPrefs } = useApp();
  // Chosen when this opened, so no choice changes under the finger.
  const [choices] = useState(() => remindChoices(note.kind, new Date(), platform.onWifi()));
  const [done, setDone] = useState<Partial<Record<AlertAction | 'fewer', string>>>(note.remindAt ? { 'remind-1h': note.remindWifi ? w.t('notice.done.remindWifi') : w.t(isToday(note.remindAt) ? 'notice.done.remind' : 'notice.done.remindDay', { time: w.date(note.remindAt, { ...(isToday(note.remindAt) ? {} : { weekday: 'long' }), dateStyle: undefined, timeStyle: undefined, hour: 'numeric', minute: '2-digit' }) }) } : {});
  const [busy, setBusy] = useState<AlertAction | 'fewer' | null>(null);
  // As it was when this opened: the list is read again after a change.
  const [fewer] = useState(note.fewer === true);
  // Read at the tap itself: a tap right after the last answer must not see the drawing from before it, or it is lost.
  const going = useRef(false);
  const [problem, setProblem] = useState<string | null>(null);
  // Undo stands beside what was just done, for a few seconds, then goes by itself.
  const [undo, setUndo] = useState<AlertAction | 'fewer' | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const offer = (a: AlertAction | 'fewer', said: string, seconds?: number) => {
    AccessibilityInfo.announceForAccessibility(seconds ? w.t('notice.undoFor', { said, n: String(seconds) }) : said);
    setDone((d) => ({ ...d, [a]: said }));
    clearTimeout(timer.current);
    setUndo(seconds ? a : null);
    if (seconds) timer.current = setTimeout(() => setUndo(null), seconds * 1000);
    onDone();
  };
  const back = async () => {
    if (going.current || !undo) return;
    going.current = true;
    const r = await session.api.post<{ said: string }>(`/v1/notifications/${encodeURIComponent(note.id)}/undo`, { lang });
    going.current = false;
    clearTimeout(timer.current);
    if (r.ok) {
      AccessibilityInfo.announceForAccessibility(r.data.said);
      setDone(({ [undo]: _, ...d }) => d);
      setProblem(null);
      onDone();
    } else setProblem(r.kind === 'offline' ? w.t('notifications.needsConnection') : (r.message ?? w.t('common.somethingWrong')));
    setUndo(null);
  };
  const act = async (action: AlertAction | 'fewer', remind?: { when: RemindWhen; at: Date }) => {
    if (action === 'join') return onOpen();
    if (going.current || done[action]) return;
    going.current = true;
    setBusy(action);
    setProblem(null);
    const r = await session.api.post<{ said: string; undo?: number }>(`/v1/notifications/${encodeURIComponent(note.id)}/act`, remind ? { action: 'remind', when: remind.when, at: remind.at.toISOString(), zone: Intl.DateTimeFormat().resolvedOptions().timeZone, lang } : { action, lang });
    going.current = false;
    setBusy(null);
    if (!r.ok) return setProblem(r.kind === 'offline' ? w.t('notifications.needsConnection') : (r.message ?? w.t('common.somethingWrong')));
    if (remind?.when === 'wifi') setPrefs({ remindWifi: true });
    offer(action, r.data.said, r.data.undo);
  };
  /** Not any more, long after Undo has gone. */
  const forget = async () => {
    if (going.current) return;
    going.current = true;
    const r = await session.api.post<{ said: string }>(`/v1/notifications/${encodeURIComponent(note.id)}/act`, { action: 'remind-off', lang });
    going.current = false;
    if (!r.ok) return setProblem(r.kind === 'offline' ? w.t('notifications.needsConnection') : (r.message ?? w.t('common.somethingWrong')));
    AccessibilityInfo.announceForAccessibility(r.data.said);
    setProblem(null);
    setDone(({ 'remind-1h': _, ...d }) => d);
    onDone();
  };
  const undoButton = (a: AlertAction | 'fewer') => (undo === a ? <Button size="sm" variant="secondary" icon="undo" label={w.t('notice.undo')} onPress={() => void back()} testID="notice-undo" /> : undefined);
  // As they were when this opened: the list is read again after an answer, and has none any more.
  const [answers] = useState(() => (note.actions ?? []).filter(isAnswer));
  const answered = answers.find((a) => done[a]);
  const [mayRemind] = useState(() => (note.actions ?? []).includes('remind-1h') && choices.length > 1);
  const rows = (note.actions ?? []).filter((a): a is Exclude<AlertAction, AnswerAction> => !isAnswer(a) && !(a === 'remind-1h' && mayRemind));
  const why = note.why;
  const kind = w.t(`notifications.setting.${note.kind}` as WordKey);
  const reason = why
    ? w.t(`notice.why.${why.because}` as WordKey, { name, what: why.what ? w.t(`keepUpSettings.kind.${why.what}` as WordKey) : '' })
    : w.t('notice.why.kind', { kind });
  // Which Keep up it came from: its own Alerts open. A round-up is changed where all Keep up news is set.
  const person = why && why.because !== 'round-up' && why.because !== 'event' && why.because !== 'thing' && why.because !== 'invited' ? note.person : null;
  const event = why?.because === 'event' ? note.link.eventId : undefined;
  const thing = why?.because === 'thing' ? note.link.thing : undefined;
  return (
    <AppSheet open title={w.t('notice.more')} onClose={onClose} testID="notice-more">
      {answered ? <Row icon="check" title={done[answered]!} trailing={undoButton(answered)} testID="notice-answered" /> : answers.length ? (
        <View style={{ gap: space.sm, paddingVertical: space.sm }} testID="notice-answers">
          <Text variant="label.control" accessibilityRole="header">{w.t('ready.to', { name })}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {answers.map((a) => <Button key={a} size="sm" variant="secondary" label={w.t(`chat.ready.${readyOf(a)}` as WordKey)} loading={busy === a} onPress={() => void act(a)} testID={`notice-do-${a}`} />)}
          </View>
        </View>
      ) : null}
      {mayRemind ? (done['remind-1h'] ? <Row icon="check" title={done['remind-1h']} trailing={undoButton('remind-1h') ?? <Button size="sm" variant="ghost" label={w.t('remind.off')} onPress={() => void forget()} testID="notice-remind-off" />} testID="notice-do-remind-1h" /> : (
        <View style={{ gap: space.sm, paddingVertical: space.sm }} testID="notice-remind">
          <Text variant="label.control" accessibilityRole="header">{w.t('remind.title')}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {choices.map((c) => <Button key={c.when} size="sm" variant="secondary" label={w.t(`remind.${c.when}`)} onPress={() => void act('remind-1h', c)} testID={`notice-remind-${c.when}`} />)}
          </View>
        </View>
      )) : null}
      {rows.map((a) => (
        <Row
          key={a}
          icon={done[a] ? 'check' : ICONS[a]}
          title={done[a] ?? (a === 'pause' ? w.t('notice.do.pauseName', { name }) : w.t(`notice.do.${a}` as WordKey))}
          action
          trailing={undoButton(a)}
          onPress={done[a] ? undefined : () => void act(a)}
          testID={`notice-do-${a}`}
        />
      ))}
      <View style={{ gap: space.xs, paddingVertical: space.md }}>
        {problem ? <Text variant="body.secondary" accessibilityLiveRegion="polite" testID="notice-problem">{problem}</Text> : null}
        <Text variant="label.control" accessibilityRole="header">{w.t('notice.why')}</Text>
        <Text variant="body.secondary" tone="secondary" testID="notice-why">{reason}</Text>
      </View>
      {fewer ? <Row icon={done.fewer ? 'check' : 'filter'} title={done.fewer ?? w.t('notice.fewer')} action trailing={undoButton('fewer')} onPress={done.fewer ? undefined : () => void act('fewer')} testID="notice-fewer" /> : null}
      <Row
        icon="settings"
        title={thing ? w.t('notice.changeThing') : event ? w.t('notice.changeEvent') : person ? w.t('news.change', { name }) : w.t('notice.change')}
        onPress={() => {
          onClose();
          if (thing) openThingAlerts(thing.target, thing.id, thingName(w, thing));
          else if (event) openEventAlerts(event, w.t('eventAlerts.this'));
          else if (person) openKeepUpSettings({ target: 'person', targetId: person.userId, name, hide: () => undefined, restore: () => undefined });
          else nav.open('settings.notifications');
        }}
        testID="notice-change"
      />
    </AppSheet>
  );
}
