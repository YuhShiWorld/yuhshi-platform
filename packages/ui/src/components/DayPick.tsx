/**
 * Choosing a day or a time (owner, 2026-12-29: "Why not make calendar rather than such long list for date? ... This should
 * apply across the entire YuhShi ecosystem"). Closed it is one field; open, one month or the hours of a day, all in view,
 * never a list to scroll. Two days that belong together (a first and a last) stand side by side and share one calendar.
 */
import { useState } from 'react';
import { Platform, Pressable, View } from 'react-native';
import { borderWidth, control, iconSize, parts, radius, space, touchTarget } from '@yuhshi/tokens';
import { useTheme } from '../theme';
import { Icon } from './Icon';
import { IconButton } from './IconButton';
import { Text } from './Text';

const pad = (n: number) => String(n).padStart(2, '0');
const key = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;

/** The weeks of a month, from the reader's first day of the week (0 Sunday to 6 Saturday); null before the first and after the last day. */
export function monthWeeks(year: number, month: number, first: number): Array<Array<string | null>> {
  const lead = (new Date(Date.UTC(year, month, 1)).getUTCDay() - first + 7) % 7;
  const days = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const all: Array<string | null> = [...Array.from({ length: lead }, () => null), ...Array.from({ length: days }, (_, i) => key(year, month, i + 1))];
  while (all.length % 7) all.push(null);
  return Array.from({ length: all.length / 7 }, (_, i) => all.slice(i * 7, i * 7 + 7));
}

/** Arrow keys move in the grid, for a keyboard and a TV remote. */
const arrows = (across: number, rtl: boolean): object =>
  Platform.OS !== 'web' ? {} : {
    onKeyDown: (e: { key: string; preventDefault: () => void; currentTarget: unknown; target: unknown }) => {
      const by = { ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1, ArrowDown: across, ArrowUp: -across }[e.key];
      if (!by) return;
      const all = [...(e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('[data-cell]')];
      const at = all.indexOf(e.target as HTMLElement);
      if (at < 0) return;
      e.preventDefault();
      for (let i = at + by; i >= 0 && i < all.length; i += by) if (all[i]!.getAttribute('aria-disabled') !== 'true') return all[i]!.focus();
    },
  };

/** One field that opens what belongs to it straight under it. */
export function FoldField({ label, text, open, onPress, basis = 'auto', testID }: { label: string; text: string | null; open: boolean; onPress: () => void; basis?: 0 | 'auto'; testID?: string }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: basis, minWidth: 0, gap: space.sm }}>
      <Text variant={control.label} aria-hidden>{label}</Text>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} aria-expanded={open} accessibilityLabel={text ? `${label}: ${text}` : label} onPress={onPress} testID={testID ? `${testID}-menu` : undefined}
        style={({ pressed }) => ({ minHeight: control.height, borderRadius: control.radius, borderWidth: control.borderWidth, borderColor: open ? colors.brand.text : colors.border.control, paddingHorizontal: control.paddingInline, paddingVertical: space.xs, flexDirection: 'row', alignItems: 'center', gap: space.xs, backgroundColor: pressed ? colors.background.secondary : 'transparent' })}>
        <View style={{ flex: 1, minWidth: 0 }}><Text variant="body.primary" tone={text ? 'primary' : 'secondary'}>{text ?? label}</Text></View>
        <Icon name={open ? 'collapse' : 'expand'} size={iconSize.md} color={open ? colors.brand.text : colors.text.secondary} />
      </Pressable>
    </View>
  );
}

function Cell({ label, said, on, off, today, between, onPress, testID }: { label: string; said: string; on: boolean; off?: boolean; today?: boolean; between?: boolean; onPress: () => void; testID?: string }) {
  const { colors } = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={said} accessibilityState={{ selected: on, disabled: !!off }} aria-pressed={on} aria-disabled={off ? true : undefined} disabled={off} onPress={onPress} testID={testID} {...({ dataSet: { cell: '1' } } as object)}
      style={({ pressed }) => ({ flex: 1, minWidth: 0, minHeight: touchTarget.min, alignItems: 'center', justifyContent: 'center', borderRadius: radius.full, borderWidth: borderWidth.control, borderColor: today && !on ? colors.brand.fill : 'transparent', backgroundColor: on ? colors.brand.fill : pressed || between ? colors.background.secondary : 'transparent', opacity: off ? parts.dayPick.off : 1 })}>
      <Text variant="body.primary" align="center" {...(on ? { color: colors.brand.onFill, style: { fontWeight: '700' as const } } : {})}>{label}</Text>
    </Pressable>
  );
}

export interface DayPickField {
  label: string;
  /** YYYY-MM-DD, or null while nothing is chosen. */
  value: string | null;
  onChange: (day: string) => void;
  min: string;
  max: string;
  /** Only these days can be chosen (the days a tutor is free). */
  only?: ReadonlySet<string>;
  /** A choice beside the days, such as "No last day". */
  none?: { label: string; onPress: () => void };
  testID?: string;
}
export interface DayWords {
  previous: string;
  next: string;
  /** The first day of the week: 0 Sunday to 6 Saturday. */
  weekStart: number;
  /** A weekday's short name and full name, 0 Sunday to 6 Saturday. */
  weekday: (d: number) => { short: string; long: string };
  month: (year: number, month: number) => string;
  /** A chosen day in the field, and a whole day read aloud. */
  short: (day: string) => string;
  long: (day: string) => string;
  number: (n: number) => string;
}

export function DayPick({ fields, words, today, stacked = false }: { fields: readonly DayPickField[]; words: DayWords; today: string; /** One under the other (very large text). */ stacked?: boolean }) {
  const { colors, rtl } = useTheme();
  const [open, setOpen] = useState<number | null>(null);
  const [at, setAt] = useState<[number, number]>([2026, 0]);
  const show = (i: number) => {
    if (open === i) return setOpen(null);
    const f = fields[i]!;
    const [y, m] = (f.value ?? (today >= f.min && today <= f.max ? today : f.min)).split('-').map(Number) as [number, number];
    setAt([y, m - 1]);
    setOpen(i);
  };
  const f = open === null ? null : fields[open]!;
  const [y, m] = at;
  const go = (by: number) => {
    const d = new Date(Date.UTC(y, m + by, 1));
    setAt([d.getUTCFullYear(), d.getUTCMonth()]);
  };
  const [from, to] = fields.length === 2 ? [fields[0]!.value, fields[1]!.value] : [null, null];
  return (
    <View style={{ gap: space.sm }}>
      <View style={{ flexDirection: stacked ? 'column' : 'row', gap: space.md }}>
        {fields.map((x, i) => <FoldField key={x.label} label={x.label} text={x.value ? words.short(x.value) : (x.none?.label ?? null)} open={open === i} onPress={() => show(i)} basis={stacked ? 'auto' : 0} testID={x.testID} />)}
      </View>
      {f ? (
        <View testID={f.testID} accessibilityLabel={f.label} {...arrows(7, rtl)}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
            <IconButton icon="back" accessibilityLabel={words.previous} disabled={key(y, m, 1) <= f.min} onPress={() => go(-1)} testID={f.testID ? `${f.testID}-previous` : undefined} />
            <View style={{ flex: 1, minWidth: 0 }} accessibilityLiveRegion="polite"><Text variant="body.primary" align="center" style={{ fontWeight: '700' }}>{words.month(y, m)}</Text></View>
            <IconButton icon="forward" accessibilityLabel={words.next} disabled={key(y, m, 31) >= f.max} onPress={() => go(1)} testID={f.testID ? `${f.testID}-next` : undefined} />
          </View>
          <View style={{ flexDirection: 'row' }}>
            {Array.from({ length: 7 }, (_, i) => words.weekday((words.weekStart + i) % 7)).map((d) => (
              <View key={d.long} accessible accessibilityLabel={d.long} style={{ flex: 1, minWidth: 0, paddingVertical: space.xs }}><Text variant="meta.footnote" tone="secondary" align="center">{d.short}</Text></View>
            ))}
          </View>
          {/* Weeks that are wholly over, or too far ahead, take no room. */}
          {monthWeeks(y, m, words.weekStart).filter((week) => week.some((d) => d && d >= f.min && d <= f.max)).map((week, i) => (
            <View key={i} style={{ flexDirection: 'row' }}>
              {week.map((d, k) => (d ? (
                <Cell key={d} label={words.number(Number(d.slice(8)))} said={words.long(d)} on={d === f.value || (fields.length === 2 && (d === from || d === to))} today={d === today} between={!!from && !!to && d > from && d < to} off={d < f.min || d > f.max || (!!f.only && !f.only.has(d))} onPress={() => { f.onChange(d); setOpen(null); }} testID={f.testID ? `${f.testID}-${d}` : undefined} />
              ) : <View key={k} style={{ flex: 1 }} />))}
            </View>
          ))}
          {f.none ? (
            <Pressable accessibilityRole="button" onPress={() => { f.none!.onPress(); setOpen(null); }} testID={f.testID ? `${f.testID}-none` : undefined} style={({ pressed }) => ({ minHeight: touchTarget.min, justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
              <Text variant="body.primary" align="center" color={colors.brand.text} style={{ fontWeight: '700' }}>{f.none.label}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

export interface TimeWords {
  /** A whole time ("7:15 PM"), and an hour alone ("7 PM"). */
  time: (t: string) => string;
  hour: (t: string) => string;
  number: (n: number) => string;
}
/** A time from those that can be chosen ("HH:MM"): the hour, then its minutes. */
export function TimePick({ label, value, times, onChange, words, wide = false, testID }: { label: string; value: string | null; times: readonly string[]; onChange: (t: string) => void; words: TimeWords; /** Fewer hours in a row (very large text). */ wide?: boolean; testID?: string }) {
  const { rtl } = useTheme();
  const [open, setOpen] = useState(false);
  const hours = [...new Set(times.map((t) => t.slice(0, 2)))];
  const hour = value && times.includes(value) ? value.slice(0, 2) : null;
  const of = (h: string) => times.filter((t) => t.startsWith(`${h}:`));
  const across = wide ? parts.dayPick.hoursWide : parts.dayPick.hours;
  const grid = (all: string[], draw: (x: string) => React.JSX.Element) => Array.from({ length: Math.ceil(all.length / across) }, (_, i) => (
    <View key={i} style={{ flexDirection: 'row' }}>{Array.from({ length: across }, (_x, k) => all[i * across + k]).map((x, k) => (x ? draw(x) : <View key={k} style={{ flex: 1 }} />))}</View>
  ));
  return (
    <View style={{ gap: space.sm }}>
      <View style={{ flexDirection: 'column' }}><FoldField label={label} text={value ? words.time(value) : null} open={open} onPress={() => setOpen(!open)} basis="auto" testID={testID} /></View>
      {open ? (
        <View testID={testID} accessibilityLabel={label} {...arrows(across, rtl)}>
          {grid(hours, (h) => <Cell key={h} label={words.hour(`${h}:00`)} said={words.hour(`${h}:00`)} on={h === hour} onPress={() => { onChange(of(h)[0]!); if (of(h).length === 1) setOpen(false); }} testID={testID ? `${testID}-h-${h}` : undefined} />)}
          {hour && of(hour).length > 1 ? <View style={{ paddingTop: space.sm }}>{grid(of(hour), (t) => <Cell key={t} label={`:${t.slice(3).replace(/\d/g, (n) => words.number(Number(n)))}`} said={words.time(t)} on={t === value} onPress={() => { onChange(t); setOpen(false); }} testID={testID ? `${testID}-${t}` : undefined} />)}</View> : null}
        </View>
      ) : null}
    </View>
  );
}
