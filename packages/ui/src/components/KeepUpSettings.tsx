import { View } from 'react-native';
import { space } from '@yuhshi/tokens';
import { Banner } from './Banner';
import { Button } from './Button';
import { Check } from './Check';
import { Segmented } from './Segmented';
import { Text } from './Text';

/**
 * Keep up settings (owner, 2026-12-17, LOCKED under RATING): the one part every "Keeping up" opens, whatever is kept up
 * with. How much (Everything, My choice, Only Live and calls, Nothing: never Highlights, YuhShi never picks), each kind's
 * timing in My choice, the round-up, where notices go, "Let Live through quiet hours", Pause and Stop keeping up.
 * Controlled: the screen keeps the setting and saves it (through the outbox); words come in translated.
 */
export type KeepUpValue = { level: 'everything' | 'choice' | 'live-only' | 'nothing'; kinds: Record<string, 'now' | 'daily' | 'weekly' | 'off'>; roundUp: 'daily' | 'weekly'; where: ('phone' | 'app' | 'letter')[]; pausedUntil: string | null; liveThroughQuiet: boolean };

export interface KeepUpWords {
  howMuch: string;
  levels: Record<KeepUpValue['level'], string>;
  levelHints: Record<KeepUpValue['level'], string>;
  timing: Record<'now' | 'daily' | 'weekly' | 'off', string>;
  kinds: Record<string, string>;
  roundUp: string;
  where: string;
  whereNames: Record<'phone' | 'app' | 'letter', string>;
  liveThrough: string;
  liveThroughHint: string;
  pause: string;
  pauseFor: (days: number) => string;
  pausedUntil: string | null;
  resume: string;
  stop: string;
}

export function KeepUpSettings({ value, onChange, words, onPause, onResume, onStop, liveThroughAllowed, testID = 'keepup' }: { value: KeepUpValue; onChange: (v: KeepUpValue) => void; words: KeepUpWords; onPause: (days: number) => void; onResume: () => void; onStop: () => void; liveThroughAllowed: boolean; testID?: string }) {
  const set = (p: Partial<KeepUpValue>) => onChange({ ...value, ...p });
  const levels: KeepUpValue['level'][] = ['everything', 'choice', 'live-only', 'nothing'];
  return (
    <View style={{ gap: space.lg }} testID={testID}>
      {/* Paused: said first, with Resume, so nobody wonders why nothing arrives. */}
      {words.pausedUntil ? <Banner tone="info" icon="pause" message={words.pausedUntil} action={{ label: words.resume, onPress: onResume }} testID={`${testID}-paused`} /> : null}
      <View style={{ gap: space.xs }}>
        <Segmented label={words.howMuch} options={levels.map((l) => ({ value: l, label: words.levels[l] }))} value={value.level} onChange={(level) => set({ level })} testID={`${testID}-level`} />
        <Text variant="meta.footnote" tone="secondary">{words.levelHints[value.level]}</Text>
      </View>
      {value.level === 'choice' ? (
        <View style={{ gap: space.md }} testID={`${testID}-kinds`}>
          {Object.keys(value.kinds).map((k) => (
            <Segmented key={k} label={words.kinds[k] ?? k} options={(['now', 'daily', 'weekly', 'off'] as const).map((t) => ({ value: t, label: words.timing[t] }))} value={value.kinds[k] ?? 'off'} onChange={(t) => set({ kinds: { ...value.kinds, [k]: t } })} testID={`${testID}-kind-${k}`} />
          ))}
        </View>
      ) : null}
      {value.level !== 'nothing' ? (
        <>
          <Segmented label={words.roundUp} options={(['daily', 'weekly'] as const).map((t) => ({ value: t, label: words.timing[t] }))} value={value.roundUp} onChange={(roundUp) => set({ roundUp })} testID={`${testID}-roundup`} />
          <View style={{ gap: space.xs }}>
            <Text variant="label.control">{words.where}</Text>
            {(['phone', 'app', 'letter'] as const).map((w) => (
              <Check key={w} label={words.whereNames[w]} checked={value.where.includes(w)} onChange={(on) => set({ where: on ? [...value.where, w] : value.where.filter((x) => x !== w) })} testID={`${testID}-where-${w}`} />
            ))}
          </View>
          {liveThroughAllowed || value.liveThroughQuiet ? <Check label={words.liveThrough} hint={words.liveThroughHint} checked={value.liveThroughQuiet} onChange={(liveThroughQuiet) => set({ liveThroughQuiet })} testID={`${testID}-live-through`} /> : null}
        </>
      ) : null}
      {words.pausedUntil ? null : (
        <View style={{ gap: space.xs }}>
          <Text variant="label.control">{words.pause}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {[1, 7, 30].map((d) => <Button key={d} size="sm" variant="secondary" label={words.pauseFor(d)} onPress={() => onPause(d)} testID={`${testID}-pause-${d}`} />)}
          </View>
        </View>
      )}
      <Button size="sm" variant="ghost" label={words.stop} onPress={onStop} testID={`${testID}-stop`} />
    </View>
  );
}
