/**
 * The top of Notifications (NOTICE part 2): While you were away, in at most three lines without numbers; Waiting on me,
 * everything that really waits for an answer; and Coming up, which rings without internet.
 */
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { alarmKindOf, whileAway, type AlarmKind, type NoticeGroup } from '@yuhshi/registers/notice';
import { space } from '@yuhshi/tokens';
import type { IconName } from '@yuhshi/icons';
import { IconButton, NewSpark, Row, Text, useSpacing } from '@yuhshi/ui';
import { closeAway, comingUrl, useComing } from '../coming';
import { useApp } from '../context';
import { RINGS_CLOSED, pushState } from '../push';
import type { Navigate } from '../screens/Shell';
import { AppSheet } from './AppSheet';
import { Padded } from './Chrome';
import { openComing } from './ComingHost';
import { DontMissSheet, useBefore } from './DontMiss';

export type Line = { id: string; kind: string; at: string; unread: boolean; person: { displayName: string | null; username: string | null } | null };
const named = (n: Pick<Line, 'person'>) => n.person?.displayName ?? (n.person?.username ? `@${n.person.username}` : null);

export function NoticeTop<N extends Line>({ nav, items, group, onGroup, go, at }: { nav: Navigate; items: readonly Line[] | null; group: NoticeGroup | null; onGroup: (g: NoticeGroup | null) => void; go: (n: N) => void; /** Changes whenever the list was read again. */ at: unknown }) {
  const { w, session, snap } = useApp();
  const { rowInline } = useSpacing();
  const { list, since, alarms, shared } = useComing();
  const before = useBefore();
  const [alarm, setAlarm] = useState<{ kind: AlarmKind; subject: string; starts: string } | null>(null);
  const [waiting, setWaiting] = useState<N[]>([]);
  const [open, setOpen] = useState<'waiting' | 'coming' | null>(null);
  const [alerts, setAlerts] = useState(false);
  const load = useCallback(() => void session.api.get<{ items: N[] }>('/v1/me/waiting').then((r) => r.ok && Array.isArray(r.data.items) && setWaiting(r.data.items)), [session]);
  useEffect(load, [load, at, snap.outbox.waiting]);
  useEffect(() => void pushState().then((s) => setAlerts(s === 'on')), [open]);
  const away = whileAway((items ?? []).map((n) => ({ ...n, name: named(n) })), since, Date.now());
  const when = (d: string) => w.date(d, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  // One line for each thing, by when it starts: its two or three reminders are not three things.
  const things = list.filter((c, i) => list.findIndex((x) => x.kind.slice(0, 4) === c.kind.slice(0, 4) && x.subject === c.subject) === i);
  const says = (c: (typeof list)[number]) => (c.open.day ? w.t('day.title') : c.title);
  const pick = (f: () => void) => {
    setOpen(null);
    f();
  };
  return (
    <>
      {away.length ? (
        <View testID="notice-away">
          <Padded>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingTop: space.md }}>
              <Text variant="heading.card" accessibilityRole="header" style={{ flex: 1, minWidth: 0 }}>{w.t('away.title')}</Text>
              <IconButton icon="close" accessibilityLabel={w.t('away.close')} onPress={() => { onGroup(null); closeAway(); }} testID="away-close" />
            </View>
          </Padded>
          {away.map((l) => (
            <Row
              key={l.group}
              icon={ICONS[l.group]}
              title={w.t(`tones.group.${l.group}` as WordKey)}
              {...(l.names[0] ? { detail: l.more ? w.t('away.others', { name: l.names[0] }) : l.names[0] } : {})}
              trailing={group === l.group ? <Text variant="meta.footnote" tone="secondary">{w.t('away.shown')}</Text> : undefined}
              action
              onPress={() => onGroup(group === l.group ? null : l.group)}
              accessibilityHint={w.t(group === l.group ? 'away.hintAll' : 'away.hint')}
              testID={`away-${l.group}`}
            />
          ))}
        </View>
      ) : null}
      {waiting.length ? <Row icon="pending" title={w.t('waiting.title')} detail={w.t('waiting.detail')} trailing={<NewSpark testID="waiting-spark" />} onPress={() => setOpen('waiting')} testID="open-waiting" /> : null}
      {list.length ? <Row icon="time-capsule" title={w.t('coming.title')} detail={`${says(things[0]!)} · ${when(things[0]!.starts ?? things[0]!.at)}`} onPress={() => setOpen('coming')} testID="open-coming" /> : null}
      <AppSheet open={open === 'waiting'} title={w.t('waiting.title')} onClose={() => setOpen(null)} testID="waiting-sheet">
        <Text variant="body.secondary" tone="secondary">{w.t('waiting.body')}</Text>
        <View style={{ marginHorizontal: -rowInline }}>
          {waiting.map((n) => <Row key={n.id} title={w.t((WAITS[n.kind] ?? `notifications.${n.kind}`) as WordKey, { name: named(n) ?? w.t('video.someone'), country: '' })} detail={when(n.at)} onPress={() => pick(() => go(n))} testID={`waiting-${n.kind}`} />)}
        </View>
      </AppSheet>
      <AppSheet open={open === 'coming'} title={w.t('coming.title')} onClose={() => setOpen(null)} testID="coming-sheet">
        <Text variant="body.secondary" tone="secondary" testID="coming-how">{w.t(!alerts ? 'coming.off' : RINGS_CLOSED ? 'coming.phone' : 'coming.web')}</Text>
        <View style={{ marginHorizontal: -rowInline }}>
          {things.map((c) => {
            const kind = alarmKindOf(c.kind);
            const mine = alarms.find((a) => a.kind === kind && a.subject === c.subject);
            const may = kind && c.starts && !shared && Date.parse(c.starts) > Date.now();
            return (
              <Row
                key={c.id}
                title={says(c)}
                detail={`${when(c.starts ?? c.at)}${mine ? `\n${w.t('alarm.on', { when: before(mine.minutes) })}` : ''}`}
                trailing={may ? <IconButton icon="notifications" selected={!!mine} accessibilityLabel={w.t('alarm.forThis', { what: says(c) })} onPress={() => pick(() => setAlarm({ kind, subject: c.subject, starts: c.starts! }))} testID={`coming-alarm-${c.kind}`} /> : undefined}
                onPress={() => pick(() => openComing(nav, comingUrl(c)))}
                testID={`coming-${c.kind}`}
              />
            );
          })}
        </View>
      </AppSheet>
      {alarm ? <DontMissSheet open thing={alarm} onClose={() => setAlarm(null)} /> : null}
    </>
  );
}
const ICONS: Record<NoticeGroup, IconName> = { calls: 'video', live: 'live', messages: 'text', 'keep-ups': 'friends', events: 'events', groups: 'friends', orders: 'market', support: 'text', safety: 'lock', own: 'exchange', business: 'services' };
/** What waits, where the notice's own words don't ask it. */
const WAITS: Record<string, WordKey> = { 'licence-asked': 'waiting.licenceAsked', 'licence-priced': 'waiting.licencePriced', turn: 'waiting.turn', 'turn-asked': 'waiting.turnAsked', 'order-check': 'waiting.orderCheck', 'order-answer': 'waiting.orderAnswer', 'group-answer': 'waiting.group', 'renew-fix': 'waiting.renew', 'survey-finish': 'waiting.surveyFinish', 'survey-open': 'waiting.surveyOpen', 'work-asked': 'waiting.workAsked', 'work-quoted': 'waiting.workQuoted', 'work-check': 'waiting.workCheck', 'work-date': 'waiting.workDate', 'work-stop': 'waiting.workStop' };
