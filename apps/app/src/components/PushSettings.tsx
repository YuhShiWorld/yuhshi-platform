/**
 * Settings › Notifications, first part (registers/push.v1.json; build session M1): alerts on this device, quiet hours,
 * names in alerts, the hour of the Keep up round-up and a holiday from Keep up news. What cannot work here says why.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { CALLS_QUIET, NOTICE_MODES, type CallsQuiet, type NoticeMode } from '@yuhshi/registers/notice';
import { ANSWERS, push as P, type PushPrefs } from '@yuhshi/registers/push';
import { space } from '@yuhshi/tokens';
import { Banner, Button, Check, Choice, Row, Skeleton, Text } from '@yuhshi/ui';
import type { WordKey } from '@yuhshi/i18n';
import { useApp } from '../context';
import { noAlertService } from '../no-service';
import { pushOff, pushOn, pushState, type PushState as DeviceState } from '../push';
import { Padded, Section } from './Chrome';
import { openEveryKeepUp } from './KeepUp';
import { onAllowedChange } from '../alert-health';
import { AlertHealth } from './AlertHealth';
import { useInsideName } from './InsideApp';
import { dotWorks } from '../icon-dot';
import { openInstall, useInstallWay } from './InstallHost';
import { NoService } from './NoService';
import { ReadyAnswers } from './ReadyAnswers';
import { TryOut } from './TryOut';
import { FromTo, QuietWeek, useHours } from './QuietWeek';
import { setRingPrefs } from '../tones/ring-prefs';
import { readChoices } from '../tones/store';
import { tellTones } from '../tones/tell';

/** `noService`: allowed, but nothing brings alerts to this phone or browser. */
export type PushState = DeviceState | 'noService';

declare module '../settings' {
  interface Prefs {
    /** The card about alerts was answered with Not now (device only). */
    pushAsked?: boolean;
    /** Something waits for Wi-Fi on this device (device only). */
    remindWifi?: boolean;
  }
}
type View_ = { key: string; shared: boolean; prefs: PushPrefs; devices: { id: string; kind: string; name: string | null; here: boolean }[] };

/** What is switched on, and switching it, shared by Settings and the card in Notifications. */
export function usePush() {
  const { session, lang, w, snap, prefs, setPrefs } = useApp();
  const me = snap.me?.userId ?? '';
  const [state, setState] = useState<PushState | null>(null);
  const [data, setData] = useState<View_ | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const [s, r] = await Promise.all([pushState(), session.api.get<View_>('/v1/me/push')]);
    setState(s);
    if (r.ok) setData(r.data);
    else setProblem(w.t('notifications.needsConnection'));
  }, [session, w]);
  useEffect(() => void load(), [load]);
  // Allowed or blocked in the browser or the phone meanwhile: only that is looked at, so a choice being made here stays.
  const known = useRef(state);
  known.current = state;
  useEffect(() => onAllowedChange(() => void pushState().then((s) => known.current !== null && s !== known.current && void load())), [load]);
  const here = data?.devices.find((d) => d.here) ?? null;
  // Alerts are on here: known on this device, so it can say so once if the phone or browser takes them away.
  const works = state === 'on' && !!here;
  useEffect(() => {
    if (works && (!prefs.alerts?.on || prefs.alerts.told || prefs.alerts.noService)) setPrefs({ alerts: { ...prefs.alerts, on: true, told: false, noService: false } });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [works]);
  const seen: PushState | null = state === 'on' && data && !here ? 'off' : state;
  const send = async (path: string, body: object) => {
    const r = await session.api.post<View_>(path, body);
    if (r.ok) {
      setData(r.data);
      setRingPrefs(r.data.prefs);
    }
    setProblem(r.ok ? null : (r.message ?? w.t('push.failed')));
    return r.ok;
  };
  return {
    // On only when both the device and YuhShi say so.
    state: seen === 'off' && prefs.alerts?.noService ? ('noService' as const) : seen, data, problem, busy, send, again: () => { setProblem(null); void load(); },
    turnOn: async () => {
      if (!data) return false;
      setBusy(true);
      setProblem(null);
      try {
        const a = await pushOn(data.key);
        const ok = a ? await send('/v1/me/push/devices', { ...a, lang, discreet: prefs.discreet === true }) : false;
        // What was chosen before alerts were on rings from the first one.
        if (ok) void readChoices(me).then((c) => tellTones(session, c));
        if (!a) setProblem((await pushState()) === 'blocked' ? null : w.t('push.failed'));
        setState(await pushState());
        return ok;
      } catch (e) {
        const none = noAlertService(e) && snap.connection !== 'offline';
        if (none) setPrefs({ alerts: { ...prefs.alerts, noService: true } });
        setProblem(w.t(none ? 'push.noService' : 'push.failed'));
        return false;
      } finally {
        setBusy(false);
      }
    },
    turnOff: async () => {
      setBusy(true);
      // YuhShi forgets the address first, so nothing more is sent even if the browser keeps it.
      if (await send('/v1/me/push/devices/remove', {})) {
        await pushOff().catch(() => undefined);
        setPrefs({ alerts: { ...prefs.alerts, on: false } });
        setState('off');
      }
      setBusy(false);
    },
  };
}

export function PushSettings({ onSounds, onEmails }: { onSounds?: () => void; onEmails?: () => void }) {
  const { w } = useApp();
  const push = usePush();
  const { hours } = useHours();
  const [health, setHealth] = useState<'look' | 'test' | null>(null);
  const [trying, setTrying] = useState(false);
  const { state, data } = push;
  // Shown inside another app, alerts wait for the browser, not for the Home Screen.
  const inside = useInsideName();
  const way = useInstallWay();
  if (!data || !state) return <Section title={w.t('push.title')}>{push.problem ? <Padded><Banner tone="warning" icon="offline" message={push.problem} action={{ label: w.t('common.tryAgain'), onPress: push.again }} testID="push-offline" /></Padded> : <Skeleton shape="list" rows={2} />}</Section>;
  const p = data.prefs;
  const mode = p.mode ?? 'everything';
  const set = (x: object) => void push.send('/v1/me/push/prefs', x);
  const holiday = p.holidayUntil && Date.parse(p.holidayUntil) > Date.now() ? p.holidayUntil : null;
  const others = data.devices.filter((d) => !d.here);
  const words: WordKey = data.shared ? 'push.shared' : state === 'on' ? 'push.on' : state === 'off' ? 'push.off' : (`push.${state}` as WordKey);
  const elsewhere = !data.shared && inside !== null && state !== 'on';
  const nothing = !data.shared && !elsewhere && state === 'noService';
  const can = !data.shared && !elsewhere && (state === 'on' || state === 'off');
  return (
    <>
      <Section title={w.t('push.title')}>
        <Padded>
          <View style={{ gap: space.md, paddingVertical: space.md }}>
            {nothing ? <NoService push={push} onEmails={onEmails} /> : <Text variant="body.secondary" tone="secondary" accessibilityLiveRegion="polite" testID={`push-${data.shared ? 'shared' : state}`}>{elsewhere ? w.t('inside.alerts', { app: inside }) : w.t(words)}</Text>}
            {state === 'unsupported' && !data.shared && !elsewhere && (way === 'none' || way === 'elsewhere') ? <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="secondary" label={w.t('install.which')} onPress={openInstall} testID="push-which" /></View> : null}
            {elsewhere ? <View style={{ alignItems: 'flex-start' }}><Button size="sm" label={w.t('inside.title')} onPress={openInstall} testID="push-inside" /></View> : null}
            {can ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                {state === 'on' ? (
                  <>
                    <Button size="sm" variant="secondary" label={w.t('push.test')} onPress={() => setHealth('test')} testID="push-test" />
                    <Button size="sm" variant="ghost" label={w.t('push.turnOff')} loading={push.busy} onPress={() => void push.turnOff()} testID="push-turn-off" />
                  </>
                ) : (
                  <Button size="sm" icon="notifications" label={w.t('push.turnOn')} loading={push.busy} onPress={() => void push.turnOn()} testID="push-turn-on" />
                )}
              </View>
            ) : null}
            {push.problem && !nothing ? <Text variant="meta.footnote" tone="secondary" accessibilityLiveRegion="polite" testID="push-note">{push.problem}</Text> : null}
          </View>
        </Padded>
        {can ? <Row icon="play" title={w.t('try.row')} detail={w.t('try.rowHint')} onPress={() => setTrying(true)} testID="push-try" /> : null}
        {trying ? <TryOut push={push} onClose={() => setTrying(false)} /> : null}
        {data.shared || elsewhere || nothing || state === 'unsupported' ? null : <Row icon="notifications" title={w.t('health.title')} detail={w.t('health.row')} onPress={() => setHealth('look')} testID="push-health" />}
        {health ? <AlertHealth push={push} testNow={health === 'test'} onClose={() => setHealth(null)} /> : null}
        {others.length ? <Padded><Text variant="label.control" tone="secondary">{w.t('push.others')}</Text></Padded> : null}
        {others.map((d) => {
          const name = d.name ?? w.t('push.device');
          return <Row key={d.id} icon={d.kind === 'web' ? 'world' : 'notifications'} title={name} trailing={<Button size="sm" variant="ghost" label={w.t('push.stop')} accessibilityLabel={w.t('push.removeFrom', { name })} onPress={() => void push.send('/v1/me/push/devices/remove', { id: d.id })} testID={`push-remove-${d.id}`} />} testID={`push-device-${d.id}`} />;
        })}
        <Padded>
          <View style={{ gap: space.xs, paddingVertical: space.md }}>
            <Text variant="label.control" aria-hidden>{w.t('notice.mode')}</Text>
            <Choice flush layout="list" order={{ fixed: 'scale' }} label={w.t('notice.mode')} options={NOTICE_MODES.map((m) => ({ value: m, label: w.t(`notice.mode.${m}`), hint: w.t(`notice.modeHint.${m}`) }))} value={mode} onChange={(m: NoticeMode) => set({ mode: m })} testID="push-mode" />
            <Text variant="meta.footnote" tone="secondary">{w.t('notice.modeNote')}</Text>
          </View>
        </Padded>
        <Check label={w.t('push.names')} hint={w.t('push.namesHint')} checked={p.names} onChange={(names) => set({ names })} testID="push-names" />
        <ReadyAnswers value={p.answers ?? ANSWERS} onChange={(answers) => set({ answers })} />
        <Check label={w.t('push.sounds')} hint={w.t('push.soundsHint')} checked={p.sounds} onChange={(sounds) => set({ sounds })} testID="push-sounds" />
        <EasierToNotice />
        {dotWorks() ? <Check label={w.t('iconDot.title')} hint={w.t('iconDot.hint')} checked={p.dot !== false} onChange={(dot) => set({ dot })} testID="push-dot" /> : null}
        {p.sounds && onSounds ? <Row icon="sound" title={w.t('tones.title')} detail={w.t('tones.row')} onPress={onSounds} testID="push-tones" /> : null}
        <Check label={w.t('push.quiet')} hint={w.t('push.quietHint')} checked={!!p.quiet} onChange={(on) => set({ quiet: on ? P.quietHours.suggested : null })} testID="push-quiet" />
        {p.quiet ? (
          <Padded>
            <FromTo value={p.quiet} onChange={(quiet) => set({ quiet })} testID="push-quiet" />
          </Padded>
        ) : null}
        <QuietWeek prefs={p} set={set} />
        {p.quiet || p.busy ? (
          <Padded>
            <View style={{ gap: space.xs, paddingVertical: space.md }}>
              <Text variant="label.control" aria-hidden>{w.t('notice.callsQuiet')}</Text>
              <Choice flush layout="list" order={{ fixed: 'scale' }} label={w.t('notice.callsQuiet')} options={CALLS_QUIET.map((c) => ({ value: c, label: w.t(`notice.callsQuiet.${c}`) }))} value={p.callsQuiet ?? 'chosen'} onChange={(c: CallsQuiet) => set({ callsQuiet: c })} testID="push-calls-quiet" />
            </View>
          </Padded>
        ) : null}
      </Section>
      <Section title={w.t('news.title')}>
        <Row icon="mutual-yes" title={w.t('keepAll.title')} detail={w.t('keepAll.row')} onPress={openEveryKeepUp} testID="push-keep-ups" />
        <Padded>
          <View style={{ gap: space.xs, paddingVertical: space.md }}>
            <Text variant="label.control" aria-hidden>{w.t('push.roundUpHour')}</Text>
            <Choice flush order={{ fixed: 'scale' }} label={w.t('push.roundUpHour')} options={hours} value={String(p.roundUpHour)} onChange={(h) => set({ roundUpHour: Number(h) })} testID="push-round-up" />
            <Text variant="label.control" aria-hidden style={{ paddingTop: space.md }}>{w.t('push.holiday')}</Text>
            {holiday ? (
              <View style={{ gap: space.sm, alignItems: 'flex-start' }}>
                <Text variant="body.secondary" tone="secondary" accessibilityLiveRegion="polite" testID="push-holiday-until">{w.t('push.holidayUntil', { date: w.date(holiday, { dateStyle: 'medium' }) })}</Text>
                <Button size="sm" variant="secondary" label={w.t('push.holidayEnd')} onPress={() => set({ holidayUntil: null })} testID="push-holiday-end" />
              </View>
            ) : (
              <Choice flush layout="menu" order={{ fixed: 'scale' }} label={w.t('push.holiday')} options={[{ value: '0', label: w.t('push.holidayOff') }, ...P.holidayDays.map((d) => ({ value: String(d), label: w.t(`push.holidayDays.${d}` as WordKey) }))]} value="0" onChange={(d) => d !== '0' && set({ holidayDays: Number(d) })} testID="push-holiday" />
            )}
          </View>
        </Padded>
      </Section>
    </>
  );
}

/** A call that is easier to notice (registers/calls.v1.json incoming.notice): on this device only, off at the start. */
function EasierToNotice() {
  const { w, prefs, setPrefs, platform } = useApp();
  return (
    <View role="group" aria-label={w.t('easy.title')}>
      {platform.kind === 'web' ? <Check label={w.t('easy.say')} hint={w.t('easy.sayHint')} checked={prefs.callSay === true} onChange={(callSay) => setPrefs({ callSay })} testID="easy-say" /> : null}
      <Check label={w.t('easy.glow')} hint={w.t('easy.glowHint')} checked={prefs.callGlow === true} onChange={(callGlow) => setPrefs({ callGlow })} testID="easy-glow" />
    </View>
  );
}

/** Once, at the top of Notifications, where it makes sense: never a pop-up, and Not now is the end of it on this device. */
export function PushCard({ children }: { /** What may stand here when this card doesn't: one card at a time. */ children?: ReactNode }) {
  const { w, prefs, setPrefs } = useApp();
  // Held here: switching alerts on from the try-out must not take its sheet away before the choices are kept.
  const [trying, setTrying] = useState(false);
  if (!trying && prefs.alerts?.on && !prefs.alerts.told) return <Stopped instead={children} />;
  if (!trying && prefs.pushAsked) return <>{children}</>;
  return <Ask instead={children} trying={trying} setTrying={setTrying} onDone={() => setPrefs({ pushAsked: true })} words={{ title: w.t('push.askTitle'), body: w.t('push.askBody'), on: w.t('push.turnOn'), no: w.t('push.notNow') }} />;
}
/** Alerts were on here and the person didn't switch them off, but they are gone: said once, where the notices are. */
function Stopped({ instead }: { instead: ReactNode }) {
  const { w, prefs, setPrefs } = useApp();
  const push = usePush();
  const [see, setSee] = useState(false);
  const told = () => setPrefs({ alerts: { ...prefs.alerts, on: true, told: true } });
  const gone = push.data && !push.data.shared && (push.state === 'off' || push.state === 'blocked');
  if (!gone && !see) return <>{instead}</>;
  return (
    <Padded>
      {gone ? (
        <View style={{ gap: space.sm, paddingVertical: space.md }} testID="alerts-stopped">
          <Text variant="body.primary" style={{ fontWeight: '700' }}>{w.t('health.stopped')}</Text>
          <Text variant="body.secondary" tone="secondary">{w.t('health.stoppedWhy')}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            <Button size="sm" label={w.t('health.see')} onPress={() => setSee(true)} testID="alerts-stopped-see" />
            <Button size="sm" variant="ghost" label={w.t('health.leave')} onPress={told} testID="alerts-stopped-leave" />
          </View>
        </View>
      ) : null}
      {see ? <AlertHealth push={push} onClose={() => { setSee(false); if (push.state !== 'on') told(); }} /> : null}
    </Padded>
  );
}
function Ask({ onDone, words, instead, trying, setTrying }: { instead: ReactNode; trying: boolean; setTrying: (on: boolean) => void; onDone: () => void; words: { title: string; body: string; on: string; no: string } }) {
  const { w } = useApp();
  const push = usePush();
  if (!push.state || (!push.data && !push.problem)) return null;
  // Refused or blocked while trying: the sheet stays and says so.
  if (!trying && (push.state !== 'off' || !push.data || push.data.shared)) return <>{instead}</>;
  return (
    <Padded>
      <View style={{ gap: space.sm, paddingVertical: space.md }} testID="push-card">
        <Text variant="body.primary" style={{ fontWeight: '700' }}>{words.title}</Text>
        <Text variant="body.secondary" tone="secondary">{push.problem ?? words.body}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          <Button size="sm" label={words.on} loading={push.busy} onPress={() => void push.turnOn().then((ok) => ok && onDone())} testID="push-card-on" />
          <Button size="sm" variant="secondary" label={w.t('try.first')} onPress={() => setTrying(true)} testID="push-card-try" />
          <Button size="sm" variant="ghost" label={words.no} onPress={onDone} testID="push-card-no" />
        </View>
        {trying && push.data ? <TryOut push={push} onClose={() => setTrying(false)} onOn={onDone} /> : null}
      </View>
    </Padded>
  );
}
