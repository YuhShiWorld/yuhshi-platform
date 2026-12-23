import { useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { iconSize, space, touchTarget } from '@yuhshi/tokens';
import { Banner } from './Banner';
import { Button } from './Button';
import { Check } from './Check';
import { Choice } from './Choice';
import { Icon, type IconName } from './Icon';
import { Row } from './Row';
import { Text } from './Text';
import { useTheme } from '../theme';

/**
 * Keep up settings (owner, 2026-12-17, LOCKED under RATING): the one part every "Keeping up" opens, whatever is kept up
 * with. How much (Everything, My choice, Only Live and calls, Nothing: never Highlights, YuhShi never picks), each kind's
 * timing in My choice, the round-up, where notices go, "Let Live through quiet hours", Pause and Stop keeping up.
 * Controlled: the screen keeps the setting and saves it (through the outbox); words come in translated.
 *
 * Lighter (owner, 2026-12-22: "all the details should be made less cumbersome"): a one-line summary first, then each
 * group as one line showing its choice that opens in place (`Choice` drop-downs and folds), so nothing overlaps at any
 * text size. Stop keeping up is `KeepUpStop`, a full-width danger button the sheet keeps in its footer, always on screen.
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
  /** Said when no place is ticked. */
  whereNone: string;
  liveThrough: string;
  liveThroughHint: string;
  pause: string;
  pauseFor: (days: number) => string;
  pausedUntil: string | null;
  resume: string;
  stop: string;
}

const LEVELS: KeepUpValue['level'][] = ['everything', 'choice', 'live-only', 'nothing'];
const TIMINGS = ['now', 'daily', 'weekly', 'off'] as const;
const PLACES = ['phone', 'app', 'letter'] as const;

/** The one line said first: how much, and where it goes. */
export function keepUpSummary(value: KeepUpValue, words: KeepUpWords): string {
  if (value.level === 'nothing') return words.levels.nothing;
  const where = PLACES.filter((p) => value.where.includes(p)).map((p) => words.whereNames[p]);
  return [words.levels[value.level], where.length ? where.join(', ') : words.whereNone].join(' · ');
}

/** One group on one line, its choice at the end; a tap opens it in place. */
function Fold({ label, value, children, testID }: { label: string; value?: string; children: ReactNode | ((close: () => void) => ReactNode); testID: string }) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <View style={{ gap: space.xs }} testID={testID}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        aria-expanded={open}
        accessibilityLabel={value ? `${label}: ${value}` : label}
        onPress={() => setOpen((o) => !o)}
        style={({ pressed }) => ({ minHeight: touchTarget.min, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.sm, opacity: pressed ? 0.7 : 1 })}
        testID={`${testID}-row`}
      >
        <Text variant="label.control" style={{ flexShrink: 1 }}>{label}</Text>
        <View style={{ marginStart: 'auto', flexDirection: 'row', alignItems: 'center', gap: space.xxs, flexShrink: 1 }}>
          {value ? <Text variant="body.secondary" tone="secondary" style={{ flexShrink: 1 }}>{value}</Text> : null}
          <Icon name={open ? 'collapse' : 'expand'} size={iconSize.sm} color={colors.text.secondary} />
        </View>
      </Pressable>
      {open ? <View style={{ gap: space.xs }}>{typeof children === 'function' ? children(() => setOpen(false)) : children}</View> : null}
    </View>
  );
}

/** One choice on one line (its name, then what is chosen); a tap opens its options in place and choosing folds it. */
function Pick<T extends string>({ label, options, value, onChange, testID }: { label: string; options: { value: T; label: string; hint?: string }[]; value: T; onChange: (v: T) => void; testID: string }) {
  return (
    <Fold label={label} value={options.find((o) => o.value === value)?.label ?? ''} testID={`${testID}-fold`}>
      {(close) => <Choice flush layout="full" order={{ fixed: 'scale' }} label={label} options={options} value={value} onChange={(v) => { onChange(v); close(); }} testID={testID} />}
    </Fold>
  );
}

export function KeepUpSettings({ value, onChange, words, onPause, onResume, liveThroughAllowed, testID = 'keepup' }: { value: KeepUpValue; onChange: (v: KeepUpValue) => void; words: KeepUpWords; onPause: (days: number) => void; onResume: () => void; liveThroughAllowed: boolean; testID?: string }) {
  const set = (p: Partial<KeepUpValue>) => onChange({ ...value, ...p });
  const timings = () => TIMINGS.map((t) => ({ value: t, label: words.timing[t] }));
  const where = PLACES.filter((p) => value.where.includes(p)).map((p) => words.whereNames[p]);
  return (
    <View style={{ gap: space.xs }} testID={testID}>
      <Text variant="body.secondary" tone="secondary" accessibilityLiveRegion="polite" testID={`${testID}-summary`}>{keepUpSummary(value, words)}</Text>
      {/* Paused: said first, with Resume, so nobody wonders why nothing arrives. */}
      {words.pausedUntil ? <Banner tone="info" icon="pause" message={words.pausedUntil} action={{ label: words.resume, onPress: onResume }} testID={`${testID}-paused`} /> : null}
      <Pick label={words.howMuch} options={LEVELS.map((l) => ({ value: l, label: words.levels[l], hint: words.levelHints[l] }))} value={value.level} onChange={(level) => set({ level })} testID={`${testID}-level`} />
      {value.level === 'choice' ? (
        <View style={{ gap: space.xxs, paddingStart: space.md }} testID={`${testID}-kinds`}>
          {Object.keys(value.kinds).map((k) => (
            <Pick key={k} label={words.kinds[k] ?? k} options={timings()} value={value.kinds[k] ?? 'off'} onChange={(t) => set({ kinds: { ...value.kinds, [k]: t } })} testID={`${testID}-kind-${k}`} />
          ))}
        </View>
      ) : null}
      {value.level !== 'nothing' ? (
        <>
          <Pick label={words.roundUp} options={(['daily', 'weekly'] as const).map((t) => ({ value: t, label: words.timing[t] }))} value={value.roundUp} onChange={(roundUp) => set({ roundUp })} testID={`${testID}-roundup`} />
          <Fold label={words.where} value={where.length ? where.join(', ') : words.whereNone} testID={`${testID}-where`}>
            {PLACES.map((p) => (
              <Check key={p} label={words.whereNames[p]} checked={value.where.includes(p)} onChange={(on) => set({ where: on ? [...value.where, p] : value.where.filter((x) => x !== p) })} testID={`${testID}-where-${p}`} />
            ))}
          </Fold>
          {liveThroughAllowed || value.liveThroughQuiet ? <Check label={words.liveThrough} hint={words.liveThroughHint} checked={value.liveThroughQuiet} onChange={(liveThroughQuiet) => set({ liveThroughQuiet })} testID={`${testID}-live-through`} /> : null}
        </>
      ) : null}
      {words.pausedUntil ? null : (
        <Fold label={words.pause} testID={`${testID}-pause`}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {[1, 7, 30].map((d) => <Button key={d} size="sm" variant="secondary" label={words.pauseFor(d)} onPress={() => onPause(d)} testID={`${testID}-pause-${d}`} />)}
          </View>
        </Fold>
      )}
    </View>
  );
}

/**
 * Stop keeping up (owner, 2026-12-22: "should be prominent to see"): one full-width danger button, kept in the sheet's
 * footer so it is always whole on the screen. It acts at once; the screen offers Undo for 5 seconds.
 */
export function KeepUpStop({ label, onPress, testID = 'keepup-stop' }: { label: string; onPress: () => void; testID?: string }) {
  return <Button fullWidth variant="destructive" label={label} onPress={onPress} testID={testID} />;
}

/**
 * Alerts (owner, 2026-12-23: "when you click Keep up, you should choose your alert options for that person, example
 * All, None etc ... make them unique to YuhShi. Minimalistic design"): one short list, each choice on one row with its
 * icon and a tick on the one that is set; a tap chooses. "My choice" opens every detail (`KeepUpSettings`), and Stop
 * keeping up is the last row. Opened right after Keep up and from Keeping up, for anything people keep up with.
 */
export type KeepUpAlert = 'everything' | 'essentials' | 'videos' | 'yarns' | 'live-only' | 'daily' | 'weekly' | 'quiet' | 'nothing' | 'choice';
export const KEEP_UP_ALERT_ICONS: Record<KeepUpAlert, IconName> = { everything: 'notifications', essentials: 'fusion', videos: 'video', yarns: 'time-capsule', 'live-only': 'live', daily: 'sunrise', weekly: 'events', quiet: 'sound-off', nothing: 'hide', choice: 'settings' };

export function KeepUpAlerts({ choices, value, onChoose, words, onStop, testID = 'keepup-alerts' }: {
  choices: readonly KeepUpAlert[];
  value: KeepUpAlert;
  onChoose: (a: KeepUpAlert) => void;
  words: { label: string; names: Record<KeepUpAlert, string>; hints: Record<KeepUpAlert, string>; stop: string };
  onStop: () => void;
  testID?: string;
}) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={words.label} testID={testID} {...({ dataSet: { menu: 'keepup-alerts', order: 'scale' } } as object)}>
      {choices.map((a) => (
        <Row key={a} icon={KEEP_UP_ALERT_ICONS[a]} title={words.names[a]} detail={words.hints[a]} chosen={a === value} onPress={() => onChoose(a)} testID={`${testID}-${a}`} />
      ))}
      <Row icon="leave" danger action title={words.stop} onPress={onStop} testID={`${testID}-stop`} />
    </View>
  );
}
