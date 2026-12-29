/**
 * What you hear from a YuhKin, a YuhSpace, a YuhShi Course, a shop, a YuhTopic, a place or a YuhBlog topic (Keep up
 * settings, section 1, LOCKED; build session M1): inside the same sheet as for people, with only the choices and kinds
 * that mean something for it. One in which you are is left on its own page, so it has no Stop here.
 */
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { isPaused, keepUp, type KeepUpPreset, type KeepUpSetting, type KeepUpTiming, type KeepUpWhere } from '@yuhshi/registers/keepup';
import { applyThing, byBeingIn, isStopped, push, thingKinds, thingPreset, thingPresets, thingStart, type ThingTarget } from '@yuhshi/registers/push';
import { space } from '@yuhshi/tokens';
import { Banner, Button, Check, Choice, KEEP_UP_ALERT_ICONS, Row, Text } from '@yuhshi/ui';
import { useApp } from '../context';
import { hydrateKeepUps, onKeepUpSettings, openKeepUpSettings, setKnown, settingOf } from './KeepUp';

const OWN_HINTS: readonly string[] = ['essentials', 'live-only', 'daily', 'weekly', 'choice'];
export function thingChoiceWords(t: ThingTarget, p: KeepUpPreset): { name: WordKey; hint: WordKey } {
  return { name: (p === 'live-only' ? 'things.live-only' : `keepUpAlerts.${p}`) as WordKey, hint: (t === 'kin' && p === 'essentials' ? 'things.hint.kinEssentials' : OWN_HINTS.includes(p) ? `things.hint.${p}` : `keepUpAlerts.hint.${p}`) as WordKey };
}

export function ThingAlerts({ target, details, onDetails, name, value, onChange, onClose, onStop }: { target: ThingTarget; /** My choice: every kind, where, and pause. */ details: boolean; onDetails: (on: boolean) => void; name: string; value: KeepUpSetting; onChange: (s: KeepUpSetting) => void; onClose: () => void; onStop: () => void }) {
  const { w } = useApp();
  const chosen = thingPreset(target, value);
  const paused = isPaused(value, new Date());
  const until = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString();
  const pause = value.level === 'nothing' ? null : paused ? (
    <View style={{ paddingVertical: space.sm }}><Banner tone="info" icon="pause" message={w.t('keepUpSettings.pausedUntil', { date: w.date(value.pausedUntil!, { dateStyle: 'medium' }) })} action={{ label: w.t('keepUpSettings.resume'), onPress: () => onChange({ ...value, pausedUntil: null }) }} testID="thing-paused" /></View>
  ) : (
    <View style={{ gap: space.sm, paddingVertical: space.md }}>
      <Text variant="label.control" accessibilityRole="header">{w.t('keepUpSettings.pause')}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        {keepUp.pauseDays.map((d) => <Button key={d} size="sm" variant="secondary" label={w.tn('keepUpSettings.pauseFor', d)} onPress={() => onChange({ ...value, pausedUntil: until(d) })} testID={`thing-pause-${d}`} />)}
      </View>
    </View>
  );
  if (details)
    return (
      <View testID="thing-details">
        <Row icon="back" title={w.t('keepUpAlerts.back')} onPress={() => onDetails(false)} testID="thing-back" />
        <View style={{ gap: space.md, paddingTop: space.md }}>
          {thingKinds(target).map((k) => (
            <View key={k} style={{ gap: space.xs }}>
              <Text variant="label.control" aria-hidden>{w.t(`keepUpSettings.kind.${k}` as WordKey)}</Text>
              <Choice flush layout="menu" order={{ fixed: 'scale' }} label={w.t(`keepUpSettings.kind.${k}` as WordKey)} value={value.level === 'everything' ? 'now' : (value.kinds[k] ?? 'off')} options={([...keepUp.timing, 'off'] as (KeepUpTiming | 'off')[]).map((t) => ({ value: t, label: w.t(`keepUpSettings.timing.${t}` as WordKey) }))} onChange={(t) => onChange({ ...value, level: 'choice', kinds: { ...Object.fromEntries(thingKinds(target).map((x) => [x, value.level === 'everything' ? 'now' : (value.kinds[x] ?? 'off')])), [k]: t as KeepUpTiming | 'off' } })} testID={`thing-kind-${k}`} />
            </View>
          ))}
          <Text variant="label.control" accessibilityRole="header">{w.t('keepUpSettings.where')}</Text>
        </View>
        {(keepUp.where as readonly KeepUpWhere[]).map((p) => <Check key={p} flush label={w.t(`keepUpSettings.where.${p}` as WordKey)} checked={value.where.includes(p)} onChange={(on) => onChange({ ...value, where: on ? [...value.where, p] : value.where.filter((x) => x !== p) })} testID={`thing-where-${p}`} />)}
        {pause}
      </View>
    );
  return (
    <View testID="thing-alerts">
      {paused ? pause : null}
      <View accessibilityRole="radiogroup" accessibilityLabel={w.t('keepUpAlerts.title', { name })} {...({ dataSet: { menu: 'thing-alerts', order: 'scale' } } as object)}>
        {thingPresets(target).map((p) => {
          const say = thingChoiceWords(target, p);
          return <Row key={p} icon={KEEP_UP_ALERT_ICONS[p as keyof typeof KEEP_UP_ALERT_ICONS]} title={w.t(say.name)} detail={w.t(say.hint)} chosen={p === chosen} onPress={() => { onChange(applyThing(target, p, value)); if (p === 'choice') onDetails(true); else onClose(); }} testID={`thing-${p}`} />;
        })}
        {byBeingIn(target) ? null : <Row icon="leave" danger action title={w.t('keepUpSettings.stop')} onPress={onStop} testID="thing-stop" />}
      </View>
      {paused ? null : pause}
    </View>
  );
}

/** Its setting as known here, kept fresh. `kept`: chosen ones only count once they have a setting that isn't stopped. */
export function useThing(target: ThingTarget, id: string): { setting: KeepUpSetting; kept: boolean } {
  const { session } = useApp();
  const [, again] = useState(0);
  useEffect(() => onKeepUpSettings(() => again((n) => n + 1)), []);
  useEffect(() => void hydrateKeepUps(session), [session]);
  const s = settingOf(target, id);
  return { setting: s ?? thingStart(target), kept: byBeingIn(target) || (!!s && !isStopped(s)) };
}
const nothing = () => undefined;
export const openThingAlerts = (target: ThingTarget, id: string, name: string) => openKeepUpSettings({ target, targetId: id, name, hide: nothing, restore: nothing });

/** On the page of a YuhKin, a YuhSpace or a YuhShi Course someone is in: the way to what they hear from it. */
export function ThingAlertsButton({ target, id, name }: { target: ThingTarget; id: string; name: string }) {
  const { w } = useApp();
  return <Button size="sm" variant="secondary" icon="notifications" label={w.t('things.hear')} accessibilityLabel={w.t('keepUpAlerts.title', { name })} onPress={() => openThingAlerts(target, id, name)} testID={`thing-hear-${target}`} />;
}

/** Keep up with a shop, a YuhTopic, a place or a YuhBlog topic: at once, then what you hear, like with people. */
export function KeepUpThing({ target, id, name, named = false }: { target: ThingTarget; id: string; name: string; /** Where it isn't clear with whom: the name is on the button. */ named?: boolean }) {
  const { w, session, snap } = useApp();
  const { kept } = useThing(target, id);
  const me = snap.me?.userId;
  if (!me) return null;
  const press = () => {
    if (!kept) startThing(session, me, target, id);
    openThingAlerts(target, id, name);
  };
  return <Button size="sm" {...(named ? { variant: 'secondary' as const } : {})} selected={kept} icon={kept ? 'check' : 'add'} label={kept ? w.t('things.keepingUp') : named ? w.t('things.keepUpWith', { name }) : w.t('things.keepUp')} accessibilityLabel={w.t(kept ? 'things.keepingUpWith' : 'things.keepUpWith', { name })} onPress={press} testID={`thing-keep-${target}`} />;
}
export function startThing(session: ReturnType<typeof useApp>['session'], me: string, target: ThingTarget, id: string): void {
  const setting = thingStart(target);
  setKnown(target, id, setting);
  void session.queue('keep_up.settings_set', me, { target, targetId: id, setting }, 'essential');
}
export const MOST_THINGS = push.things.most;
