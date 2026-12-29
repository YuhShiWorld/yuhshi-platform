/**
 * Don't let me miss this (NOTICE 122; registers/notice.v1.json alarm): on the page of one event, experience, live class or
 * lesson, and in Coming up. The person chooses when it rings; nothing is chosen or suggested for them. What may keep it
 * quiet is said before they choose.
 */
import { useState } from 'react';
import { View } from 'react-native';
import { alarmChoices, notice, type Alarm, type AlarmKind } from '@yuhshi/registers/notice';
import { space } from '@yuhshi/tokens';
import { Banner, Choice, Row, Text } from '@yuhshi/ui';
import { setAlarms, useComing } from '../coming';
import { useApp } from '../context';
import { AppSheet } from './AppSheet';
import { usePush } from './PushSettings';

const NONE = 'none';
type Thing = { kind: AlarmKind; subject: string; starts: string };

/** How long before, in words. */
export function useBefore() {
  const { w } = useApp();
  return (m: number) => (m === 0 ? w.t('alarm.atStart') : m === 60 ? w.t('alarm.hour') : w.t('alarm.minutes', { n: w.number(m) }));
}

export function DontMiss({ thing }: { thing: Thing }) {
  const { w } = useApp();
  const { alarms, shared } = useComing();
  const before = useBefore();
  const [open, setOpen] = useState(false);
  const mine = alarms.find((a) => a.kind === thing.kind && a.subject === thing.subject);
  if (shared || Date.parse(thing.starts) <= Date.now()) return null;
  return (
    <>
      <Row icon="notifications" title={w.t('alarm.title')} detail={mine ? w.t('alarm.on', { when: before(mine.minutes) }) : w.t('alarm.off')} detailTone={mine ? 'success' : undefined} onPress={() => setOpen(true)} testID={`dont-miss-${thing.kind}`} />
      <DontMissSheet open={open} thing={thing} onClose={() => setOpen(false)} />
    </>
  );
}

export function DontMissSheet({ open, thing, onClose }: { open: boolean; thing: Thing; onClose: () => void }) {
  const { w } = useApp();
  return (
    <AppSheet open={open} title={w.t('alarm.title')} onClose={onClose} testID="dont-miss-sheet">
      {open ? <Choose thing={thing} /> : null}
    </AppSheet>
  );
}

function Choose({ thing }: { thing: Thing }) {
  const { w, session, platform, snap, lang } = useApp();
  const { alarms } = useComing();
  const push = usePush();
  const before = useBefore();
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const mine = alarms.find((a) => a.kind === thing.kind && a.subject === thing.subject);
  const choices = alarmChoices(Date.parse(thing.starts), Date.now());
  const set = async (v: string) => {
    setBusy(v);
    setProblem(null);
    const r = await session.api.put<{ alarms: Alarm[] }>('/v1/me/alarms', { kind: thing.kind, subject: thing.subject, minutes: v === NONE ? null : Number(v), lang });
    if (r.ok) setAlarms(platform, snap.me?.userId ?? '', r.data.alarms, true);
    else setProblem(r.kind === 'offline' ? w.t('alarm.offline') : (r.message ?? w.t('common.somethingWrong')));
    setBusy(null);
  };
  const closed = push.state !== null && push.state !== 'on';
  return (
    <View style={{ gap: space.md, paddingBottom: space.sm }}>
      <Text variant="body.primary">{w.t('alarm.what', { minutes: w.number(notice.alarm.ringMinutes) })}</Text>
      <Choice flush layout="list" order={{ fixed: 'amounts' }} label={w.t('alarm.when')} value={busy ?? (mine ? String(mine.minutes) : NONE)} onChange={(v) => void set(v)} options={[{ value: NONE, label: w.t('alarm.none') }, ...choices.map((m) => ({ value: String(m), label: before(m) }))]} testID="dont-miss-when" />
      {problem ? <Banner tone="warning" icon="failed" message={problem} testID="dont-miss-problem" /> : null}
      <View style={{ gap: space.xs }}>
        <Text variant="label.control" accessibilityRole="header">{w.t('alarm.know')}</Text>
        <Text variant="body.secondary" tone="secondary" testID="dont-miss-know">{w.t(platform.kind === 'web' ? (closed ? 'alarm.knowOff' : 'alarm.knowWeb') : closed ? 'alarm.knowPhoneOff' : 'alarm.knowPhone')}</Text>
        <Text variant="body.secondary" tone="secondary">{w.t('alarm.quiet')}</Text>
      </View>
    </View>
  );
}
