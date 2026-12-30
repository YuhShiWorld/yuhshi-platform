/**
 * Can you hear it from the next room? (NOTICE, point 30; registers/notice.v1.json sounds.room.) It rings here after a
 * moment, as it will really ring. The person says whether they heard it; if not, one step that helps, and again. YuhShi
 * can't hear the room and doesn't try: nothing is recorded, kept or sent.
 */
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, View } from 'react-native';
import { notice, type NoticeGroup } from '@yuhshi/registers/notice';
import { space } from '@yuhshi/tokens';
import { Banner, Button, Text } from '@yuhshi/ui';
import { onTestCame } from '../alert-health';
import { AppSheet } from '../components/AppSheet';
import { usePush } from '../components/PushSettings';
import { useApp } from '../context';
import { useBusy } from '../popups';
import { ringRoom, stopTone } from './play';
import { keepScreenOn } from './screen-on';
import type { Choice } from './store';

const R = notice.sounds.room;
type Step = 'ready' | 'soon' | 'rings' | 'ask' | 'heard' | 'missed' | 'stopped' | 'lost';
export type Help = { /** What the button says. */ label: string; /** What was done, said once it is. */ done: string; go: () => Promise<boolean> };

export function RoomTest({ owner, choice, name, group, help, onBack, onClose }: {
  owner: string;
  choice: Choice;
  /** The sound's name. */
  name: string;
  group: NoticeGroup;
  /** The one step that helps this sound; null when nothing is left but the device's volume. */
  help: Help | null;
  /** Puts back what was changed here; null while nothing was. */
  onBack: (() => void) | null;
  onClose: () => void;
}) {
  const { w, session, platform } = useApp();
  const device = choice.tone === 'device';
  const push = usePush();
  const off = device && push.state !== null && push.state !== 'on';
  const [step, setStep] = useState<Step>('ready');
  const [left, setLeft] = useState(0);
  const [said, setSaid] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** Each try has its own number: what an older one still says is not heard. */
  const run = useRef(0);
  const under = step === 'soon' || step === 'rings';
  useBusy('room-test', under);
  useEffect(() => (under ? keepScreenOn() : undefined), [under]);
  useEffect(() => () => void ((run.current += 1), stopTone()), []);
  const go = (s: Step) => {
    setStep(s);
    const words = s === 'ask' ? w.t('room.ask') : s === 'soon' ? w.t('room.now') : s === 'stopped' ? w.t('room.stopped') : s === 'lost' ? w.t('room.lost') : null;
    if (words) AccessibilityInfo.announceForAccessibility(words);
  };
  const ring = async (mine: number) => {
    const still = () => run.current === mine;
    go('rings');
    if (!device) return ringRoom(owner, choice, group === 'calls', (whole) => still() && go(whole ? 'ask' : 'stopped'));
    // Only the device can play its own sound: a real alert, sent to this device alone.
    let gone: ReturnType<typeof setTimeout> | undefined;
    const quiet = onTestCame(() => {
      quiet();
      clearTimeout(gone);
      if (still()) setTimeout(() => still() && go('ask'), R.pauseSeconds * 1000);
    });
    gone = setTimeout(() => (quiet(), still() && go('lost')), notice.health.testWaitSeconds * 1000);
    const r = await session.api.post('/v1/me/push/test', { group });
    if (r.ok) return;
    quiet();
    clearTimeout(gone);
    if (still()) go('lost');
  };
  const begin = () => {
    setSaid(null);
    const mine = (run.current += 1);
    stopTone();
    const at = Date.now() + R.delaySeconds * 1000;
    setLeft(R.delaySeconds);
    go('soon');
    const tick = () => {
      if (run.current !== mine) return;
      const s = Math.ceil((at - Date.now()) / 1000);
      if (s <= 0) return void ring(mine);
      setLeft(s);
      setTimeout(tick, Math.max(50, (at - Date.now()) % 1000));
    };
    tick();
  };
  const stop = () => {
    run.current += 1;
    stopTone();
    setStep('ready');
  };
  const change = async () => {
    if (!help) return;
    setBusy(true);
    const { done } = help;
    const ok = await help.go();
    setBusy(false);
    setSaid(ok ? done : w.t('tone.notSaved'));
    if (ok) setStep('ready');
  };
  const again = <Button label={w.t('room.again')} onPress={begin} testID="room-again" />;
  const footer = off ? undefined : step === 'ready' ? <Button label={w.t('room.start')} onPress={begin} testID="room-start" />
    : under ? <Button variant="secondary" label={w.t('room.stop')} onPress={stop} testID="room-stop" />
    : step === 'ask' ? (
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        <Button label={w.t('room.yes')} onPress={() => setStep('heard')} testID="room-yes" />
        <Button variant="secondary" label={w.t('room.no')} onPress={() => setStep('missed')} testID="room-no" />
      </View>
    ) : step === 'heard' ? <Button label={w.t('yuhcheck.done')} onPress={onClose} testID="room-done" />
    : step === 'missed' && help ? (
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        <Button label={help.label} loading={busy} onPress={() => void change()} testID="room-help" />
        <Button variant="secondary" label={w.t('room.again')} onPress={begin} testID="room-again" />
      </View>
    ) : again;
  return (
    <AppSheet open title={w.t('room.title')} onClose={onClose} testID="room-test" footer={footer}>
      <View style={{ gap: space.md, paddingBottom: space.md }} testID={`room-step-${step}`}>
        {said ? <Banner tone="success" icon="check" message={said} testID="room-said" /> : null}
        {off ? <Text variant="body.primary" testID="room-off">{w.t('room.off')}</Text>
          : step === 'ready' ? (
            <>
              <Text variant="body.primary">{w.t('room.how', { sound: name, seconds: w.number(R.delaySeconds) })}</Text>
              <Text variant="body.secondary" tone="secondary">{w.t('room.where')}</Text>
            </>
          ) : step === 'soon' ? (
            <>
              <Text variant="body.primary">{w.t('room.now')}</Text>
              <Text variant="display.hero" accessibilityLabel={w.t('room.left', { seconds: w.number(left) })} testID="room-left">{w.number(left)}</Text>
            </>
          ) : step === 'rings' ? <Text variant="body.primary" testID="room-ringing">{w.t(device ? 'room.sent' : 'room.ringing')}</Text>
          : step === 'ask' ? <Text variant="body.primary">{w.t('room.ask')}</Text>
          : step === 'heard' ? <Text variant="body.primary" testID="room-good">{w.t('room.heard', { sound: name })}</Text>
          : step === 'missed' ? (
            <>
              <Text variant="body.primary">{w.t('room.volume')}</Text>
              <Text variant="body.secondary" tone="secondary" testID="room-next">{help ? w.t('room.orElse') : w.t('room.furthest', { sound: name })}</Text>
              {help && device && platform.kind === 'web' ? <Text variant="body.secondary" tone="secondary">{w.t('tones.web')}</Text> : null}
            </>
          ) : <Text variant="body.primary" testID="room-problem">{w.t(step === 'lost' ? 'room.lost' : 'room.stopped')}</Text>}
        {onBack && !under && step !== 'ask' ? <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="ghost" icon="undo" label={w.t('tones.putBack')} onPress={() => { onBack(); setSaid(null); setStep('ready'); }} testID="room-back" /></View> : null}
      </View>
    </AppSheet>
  );
}
