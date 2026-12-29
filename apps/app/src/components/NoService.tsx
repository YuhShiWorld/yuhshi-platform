/**
 * Alerts are allowed, but nothing brings them to this phone or browser (NOTICE 117): what comes all the same, what
 * doesn't, and an email in its place. The email is the summary of Settings › Emails; nothing new is sent.
 */
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { space } from '@yuhshi/tokens';
import { Button, Text } from '@yuhshi/ui';
import { useApp } from '../context';
import { needOnline } from '../needs';
import { RINGS_CLOSED } from '../push';
import { Line } from './HealthLine';
import type { usePush } from './PushSettings';

type Mine = { email: string | null; stopped: boolean; summaries: 'daily' | 'weekly' | 'never'; pausedUntil: string | null; choices: Record<string, boolean> };

export function NoService({ push, onEmails }: { push: ReturnType<typeof usePush>; /** Settings › Emails, where it can be opened from here. */ onEmails?: (() => void) | undefined }) {
  const { w, session, snap } = useApp();
  const [mine, setMine] = useState<Mine | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const online = snap.connection !== 'offline';
  useEffect(() => {
    let live = true;
    if (online) void session.api.get<Mine>('/v1/me/emails').then((r) => live && r.ok && setMine(r.data));
    return () => { live = false; };
  }, [session, online]);
  const ready = !!mine?.email && !mine.stopped && !mine.pausedUntil;
  const on = ready && mine.summaries === 'daily' && mine.choices['keep-ups'] !== false;
  const daily = async () => {
    setBusy(true);
    const r = await session.api.post<Mine>('/v1/me/emails', { summaries: 'daily', choices: { 'keep-ups': true } });
    setBusy(false);
    if (r.ok) setMine(r.data);
    setNote(r.ok ? null : r.kind === 'offline' ? w.t('notifications.needsConnection') : (r.message ?? w.t('push.failed')));
  };
  return (
    <View style={{ gap: space.md }} testID="no-service">
      <Line ok={false} title={w.t('push.noService')} detail={w.t('noService.why')} testID="no-service-why" />
      <Line ok title={w.t('noService.list')} testID="no-service-list" />
      {RINGS_CLOSED ? <Line ok title={w.t('noService.dates')} testID="no-service-dates" /> : null}
      <Line ok={false} title={w.t('noService.closed')} testID="no-service-closed" />
      {mine ? (
        <View style={{ gap: space.sm, alignItems: 'flex-start' }} accessibilityLiveRegion="polite">
          <Text variant="label.control" accessibilityRole="header">{w.t('noService.email')}</Text>
          <Text variant="body.secondary" tone="secondary" testID={`no-service-email-${on ? 'on' : ready ? 'off' : 'not'}`}>{w.t(on ? 'noService.emailOn' : ready ? 'noService.emailBody' : mine.email ? 'noService.emailPaused' : 'emails.none')}</Text>
          {ready && !on ? <Button needs={[needOnline(w, snap.connection)]} size="sm" label={w.t('noService.emailDo')} loading={busy} onPress={() => void daily()} testID="no-service-email" /> : null}
          {onEmails ? <Button size="sm" variant="ghost" label={w.t('noService.emails')} onPress={onEmails} testID="no-service-emails" /> : null}
        </View>
      ) : null}
      <View style={{ alignItems: 'flex-start' }}><Button needs={[needOnline(w, snap.connection)]} size="sm" variant="secondary" label={w.t('common.tryAgain')} loading={push.busy} onPress={() => void push.turnOn()} testID="no-service-again" /></View>
      {note ? <Text variant="body.secondary" accessibilityLiveRegion="polite">{note}</Text> : null}
    </View>
  );
}
