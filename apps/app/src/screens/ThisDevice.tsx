/**
 * Settings › This device (NOTICE 124 and 125; registers/this-device.v1.json): everything about this one device in one
 * place. How it is set, each thing with its state and one button; and what is kept here, kind by kind. Each kind can be
 * removed by itself, with what would be lost said first. What keeps someone signed in and what waits to be sent is shown
 * and can't be removed here. Where the state comes from is the same as in Notifications, Sounds and Permissions.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import type { SystemSays } from '@yuhshi/registers/permissions';
import { HELD_KINDS, STAYS } from '@yuhshi/registers/this-device';
import { space } from '@yuhshi/tokens';
import { Banner, Button, MenuGroup, Row, Text, type IconName } from '@yuhshi/ui';
import { AppSheet } from '../components/AppSheet';
import { Padded, Page, Section } from '../components/Chrome';
import { openInstall, useInstallWay } from '../components/InstallHost';
import { openLite, useLiteTry, useWhyLite } from '../components/LiteHost';
import { usePush } from '../components/PushSettings';
import { useApp } from '../context';
import { canOpenSettings, keptSafe, onSystemChange, openSettings, systemSays } from '../media-door';
import { opensOffline } from '../offline-app';
import { keepOffline } from '../permissions';
import { onDevice, removeHeld, type HeldId, type OnDevice } from '../this-device';
import { readChoices, readPeople } from '../tones/store';
import type { Navigate } from './Shell';

type Media = Record<'camera' | 'microphone', SystemSays | null>;
type State = { id: string; icon: IconName; title: string; is: string; good?: boolean; bad?: boolean; do?: string; busy?: boolean; onPress?: () => void };

export function ThisDevice({ nav }: { nav: Navigate }) {
  const app = useApp();
  const { w, platform, lite, snap } = app;
  const push = usePush();
  const way = useInstallWay();
  const [media, setMedia] = useState<Media>({ camera: null, microphone: null });
  const [safe, setSafe] = useState<boolean | null>(null);
  const trial = useLiteTry();
  const why = useWhyLite();
  const [ready, setReady] = useState(false);
  const [own, setOwn] = useState(false);
  const [here, setHere] = useState<OnDevice | null>(null);
  const [open, setOpen] = useState<HeldId | null>(null);
  const [last, setLast] = useState<HeldId>('videos');
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ words: string; bad?: boolean } | null>(null);
  const me = snap.me?.userId ?? '';
  const now = useRef(app);
  now.current = app;

  const look = useCallback(async () => {
    const [camera, microphone, kept, opens] = await Promise.all([systemSays('camera'), systemSays('microphone'), keptSafe(), opensOffline()]);
    setReady(opens);
    setMedia({ camera, microphone });
    setSafe(kept);
  }, []);
  const count = useCallback(async () => {
    const [found, choices, people] = await Promise.all([onDevice(now.current), readChoices(me).catch(() => ({})), readPeople(me).catch(() => ({}))]);
    setHere(found);
    setOwn(Object.keys(choices).length + Object.keys(people).length > 0);
  }, [me]);
  useEffect(() => {
    void look();
    return onSystemChange(() => void look());
  }, [look]);
  // Counted again when something was sent or a setting changed meanwhile.
  useEffect(() => void count(), [count, snap.outbox, app.prefs]);

  const web = platform.kind === 'web';
  const toAlerts = () => nav.open('settings.notifications');
  const shared = push.data?.shared === true;
  const change = w.t('here.change');
  const how = w.t('here.how');
  const alerts: Omit<State, 'id' | 'icon' | 'title'> =
    push.state === null ? { is: w.t('perm.is.checking') }
    : shared ? { is: w.t('here.alerts.shared'), do: how, onPress: toAlerts }
    : push.state === 'on' ? { is: w.t('perm.is.on'), good: true, do: change, onPress: toAlerts }
    : push.state === 'off' ? { is: w.t('perm.is.off'), ...(push.data ? { do: w.t('here.turnOn'), busy: push.busy, onPress: () => void push.turnOn() } : { do: how, onPress: toAlerts }) }
    : push.state === 'install' ? { is: w.t('here.alerts.install'), do: how, onPress: openInstall }
    : { is: w.t(push.state === 'blocked' ? 'here.alerts.blocked' : 'here.alerts.no'), bad: push.state === 'blocked', do: how, onPress: toAlerts };
  const door = (kind: 'camera' | 'microphone'): Omit<State, 'id' | 'icon' | 'title'> => {
    const s = media[kind];
    if (!s) return { is: w.t('perm.is.checking') };
    return { is: w.t(s === 'granted' ? 'perm.is.allowed' : s === 'blocked' ? 'perm.is.blocked' : 'perm.is.later'), good: s === 'granted', bad: s === 'blocked', do: s === 'blocked' ? how : change, onPress: () => (canOpenSettings ? openSettings() : nav.open('settings.permissions')) };
  };
  const rows: State[] = [
    { id: 'alerts', icon: 'notifications', title: w.t('here.alerts'), ...alerts },
    { id: 'sounds', icon: 'sound', title: w.t('tones.title'), is: w.t(push.data && !push.data.prefs.sounds ? 'here.sounds.off' : own ? 'here.sounds.chosen' : 'here.sounds.own'), do: change, onPress: () => nav.open('settings.sounds') },
    { id: 'camera', icon: 'camera', title: w.t('perm.camera'), ...door('camera') },
    { id: 'microphone', icon: 'audio', title: w.t('perm.microphone'), ...door('microphone') },
    ...(web ? [{ id: 'app', icon: 'download' as IconName, title: w.t('here.app'), is: w.t(way === 'here' ? 'here.app.yes' : 'here.app.no'), good: way === 'here', ...(way === 'here' ? {} : { do: how, onPress: openInstall }) }] : []),
    { id: 'lite', icon: 'speed', title: w.t('here.lite'), is: trial.until !== null ? w.t('lite.trying') : lite ? w.t('here.lite.on') : why ? `${w.t('here.lite.off')}. ${w.t(`lite.why.${why}`)}` : w.t('here.lite.off'), do: trial.until !== null || lite ? change : w.t('here.try'), onPress: openLite },
    ...(safe === null ? [] : [{ id: 'safe', icon: 'saved-locally' as IconName, title: w.t('perm.keep-offline'), is: w.t(safe ? 'perm.is.safe' : 'perm.is.unsafe'), good: safe, ...(safe ? {} : { do: w.t('perm.keep-offline.do'), onPress: () => void keepOffline({ again: true }).then((ok) => { if (!ok) setSaid({ words: w.t('perm.keep-offline.refused'), bad: true }); void look(); }) }) }]),
  ];

  const kinds = HELD_KINDS.filter((k) => here?.bytes[k.id as HeldId]);
  const one = HELD_KINDS.find((k) => k.id === last)!;
  const stays = STAYS.filter((s) => (s.id !== 'cart' || here?.cart) && (s.id !== 'waiting' || here?.waiting) && (s.id !== 'app' || (web && ready)));
  const word = (id: string, part?: string) => w.t(`here.${id}${part ? `.${part}` : ''}` as WordKey);
  // A few letters are not worth a number.
  const sized = (n: number) => (n < 1024 ? w.t('here.small') : w.size(n));
  const remove = async () => {
    setBusy(true);
    const size = here?.bytes[last] ?? 0;
    try {
      await removeHeld(last, now.current);
      const words = size < 1024 ? w.t('here.removedSmall', { what: word(last) }) : w.t('here.removed', { what: word(last), size: w.size(size) });
      setSaid({ words });
      AccessibilityInfo.announceForAccessibility(words);
    } catch {
      setSaid({ words: w.t('here.failed'), bad: true });
      AccessibilityInfo.announceForAccessibility(w.t('here.failed'));
    }
    await count();
    setBusy(false);
    setOpen(null);
  };
  return (
    <Page testID="this-device">
      <Section title={w.t('here.now')}>
        {rows.map((r) => (
          <Row key={r.id} icon={r.icon} title={r.title} detail={r.is} detailTone={r.bad ? 'error' : r.good ? 'success' : undefined} trailing={r.do && r.onPress ? <Button size="sm" variant="secondary" label={r.do} accessibilityLabel={w.t(`here.do.${r.id}` as WordKey, { do: r.do })} loading={r.busy} onPress={r.onPress} testID={`here-do-${r.id}`} /> : undefined} testID={`here-${r.id}`} />
        ))}
        {push.problem && push.data ? <Padded><View style={{ paddingVertical: space.md }}><Banner tone="warning" icon="failed" message={push.problem} testID="here-problem" /></View></Padded> : null}
      </Section>
      <Section title={w.t('here.kept')} hint={kinds.length ? w.t('here.keptHint') : undefined}>
        {said ? <Padded><View accessibilityLiveRegion="polite" style={{ paddingVertical: space.md }}><Banner tone={said.bad ? 'warning' : 'success'} icon={said.bad ? 'failed' : 'check'} message={said.words} testID="here-said" /></View></Padded> : null}
        {here && !kinds.length ? <Padded><View style={{ paddingVertical: space.md }}><Text variant="body.secondary" tone="secondary" testID="here-nothing">{w.t('here.nothing')}</Text></View></Padded> : null}
        <MenuGroup>
          {kinds.map((k) => <Row key={k.id} icon={k.icon as IconName} title={word(k.id)} detail={sized(here!.bytes[k.id as HeldId]!)} onPress={() => { setSaid(null); setLast(k.id as HeldId); setOpen(k.id as HeldId); }} testID={`held-${k.id}`} />)}
        </MenuGroup>
      </Section>
      <Section title={w.t('here.stays')} hint={w.t('here.staysHint')}>
        {stays.map((s) => (
          <Row key={s.id} icon={s.icon as IconName} title={word(`stays.${s.id}`)} detail={s.id === 'waiting' ? `${w.tn('sync.waiting', here!.waiting)}. ${word('stays.waiting.line')}` : word(`stays.${s.id}.line`)} {...(s.id === 'waiting' && snap.outbox.waiting ? { onPress: () => nav.open('settings.storage') } : {})} testID={`stays-${s.id}`} />
        ))}
      </Section>
      <AppSheet open={open !== null} title={word(last)} onClose={() => setOpen(null)} testID="held-one" footer={<Button fullWidth variant="destructive" icon="delete" label={w.t('here.remove')} loading={busy} onPress={() => void remove()} testID="held-remove" />}>
        <View style={{ gap: space.md }}>
          {([['what', word(last, 'what')], ['lose', word(last, 'lose')], ['after', w.t(`here.back.${one.back}`)]] as const).map(([head, line]) => (
            <View key={head} style={{ gap: space.xxs }} testID={`held-${head}`}>
              <Text variant="meta.footnote" tone="secondary">{w.t(`here.${head}`)}</Text>
              <Text variant="body.secondary">{line}</Text>
            </View>
          ))}
          {snap.connection === 'offline' && one.back !== 'never' ? <Banner tone="warning" icon="offline" message={w.t('here.offlineNow')} testID="held-offline" /> : null}
        </View>
      </AppSheet>
    </Page>
  );
}
