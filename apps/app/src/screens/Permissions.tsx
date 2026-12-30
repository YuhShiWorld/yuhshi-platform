/**
 * Settings › Permissions (Master Blueprint L40, the approved board; build session M1): what this device lets YuhShi use,
 * what each is for, what happens without it, and how to change it. It reads the phone or browser each time it is looked
 * at, so it is never out of date. What YuhShi never asks for is said in words.
 */
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { permission, type PermissionId, type SystemSays } from '@yuhshi/registers/permissions';
import { space } from '@yuhshi/tokens';
import { Banner, Button, IconTile, Row, Text, type IconName } from '@yuhshi/ui';
import { AppSheet } from '../components/AppSheet';
import { Padded, Page, Section } from '../components/Chrome';
import { useSteps } from '../components/PermissionsHost';
import { mayFillLock, openFillLock } from '../calls/phone';
import { useApp } from '../context';
import { canOpenSettings, keptSafe, onSystemChange, openSettings, smallWindow, systemSays } from '../media-door';
import { keepOffline } from '../permissions';
import { pushState, type PushState } from '../push';
import type { Navigate } from './Shell';

/** In the boards' order; what this device doesn't have is left out. */
const SHOWN = ['camera', 'microphone', 'notifications', 'locked-calls', 'small-window', 'face', 'keep-offline', 'photos'] as const satisfies readonly PermissionId[];
type Id = (typeof SHOWN)[number];
type Is = 'allowed' | 'blocked' | 'later' | 'on' | 'off' | 'pick' | 'safe' | 'unsafe' | 'no' | 'checking';
type Now = Record<Id, Is>;
const media: Record<SystemSays, Is> = { granted: 'allowed', ask: 'later', blocked: 'blocked' };
const alerts: Record<PushState, Is> = { on: 'allowed', off: 'off', blocked: 'blocked', install: 'off', unsupported: 'no' };

export function Permissions({ nav }: { nav: Navigate }) {
  const { w, session, platform, lite } = useApp();
  const steps = useSteps();
  const [now, setNow] = useState<Now>({ camera: 'checking', microphone: 'checking', notifications: 'checking', 'locked-calls': 'checking', 'small-window': smallWindow() ? 'on' : 'no', face: 'checking', 'keep-offline': 'checking', photos: 'pick' });
  const [open, setOpen] = useState<Id | null>(null);
  const [last, setLast] = useState<Id>('camera');
  const [refused, setRefused] = useState(false);
  const web = platform.kind === 'web';
  const look = useCallback(async () => {
    const [camera, microphone, push, safe] = await Promise.all([systemSays('camera'), systemSays('microphone'), pushState(), keptSafe()]);
    setNow((n) => ({ ...n, camera: media[camera], microphone: media[microphone], notifications: alerts[push], 'locked-calls': mayFillLock() === false ? 'off' : 'on', 'keep-offline': safe === null ? 'no' : safe ? 'safe' : 'unsafe' }));
  }, []);
  useEffect(() => {
    void look();
    return onSystemChange(() => void look());
  }, [look]);
  useEffect(() => {
    void session.api.get<{ passkeys?: unknown[] }>('/v1/passkeys').then((r) => setNow((n) => ({ ...n, face: r.ok ? (r.data.passkeys?.length ? 'on' : 'off') : 'off' })));
  }, [session]);
  const shown = SHOWN.filter((id) => (permission(id).only !== 'web' || web) && (permission(id).only !== 'android' || mayFillLock() !== null) && !(lite && permission(id).lite === false));
  const show = (id: Id) => {
    setLast(id);
    setRefused(false);
    setOpen(id);
  };
  const blockedNow = now[last] === 'blocked';
  return (
    <Page testID="permissions">
      {now.notifications === 'off' || now.notifications === 'blocked' ? (
        <Padded>
          <Banner tone="warning" icon="notifications" message={`${w.t('perm.alertsOff')}\n${w.t('perm.alertsOffLine')}`} action={now.notifications === 'off' ? { label: w.t('perm.alertsOn'), onPress: () => nav.open('settings.notifications') } : { label: w.t(canOpenSettings ? 'perm.settings' : 'perm.alertsHow'), onPress: () => (canOpenSettings ? openSettings() : show('notifications')) }} testID="permissions-alerts" />
        </Padded>
      ) : null}
      <Section>
        {shown.map((id) => <Row key={id} leading={<IconTile row icon={permission(id).icon as IconName} />} title={w.t(`perm.${id}` as WordKey)} detail={w.t(`perm.is.${now[id]}`)} detailTone={now[id] === 'blocked' ? 'error' : ['allowed', 'on', 'safe'].includes(now[id]) ? 'success' : undefined} onPress={() => show(id)} testID={`permission-${id}`} />)}
      </Section>
      <Section title={w.t('perm.device')}>
        <Padded><View style={{ paddingVertical: space.md }}><Text variant="body.secondary" tone="secondary">{w.t('perm.deviceLine')}</Text></View></Padded>
      </Section>
      <Section title={w.t('perm.never')}>
        <Padded><View style={{ paddingVertical: space.md }}><Text variant="body.secondary" tone="secondary" testID="permissions-never">{w.t('perm.neverLine')}</Text></View></Padded>
      </Section>
      <AppSheet open={open !== null} title={w.t(`perm.${last}` as WordKey)} onClose={() => setOpen(null)} testID="permission-one">
        <View style={{ gap: space.md }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
            <IconTile icon={permission(last).icon as IconName} />
            <Text variant="body.primary" style={{ flex: 1, fontWeight: '600' }} testID="permission-one-is">{w.t(`perm.is.${now[last]}`)}</Text>
          </View>
          {([['what', 'for'], ['when', 'when'], ['without', 'no']] as const).map(([head, line]) => (
            <View key={head} style={{ gap: space.xxs }}>
              <Text variant="meta.footnote" tone="secondary">{w.t(`perm.${head}`)}</Text>
              <Text variant="body.secondary">{w.t(`perm.${last}.${line}` as WordKey)}</Text>
            </View>
          ))}
          {blockedNow && !canOpenSettings ? (
            <View style={{ gap: space.xxs }} testID="permission-steps">
              <Text variant="meta.footnote" tone="secondary">{w.t('perm.howOn')}</Text>
              {steps(w.t(`perm.${last}` as WordKey)).map((s) => <Text key={s} variant="body.secondary" style={{ fontWeight: '600' }}>{s}</Text>)}
            </View>
          ) : null}
          {refused ? <Text variant="body.secondary" tone="secondary" accessibilityLiveRegion="polite">{w.t('perm.keep-offline.refused')}</Text> : null}
          {canOpenSettings && ['camera', 'microphone', 'small-window'].includes(last) ? <Button fullWidth icon="settings" label={w.t('perm.settings')} onPress={openSettings} testID="permission-settings" />
            : last === 'locked-calls' ? <Button fullWidth icon="settings" label={w.t('perm.settings')} onPress={openFillLock} testID="permission-locked-open" />
            : last === 'notifications' && !blockedNow && now.notifications !== 'no' ? <Button fullWidth label={w.t('perm.notifications.open')} onPress={() => { setOpen(null); nav.open('settings.notifications'); }} testID="permission-notifications-open" />
            : last === 'face' ? <Button fullWidth label={w.t('perm.face.open')} onPress={() => { setOpen(null); nav.open('settings.security'); }} testID="permission-face-open" />
            : last === 'keep-offline' && now['keep-offline'] === 'unsafe' ? <Button fullWidth label={w.t('perm.keep-offline.do')} onPress={() => void keepOffline({ again: true }).then((ok) => { setRefused(!ok); void look(); })} testID="permission-keep" /> : null}
        </View>
      </AppSheet>
    </Page>
  );
}
