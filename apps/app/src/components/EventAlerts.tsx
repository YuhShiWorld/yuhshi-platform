/**
 * A YuhEvent you are going to (Keep up settings, improvements 10, 24 and 31, LOCKED; build session M1): which reminders
 * you want, each with its time in your own time zone; what to do when it starts in your quiet hours; the event for your
 * calendar; and one tap each to keep up with its host and to its YuhSpace. Nothing is ever added by itself.
 */
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import type { KeepUpSetting } from '@yuhshi/registers/keepup';
import { eventStart, push as P } from '@yuhshi/registers/push';
import { space } from '@yuhshi/tokens';
import { Banner, Button, Check, Row, Skeleton, Text } from '@yuhshi/ui';
import { useApp } from '../context';
import { eventCalendar } from '../event-calendar';
import { saveFile } from '../save/save-file';
import { openKeepUpSettings, openSpaceOf, settingOf, useKeepUpToggle } from './KeepUp';
import { useOnce } from '../use-once';

type Facts = { title: string; about: string | null; startsAt: string; minutes: number; link: string; recorded: boolean; spaceId: string | null; ticket: boolean; quiet: boolean; host: { userId: string; displayName: string | null; username: string | null } | null; keepsUp: boolean };
const KINDS = ['day-before', 'hour-before', 'starting', 'changes', 'recordings'] as const;
type Kind = (typeof KINDS)[number];

export const openEventAlerts = (id: string, name: string) => openKeepUpSettings({ target: 'event', targetId: id, name, hide: () => undefined, restore: () => undefined });

/** On the event's own page, for someone going: the way to its reminders and calendar. */
export function EventAlertsButton({ id, title }: { id: string; title: string }) {
  const { w } = useApp();
  return (
    <View style={{ alignItems: 'flex-start' }}>
      <Button size="sm" variant="secondary" icon="notifications" label={w.t('eventAlerts.open')} onPress={() => openEventAlerts(id, title)} testID="event-alerts" />
    </View>
  );
}

/** Inside the shared Keep up sheet. */
export function EventAlerts({ id, name, value, onChange, onClose }: { id: string; name: string; value: KeepUpSetting; onChange: (s: KeepUpSetting) => void; onClose: () => void }) {
  const { w, session } = useApp();
  const once = useOnce();
  const [facts, setFacts] = useState<Facts | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'offline' | 'gone'>('loading');
  const [failed, setFailed] = useState(false);
  const [kept, setKept] = useState(false);
  const { toggle } = useKeepUpToggle();
  const load = useCallback(async () => {
    const r = await session.api.get<Facts>(`/v1/me/event-alerts/${encodeURIComponent(id)}`);
    if (r.ok) {
      setFacts(r.data);
      setKept(r.data.keepsUp);
    }
    setState(r.ok ? 'ready' : r.code === 'notFound' ? 'gone' : 'offline');
  }, [session, id]);
  useEffect(() => void load(), [load]);
  if (state === 'loading') return <Skeleton shape="list" rows={5} />;
  if (state === 'gone') return <Banner tone="info" icon="events" message={w.t('eventAlerts.gone')} testID="event-alerts-gone" />;
  const starts = facts ? Date.parse(facts.startsAt) : null;
  const when = (ms: number) => w.t('eventAlerts.at', { when: w.date(new Date(ms), { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) });
  const before = { 'day-before': 24 * 60, 'hour-before': P.eventAlerts.hourBeforeMinutes } as const;
  const on = (k: Kind) => value.kinds[k] === 'now';
  const set = (x: Partial<Record<Kind, boolean>>) => onChange({ ...value, level: 'choice', kinds: { ...value.kinds, ...Object.fromEntries(Object.entries(x).map(([k, y]) => [k, y ? 'now' : 'off'])) } as KeepUpSetting['kinds'] });
  const hint = (k: Kind) => (k === 'day-before' || k === 'hour-before' ? (starts ? when(starts - before[k] * 60_000) : undefined) : k === 'recordings' && facts && !facts.recorded ? w.t('eventAlerts.notRecorded') : w.t(`eventAlerts.${k}` as WordKey));
  // A reminder whose time has gone is left out, and changes can't be switched off with a ticket.
  const shown = KINDS.filter((k) => !((k === 'day-before' || k === 'hour-before') && starts && starts - before[k] * 60_000 < Date.now()) && !(k === 'changes' && facts?.ticket));
  const hostName = facts?.host ? (facts.host.displayName ?? (facts.host.username ? `@${facts.host.username}` : w.t('video.someone'))) : '';
  const later = on('recordings') && !on('starting');
  const calendar = () => once('calendar', async () => {
    if (!facts) return;
    setFailed(false);
    try {
      const url = URL.createObjectURL(new Blob([eventCalendar({ id, ...facts }, new Date())], { type: 'text/calendar' }));
      setFailed((await saveFile({ url, name: 'yuhshi-event.ics' })) === 'failed');
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      setFailed(true);
    }
  });
  return (
    <View testID="event-alerts-sheet">
      {state === 'offline' ? <View style={{ paddingBottom: space.sm }}><Banner tone="info" icon="offline" message={w.t('eventAlerts.offline')} testID="event-alerts-offline" /></View> : null}
      {starts ? (
        <View style={{ gap: space.xxs, paddingBottom: space.sm }}>
          {/* Opened from a notice, the heading can't name it yet. */}
          {facts!.title === name ? null : <Text variant="body.primary" testID="event-alerts-title">{facts!.title}</Text>}
          <Text variant="label.control" testID="event-alerts-when">{when(starts)}</Text>
          <Text variant="meta.footnote" tone="secondary">{w.t('eventAlerts.zone', { zone: Intl.DateTimeFormat().resolvedOptions().timeZone.replace(/_/g, ' ') })}</Text>
        </View>
      ) : null}
      {facts?.quiet ? (
        <View style={{ gap: space.sm, paddingBottom: space.sm, alignItems: 'flex-start' }} testID="event-alerts-quiet">
          <Text variant="body.secondary">{w.t('eventAlerts.quiet')}</Text>
          {!facts.recorded ? null : later ? <Text variant="body.secondary" tone="secondary" accessibilityLiveRegion="polite" testID="event-alerts-later-on">{w.t('eventAlerts.watchLaterOn')}</Text> : <Button size="sm" variant="secondary" icon="timer" label={w.t('eventAlerts.watchLater')} onPress={() => set({ starting: false, recordings: true })} testID="event-alerts-later" />}
        </View>
      ) : null}
      {shown.map((k) => <Check key={k} flush label={w.t(`keepUpSettings.kind.${k}` as WordKey)} hint={hint(k)} checked={on(k)} onChange={(x) => set({ [k]: x })} testID={`event-alert-${k}`} />)}
      {facts?.ticket ? <Text variant="meta.footnote" tone="secondary" style={{ paddingVertical: space.sm }} testID="event-alerts-ticket">{w.t('eventAlerts.changesTicket')}</Text> : null}
      {facts ? <Row icon="events" title={w.t('eventAlerts.calendar')} detail={w.t(failed ? 'eventAlerts.calendarFailed' : 'eventAlerts.calendarHint')} action onPress={() => void calendar()} testID="event-alerts-calendar" /> : null}
      {facts && ((facts.host && !kept) || facts.spaceId) ? <Text variant="label.control" accessibilityRole="header" style={{ paddingTop: space.md }}>{w.t('eventAlerts.more')}</Text> : null}
      {facts?.host && !kept ? <Row icon="mutual-yes" title={w.t('eventAlerts.keepUp', { name: hostName })} detail={w.t('eventAlerts.keepUpHint')} action onPress={() => toggle(facts.host!.userId, hostName, true, setKept)} testID="event-alerts-keep-up" /> : null}
      {facts?.spaceId ? <Row icon="friends" title={w.t('eventAlerts.space')} detail={w.t('eventAlerts.spaceHint')} onPress={() => { onClose(); openSpaceOf(facts.spaceId!); }} testID="event-alerts-space" /> : null}
    </View>
  );
}

/** What is set for an event, as last known here. */
export const eventSetting = (id: string): KeepUpSetting => settingOf('event', id) ?? eventStart();
