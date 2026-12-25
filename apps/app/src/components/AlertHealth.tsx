/**
 * Do alerts reach this device? (NOTICE, points 55 to 57; registers/notice.v1.json health.) Each line is a tick or what
 * to do; the test says "arrived" only when it came, and "works" only when the person saw it. Steps come with a small
 * picture of where to look, drawn by YuhShi and never a copy of anyone's screen.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { fixPictures, notice as N, type FixPicture } from '@yuhshi/registers/notice';
import { borderWidth, iconSize, radius, space } from '@yuhshi/tokens';
import { Button, Icon, Text, useTheme, type IconName } from '@yuhshi/ui';
import { fixHere, onTestCame, savesBattery } from '../alert-health';
import { useApp } from '../context';
import { canOpenSettings, openSettings } from '../media-door';
import { useOnce } from '../use-once';
import { AppSheet } from './AppSheet';
import { openInstall } from './InstallHost';
import type { usePush } from './PushSettings';

declare module '../settings' {
  interface Prefs {
    /** Alerts on this device (device only): they were on, the person was told that they stopped, and a test was seen. */
    alerts?: { on?: boolean; told?: boolean; seen?: number };
  }
}
type Health = { here: boolean; reachedAt: string | null; quiet: boolean; quietUntil: string | null; mode: string; full: boolean };
type Test = 'none' | 'waiting' | 'came' | 'seen' | 'unseen' | 'lost';

/** Where to look, as a small picture: the thing to touch is ringed. Beside words that say the same, so it isn't read out. */
export function StepPicture({ kind }: { kind: FixPicture }) {
  const { colors } = useTheme();
  const line = (w: number, on = false) => <View style={{ height: 4, width: w, borderRadius: 2, backgroundColor: on ? colors.brand.fill : colors.border.control }} />;
  const ring = { borderWidth: 2, borderColor: colors.brand.fill, borderRadius: radius.sm };
  return (
    <View aria-hidden testID={`step-${kind}`} style={{ width: 88, height: 60, borderRadius: radius.sm, borderWidth: borderWidth.control, borderColor: colors.border.control, backgroundColor: colors.background.card, overflow: 'hidden' }}>
      {kind === 'address' || kind === 'menu' ? (
        <View style={{ height: 20, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 4, borderBottomWidth: borderWidth.control, borderBottomColor: colors.border.control, direction: 'ltr' }}>
          <View style={[{ width: 14, height: 14, alignItems: 'center', justifyContent: 'center' }, kind === 'address' ? ring : null]}><View style={{ width: 4, height: 4, borderRadius: 2, backgroundColor: kind === 'address' ? colors.brand.fill : colors.border.control }} /></View>
          <View style={{ flex: 1 }}>{line(36)}</View>
          <View style={[{ width: 14, height: 14, alignItems: 'center', justifyContent: 'center', gap: 2 }, kind === 'menu' ? ring : null]}>{[0, 1, 2].map((i) => <View key={i} style={{ width: 6, height: 1, backgroundColor: kind === 'menu' ? colors.brand.fill : colors.border.control }} />)}</View>
        </View>
      ) : null}
      <View style={{ flex: 1, justifyContent: 'center', gap: 6, paddingHorizontal: 8 }}>
        {kind === 'address' || kind === 'menu' ? <>{line(52)}{line(34)}</> : kind === 'list' ? (
          <>
            {line(40)}
            <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 4, padding: 3 }, ring]}><Icon name="notifications" size={iconSize.xs - 4} color={colors.brand.fill} />{line(34, true)}</View>
            {line(48)}
          </>
        ) : (
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            {kind === 'switch' ? <Icon name="notifications" size={iconSize.xs} color={colors.brand.fill} /> : <View style={{ width: iconSize.xs, height: iconSize.xs, borderRadius: iconSize.xs / 2, borderWidth: 2, borderColor: colors.border.control, alignItems: 'center', justifyContent: 'center' }}><View style={{ width: 6, height: 2, backgroundColor: colors.border.control }} /></View>}
            <View style={{ width: 32, height: 18, borderRadius: 9, borderWidth: borderWidth.control, borderColor: kind === 'switch' ? colors.brand.fill : colors.border.control, backgroundColor: kind === 'switch' ? colors.brand.fill : colors.background.card, alignItems: kind === 'switch' ? 'flex-end' : 'flex-start', justifyContent: 'center', paddingHorizontal: 2 }}><View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: kind === 'switch' ? colors.brand.onFill : colors.border.control }} /></View>
          </View>
        )}
      </View>
    </View>
  );
}
function Steps({ kind, title }: { kind: 'blocked' | 'notSeen'; title: string }) {
  const { w } = useApp();
  const way = fixHere()[kind];
  return (
    <View style={{ gap: space.md }} testID={`fix-${kind}-${way}`}>
      <Text variant="label.control" accessibilityRole="header">{title}</Text>
      {fixPictures(kind, way).map((p, i) => (
        <View key={i} style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.md }}>
          <StepPicture kind={p} />
          <Text variant="body.primary" style={{ flexGrow: 1, flexShrink: 1, flexBasis: space.giant * 2 }}>{`${w.number(i + 1)}. ${w.t(`health.${kind}.${way}.${i + 1}` as WordKey)}`}</Text>
        </View>
      ))}
      {canOpenSettings ? <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="secondary" icon="settings" label={w.t('perm.settings')} onPress={openSettings} testID="health-settings" /></View> : null}
    </View>
  );
}
function Line({ ok, title, detail, testID }: { ok: boolean | null; title: string; detail?: string; testID: string }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const icon: IconName = ok === null ? 'pending' : ok ? 'check' : 'close';
  const c = ok === null ? colors.text.secondary : ok ? colors.state.success.text : colors.state.error.text;
  return (
    <View accessible accessibilityLabel={`${w.t(ok === null ? 'health.note' : ok ? 'health.good' : 'health.bad')}: ${title}${detail ? `. ${detail}` : ''}`} style={{ flexDirection: 'row', gap: space.md, alignItems: 'flex-start' }} testID={testID}>
      <Icon name={icon} size={iconSize.md} color={c} />
      <View style={{ flex: 1, minWidth: 0, gap: space.xxs }}>
        <Text variant="body.primary">{title}</Text>
        {detail ? <Text variant="body.secondary" tone="secondary">{detail}</Text> : null}
      </View>
    </View>
  );
}

export function AlertHealth({ push, testNow, onClose }: { push: ReturnType<typeof usePush>; /** Opened by Send a test. */ testNow?: boolean; onClose: () => void }) {
  const { w, session, prefs, setPrefs } = useApp();
  const once = useOnce();
  const [facts, setFacts] = useState<Health | null>(null);
  const [missing, setMissing] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [test, setTest] = useState<Test>('none');
  const [problem, setProblem] = useState<string | null>(null);
  const waiting = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const { state, data, again } = push;
  const load = useCallback(async () => {
    void savesBattery().then(setSaving);
    const r = await session.api.get<Health>('/v1/me/push/health');
    setMissing(r.ok ? null : w.t(r.kind === 'offline' ? 'notifications.needsConnection' : 'push.failed'));
    if (r.ok) setFacts(r.data);
  }, [session, w]);
  useEffect(() => void load(), [load, state]);
  // Back from the settings: everything is looked at again by itself.
  const redo = useRef(again);
  redo.current = again;
  useEffect(() => {
    const s = AppState.addEventListener('change', (x) => {
      if (x !== 'active') return;
      redo.current();
      void load();
    });
    return () => s.remove();
  }, [load]);
  useEffect(() => {
    const off = onTestCame(() => {
      clearTimeout(waiting.current);
      setTest((t) => (t === 'waiting' || t === 'lost' ? 'came' : t));
      void load();
    });
    return () => {
      off();
      clearTimeout(waiting.current);
    };
  }, [load]);
  const send = () => once('health-test', async () => {
    setProblem(null);
    setTest('waiting');
    clearTimeout(waiting.current);
    waiting.current = setTimeout(() => setTest((t) => (t === 'waiting' ? 'lost' : t)), N.health.testWaitSeconds * 1000);
    const r = await session.api.post('/v1/me/push/test', {});
    if (r.ok) return;
    clearTimeout(waiting.current);
    setTest('none');
    setProblem(r.kind === 'offline' ? w.t('notifications.needsConnection') : (r.message ?? w.t('push.failed')));
    again();
  });
  const began = useRef(false);
  useEffect(() => {
    if (!testNow || began.current || state !== 'on') return;
    began.current = true;
    void send();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [testNow, state]);
  const saw = (yes: boolean) => {
    setTest(yes ? 'seen' : 'unseen');
    if (yes) setPrefs({ alerts: { ...prefs.alerts, seen: Date.now() } });
  };
  const when = (d: string) => w.date(d, { dateStyle: 'medium', timeStyle: 'short' });
  const on = state === 'on' && !data?.shared;
  const stopped = state === 'off' && prefs.alerts?.on;
  const held = facts && on ? [facts.quiet && (facts.quietUntil ? w.t('health.quietUntil', { time: w.date(facts.quietUntil, { weekday: 'short', timeStyle: undefined, hour: 'numeric', minute: '2-digit' }) }) : w.t('health.quiet')), data?.prefs.holidayUntil && Date.parse(data.prefs.holidayUntil) > Date.now() && w.t('health.holiday', { date: w.date(data.prefs.holidayUntil, { dateStyle: 'medium', timeStyle: undefined }) }), facts.mode === 'calls' && w.t('health.calls'), facts.full && w.t('health.full')].filter((x): x is string => !!x) : [];
  return (
    <AppSheet open title={w.t('health.title')} onClose={onClose} testID="alert-health">
      <View style={{ gap: space.lg, paddingBottom: space.md }}>
        {data?.shared ? <Line ok={null} title={w.t('push.shared')} testID="health-shared" /> : state === 'unsupported' ? <Line ok={null} title={w.t('push.unsupported')} testID="health-unsupported" /> : state === 'install' ? (
          <>
            <Line ok={false} title={w.t('health.install')} detail={w.t('push.install')} testID="health-install" />
            <View style={{ alignItems: 'flex-start' }}><Button size="sm" label={w.t('install.how')} onPress={() => { onClose(); openInstall(); }} testID="health-install-how" /></View>
          </>
        ) : (
          <>
            <Line ok={state !== 'blocked' && (on || !stopped)} title={w.t(state === 'blocked' ? 'health.blocked' : on ? 'health.allowed' : stopped ? 'health.stopped' : 'health.off')} {...(stopped ? { detail: w.t('health.stoppedWhy') } : {})} testID="health-allowed" />
            {state === 'blocked' ? <Steps kind="blocked" title={w.t('health.how')} /> : null}
            {state === 'off' ? <View style={{ alignItems: 'flex-start' }}><Button size="sm" icon="notifications" label={w.t('push.turnOn')} loading={push.busy} onPress={() => void push.turnOn()} testID="health-turn-on" /></View> : null}
            {on ? (
              <>
                {missing ? <Line ok={null} title={missing} testID="health-offline" /> : facts ? <Line ok={facts.reachedAt ? true : null} title={w.t(facts.reachedAt ? 'health.reach' : 'health.notYet')} {...(facts.reachedAt ? { detail: w.t('health.reached', { time: when(facts.reachedAt) }) } : {})} testID="health-reach" /> : null}
                {facts && !missing ? <Line ok={held.length ? null : true} title={w.t(held.length ? 'health.held' : 'health.free')} {...(held.length ? { detail: held.join(' ') } : {})} testID="health-held" /> : null}
                {saving ? <Line ok={null} title={w.t('health.saving')} detail={w.t('health.savingWhy')} testID="health-saving" /> : null}
                <View style={{ gap: space.sm }} accessibilityLiveRegion="polite" testID={`health-test-${test}`}>
                  {test === 'none' ? null : <Text variant="body.primary" style={{ fontWeight: '700' }}>{w.t(`health.test.${test}` as WordKey)}</Text>}
                  {test === 'came' ? (
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                      <Button size="sm" label={w.t('health.yes')} onPress={() => saw(true)} testID="health-yes" />
                      <Button size="sm" variant="secondary" label={w.t('health.no')} onPress={() => saw(false)} testID="health-no" />
                    </View>
                  ) : test === 'waiting' ? null : <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="secondary" label={w.t(test === 'none' ? 'push.test' : 'health.again')} onPress={() => void send()} testID="health-send" /></View>}
                </View>
                {test === 'unseen' || test === 'lost' ? <Steps kind="notSeen" title={w.t('health.look')} /> : null}
              </>
            ) : null}
          </>
        )}
        {problem ?? push.problem ? <Text variant="body.secondary" accessibilityLiveRegion="polite" testID="health-problem">{problem ?? push.problem}</Text> : null}
        <Text variant="meta.footnote" tone="secondary">{w.t('health.always')}</Text>
      </View>
    </AppSheet>
  );
}
