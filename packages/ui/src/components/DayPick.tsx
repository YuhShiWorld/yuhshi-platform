/**
 * Choosing a day or a time (owner, 2026-12-29: "Why not make calendar rather than such long list for date? ... This should
 * apply across the entire YuhShi ecosystem", and "You should be able to directly select any year or month as well as you can
 * use the month forward or backward option"). Closed it is one field; open, one month or the hours of a day, all in view,
 * never a list to scroll. The month and the year at the top open the twelve months and the years to choose from. Two days that belong together (a first and a last) stand side by side and share one calendar.
 */
import { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, View } from 'react-native';
import { borderWidth, control, iconSize, parts, radius, space, touchTarget } from '@yuhshi/tokens';
import { dayKey, monthOpen, monthsOn, monthWeeks, nearestMonth, YEARS_SHOWN, yearsWith } from '@yuhshi/registers/day-grid';
import { useNeeded } from '../needs';
import { useTheme } from '../theme';
import { Icon } from './Icon';
import { IconButton } from './IconButton';
import { Text } from './Text';

export { monthWeeks };

/** Arrow keys move in the grid, for a keyboard and a TV remote. */
const arrows = (across: number, rtl: boolean, page?: (by: number, year: boolean) => void): object =>
  Platform.OS !== 'web' ? {} : {
    onKeyDown: (e: { key: string; shiftKey: boolean; preventDefault: () => void; currentTarget: unknown; target: unknown }) => {
      if (page && (e.key === 'PageUp' || e.key === 'PageDown')) return e.preventDefault(), page(e.key === 'PageUp' ? -1 : 1, e.shiftKey);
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
export function FoldField({ label, empty = label, text, open, onPress, basis = 'auto', error, testID }: { label: string; /** What the field says while nothing is chosen. */ empty?: string; text: string | null; open: boolean; onPress: () => void; basis?: 0 | 'auto'; error?: string | undefined; testID?: string | undefined }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: basis, minWidth: 0, gap: space.sm }}>
      <Text variant={control.label} aria-hidden>{label}</Text>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} aria-expanded={open} accessibilityLabel={[text ? `${label}: ${text}` : label, error].filter(Boolean).join('. ')} aria-invalid={error ? true : undefined} onPress={onPress} testID={testID ? `${testID}-menu` : undefined}
        style={({ pressed }) => ({ minHeight: control.height, borderRadius: control.radius, borderWidth: control.borderWidth, borderColor: error ? colors.state.error.text : open ? colors.brand.text : colors.border.control, paddingHorizontal: control.paddingInline, paddingVertical: space.xs, flexDirection: 'row', alignItems: 'center', gap: space.xs, backgroundColor: pressed ? colors.background.secondary : 'transparent' })}>
        <View style={{ flex: 1, minWidth: 0 }}><Text variant="body.primary" tone={text ? 'primary' : 'secondary'}>{text ?? empty}</Text></View>
        <Icon name={open ? 'collapse' : 'expand'} size={iconSize.md} color={open ? colors.brand.text : colors.text.secondary} />
      </Pressable>
      {error ? (
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.xs }} testID={testID ? `${testID}-error` : undefined}>
          <View style={{ marginTop: space.xxs }}><Icon name="failed" size={16} color={colors.state.error.text} /></View>
          <Text variant={control.hint} color={colors.state.error.text} style={{ flexShrink: 1 }}>{error}</Text>
        </View>
      ) : null}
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
  /** A day long ago (a birth date): it opens on the years round this one, then the month, then the day. */
  yearsFrom?: number;
  error?: string | undefined;
  testID?: string;
}
export interface DayWords {
  choose: string;
  previous: string;
  next: string;
  /** Back and forward while the months of a year, or the years, are shown. */
  previousYear: string;
  nextYear: string;
  previousYears: string;
  nextYears: string;
  chooseMonth: string;
  chooseYear: string;
  /** The first day of the week: 0 Sunday to 6 Saturday. */
  weekStart: number;
  /** The year is said before the month in this language. */
  yearFirst: boolean;
  /** A weekday's short name and full name, 0 Sunday to 6 Saturday. */
  weekday: (d: number) => { short: string; long: string };
  month: (year: number, month: number) => { short: string; long: string; whole: string };
  year: (year: number) => string;
  /** A chosen day in the field, and a whole day read aloud. */
  short: (day: string) => string;
  long: (day: string) => string;
  number: (n: number) => string;
}
type View3 = 'days' | 'months' | 'years';

const rowsOf = <T,>(all: readonly T[], across: number): Array<Array<T | undefined>> => Array.from({ length: Math.ceil(all.length / across) }, (_, i) => Array.from({ length: across }, (_x, k) => all[i * across + k]));

/** The month or the year at the top of the calendar: a tap opens all of them. Plain words where there is only one. */
function Turn({ label, said, open, only, onPress, testID }: { label: string; said: string; open: boolean; only: boolean; onPress: () => void; testID?: string | undefined }) {
  const { colors } = useTheme();
  if (only) return <View style={{ minHeight: touchTarget.min, justifyContent: 'center', paddingHorizontal: space.xs }}><Text variant="body.primary" style={{ fontWeight: '700' }}>{label}</Text></View>;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={said} accessibilityState={{ expanded: open }} aria-expanded={open} onPress={onPress} testID={testID}
      style={({ pressed }) => ({ minHeight: touchTarget.min, minWidth: touchTarget.min, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.xxs, paddingHorizontal: space.sm, borderRadius: radius.full, backgroundColor: open || pressed ? colors.background.secondary : 'transparent' })}>
      <Text variant="body.primary" style={{ fontWeight: '700' }}>{label}</Text>
      <Icon name={open ? 'collapse' : 'expand'} size={iconSize.sm} color={open ? colors.brand.text : colors.text.secondary} />
    </Pressable>
  );
}

function YearCells({ years, on, now, words, across, onPick, testID }: { years: readonly number[]; on: number | null; now: number; words: Pick<DayWords, 'year'>; across: number; onPick: (y: number) => void; testID?: string | undefined }) {
  return <>{rowsOf(years, across).map((row, i) => <View key={i} style={{ flexDirection: 'row' }}>{row.map((y, k) => (y === undefined ? <View key={k} style={{ flex: 1 }} /> : <Cell key={y} label={words.year(y)} said={words.year(y)} on={y === on} today={y === now} onPress={() => onPick(y)} testID={testID ? `${testID}-y-${y}` : undefined} />))}</View>)}</>;
}

export function DayPick({ fields, words, today, stacked = false }: { fields: readonly DayPickField[]; words: DayWords; today: string; /** One under the other, and fewer in a row (very large text). */ stacked?: boolean }) {
  const { colors, rtl } = useTheme();
  const needed = [useNeeded(fields[0]?.testID), useNeeded(fields[1]?.testID)];
  const [open, setOpen] = useState<number | null>(null);
  const [at, setAt] = useState<[number, number]>([2026, 0]);
  const [view, setView] = useState<View3>('days');
  /** Year, month, day in turn: only from a field that starts with the years. */
  const [inTurn, setInTurn] = useState(false);
  const grid = useRef<unknown>(null);
  const turned = useRef(false);
  // After a turn to the months or years, the keyboard goes on from the one that is chosen.
  useEffect(() => {
    if (!turned.current || Platform.OS !== 'web') return;
    turned.current = false;
    const all = grid.current as HTMLElement | null;
    (all?.querySelector<HTMLElement>('[data-cell][aria-pressed="true"]') ?? all?.querySelector<HTMLElement>('[data-cell]:not([aria-disabled="true"])'))?.focus({ preventScroll: true });
  }, [view]);
  const turn = (to: View3) => {
    turned.current = true;
    setView(to);
  };
  const show = (i: number) => {
    if (open === i) return setOpen(null);
    const f = fields[i]!;
    const years = !f.value && f.yearsFrom !== undefined;
    const [y, m] = years ? [f.yearsFrom!, 1] : (f.value ?? (today >= f.min && today <= f.max ? today : f.min)).split('-').map(Number) as [number, number];
    setAt([y, m - 1]);
    setView(years ? 'years' : 'days');
    setInTurn(years);
    setOpen(i);
  };
  const f = open === null ? null : fields[open]!;
  const [y, m] = at;
  const [from, to] = fields.length === 2 ? [fields[0]!.value, fields[1]!.value] : [null, null];
  const step = view === 'days' ? 1 : view === 'months' ? 12 : YEARS_SHOWN * 12;
  /** Where Back or Forward leads, or null where no day can be chosen there. */
  const goes = (by: number): [number, number] | null => {
    if (!f) return null;
    const [a, b] = monthsOn(y, m, by * step);
    if (view === 'years') return yearsWith(a, f.min, f.max).length ? [a, b] : null;
    if (view === 'months') return a >= Number(f.min.slice(0, 4)) && a <= Number(f.max.slice(0, 4)) ? [a, b] : null;
    return monthOpen(a, b, f.min, f.max) ? [a, b] : null;
  };
  const go = (by: number) => {
    const next = goes(by);
    if (next) setAt(next);
  };
  const page = (by: number, year: boolean) => {
    if (!f || view !== 'days') return go(by);
    setAt(nearestMonth(...monthsOn(y, m, by * (year ? 12 : 1)), f.min, f.max));
  };
  const label = (by: 'previous' | 'next') => words[view === 'days' ? by : view === 'months' ? (`${by}Year` as const) : (`${by}Years` as const)];
  const id = (x: string) => (f?.testID ? `${f.testID}-${x}` : undefined);
  const oneYear = !!f && f.min.slice(0, 4) === f.max.slice(0, 4);
  const shown = f ? yearsWith(y, f.min, f.max) : [];
  const tops = f ? [
    <Turn key="m" label={words.month(y, m)[stacked ? 'short' : 'long']} said={`${words.chooseMonth}: ${words.month(y, m).long}`} open={view === 'months'} only={f.min.slice(0, 7) === f.max.slice(0, 7)} onPress={() => turn(view === 'months' ? 'days' : 'months')} testID={id('month')} />,
    <Turn key="y" label={words.year(y)} said={`${words.chooseYear}: ${words.year(y)}`} open={view === 'years'} only={oneYear} onPress={() => turn(view === 'years' ? 'days' : 'years')} testID={id('year')} />,
  ] : [];
  return (
    <View style={{ gap: space.sm }}>
      <View style={{ flexDirection: stacked ? 'column' : 'row', gap: space.md }}>
        {fields.map((x, i) => <FoldField key={x.label} label={x.label} empty={words.choose} text={x.value ? words.short(x.value) : (x.none?.label ?? null)} open={open === i} onPress={() => show(i)} basis={stacked ? 'auto' : 0} error={x.error ?? needed[i]} testID={x.testID} />)}
      </View>
      {f ? (
        <View ref={grid as never} testID={f.testID} accessibilityLabel={f.label} {...arrows(view === 'days' ? 7 : view === 'months' ? parts.dayPick.months : stacked ? parts.dayPick.yearsWide : parts.dayPick.years, rtl, page)}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
            <IconButton icon="back" accessibilityLabel={label('previous')} disabled={!goes(-1)} onPress={() => go(-1)} testID={id('previous')} />
            {/* What the arrows and a turn lead to is said once it is there. */}
            <View accessibilityLiveRegion="polite" style={{ flex: 1, minWidth: 0, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center' }}>
              {view === 'years' ? (
                <Turn label={shown.length > 1 ? `${words.year(shown[0]!)} – ${words.year(shown.at(-1)!)}` : words.year(y)} said={words.chooseYear} open only={inTurn} onPress={() => turn('days')} testID={id('year')} />
              ) : view === 'months' ? tops[1] : words.yearFirst ? [tops[1], tops[0]] : tops}
            </View>
            <IconButton icon="forward" accessibilityLabel={label('next')} disabled={!goes(1)} onPress={() => go(1)} testID={id('next')} />
          </View>
          {view === 'years' ? (
            <YearCells years={shown} on={f.value ? Number(f.value.slice(0, 4)) : inTurn ? null : y} now={Number(today.slice(0, 4))} words={words} across={stacked ? parts.dayPick.yearsWide : parts.dayPick.years} testID={f.testID}
              onPick={(year) => { setAt(nearestMonth(year, m, f.min, f.max)); turn(inTurn ? 'months' : 'days'); }} />
          ) : view === 'months' ? (
            rowsOf(Array.from({ length: 12 }, (_, i) => i), parts.dayPick.months).map((row, i) => (
              <View key={i} style={{ flexDirection: 'row' }}>
                {row.map((k) => <Cell key={k} label={words.month(y, k!).short} said={words.month(y, k!).whole} on={inTurn ? false : k === m} today={today.slice(0, 7) === dayKey(y, k!, 1).slice(0, 7)} off={!monthOpen(y, k!, f.min, f.max)} onPress={() => { setAt([y, k!]); setInTurn(false); turn('days'); }} testID={id(`m-${k! + 1}`)} />)}
              </View>
            ))
          ) : (
            <>
              <View style={{ flexDirection: 'row' }}>
                {Array.from({ length: 7 }, (_, i) => words.weekday((words.weekStart + i) % 7)).map((d) => (
                  <View key={d.long} accessible accessibilityLabel={d.long} style={{ flex: 1, minWidth: 0, paddingVertical: space.xs }}><Text variant="meta.footnote" tone="secondary" align="center">{d.short}</Text></View>
                ))}
              </View>
              {/* Weeks that are wholly over, or too far ahead, take no room. */}
              {monthWeeks(y, m, words.weekStart).filter((week) => week.some((d) => d && d >= f.min && d <= f.max)).map((week, i) => (
                <View key={i} style={{ flexDirection: 'row' }}>
                  {week.map((d, k) => (d ? (
                    <Cell key={d} label={words.number(Number(d.slice(8)))} said={words.long(d)} on={d === f.value || (fields.length === 2 && (d === from || d === to))} today={d === today} between={!!from && !!to && d > from && d < to} off={d < f.min || d > f.max || (!!f.only && !f.only.has(d))} onPress={() => { f.onChange(d); setOpen(null); }} testID={id(d)} />
                  ) : <View key={k} style={{ flex: 1 }} />))}
                </View>
              ))}
            </>
          )}
          {f.none ? <Without label={f.none.label} onPress={() => { f.none!.onPress(); setOpen(null); }} testID={id('none')} /> : null}
        </View>
      ) : null}
    </View>
  );
}

function Without({ label, onPress, testID }: { label: string; onPress: () => void; testID?: string | undefined }) {
  const { colors } = useTheme();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} testID={testID} style={({ pressed }) => ({ minHeight: touchTarget.min, justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
      <Text variant="body.primary" align="center" color={colors.brand.text} style={{ fontWeight: '700' }}>{label}</Text>
    </Pressable>
  );
}

/** A year alone (when a piece of work was made): the same field and the same years. */
export function YearPick({ label, value, onChange, min, max, none, words, wide = false, error, testID }: { label: string; value: number | null; onChange: (year: number) => void; min: number; max: number; none?: { label: string; onPress: () => void }; words: Pick<DayWords, 'year' | 'chooseYear' | 'previousYears' | 'nextYears'>; /** Fewer in a row (very large text). */ wide?: boolean; error?: string | undefined; testID?: string }) {
  const { rtl } = useTheme();
  const needed = useNeeded(testID);
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(max);
  const [a, b] = [`${min}-01-01`, `${max}-12-31`];
  const shown = yearsWith(at, a, b);
  const across = wide ? parts.dayPick.yearsWide : parts.dayPick.years;
  const more = (by: number) => yearsWith(at + by * YEARS_SHOWN, a, b).length > 0;
  return (
    <View style={{ gap: space.sm }}>
      <View style={{ flexDirection: 'column' }}><FoldField label={label} empty={words.chooseYear} text={value ? words.year(value) : null} open={open} onPress={() => { setAt(value ?? max); setOpen(!open); }} error={error ?? needed} testID={testID} /></View>
      {open ? (
        <View testID={testID} accessibilityLabel={label} {...arrows(across, rtl, (by) => more(by) && setAt(at + by * YEARS_SHOWN))}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
            <IconButton icon="back" accessibilityLabel={words.previousYears} disabled={!more(-1)} onPress={() => setAt(at - YEARS_SHOWN)} testID={testID ? `${testID}-previous` : undefined} />
            <View style={{ flex: 1, minWidth: 0 }} accessibilityLiveRegion="polite"><Text variant="body.primary" align="center" style={{ fontWeight: '700' }}>{`${words.year(shown[0]!)} – ${words.year(shown.at(-1)!)}`}</Text></View>
            <IconButton icon="forward" accessibilityLabel={words.nextYears} disabled={!more(1)} onPress={() => setAt(at + YEARS_SHOWN)} testID={testID ? `${testID}-next` : undefined} />
          </View>
          <YearCells years={shown} on={value} now={max} words={words} across={across} onPick={(y) => { onChange(y); setOpen(false); }} testID={testID} />
          {none ? <Without label={none.label} onPress={() => { none.onPress(); setOpen(false); }} testID={testID ? `${testID}-none` : undefined} /> : null}
        </View>
      ) : null}
    </View>
  );
}

export interface TimeWords {
  choose: string;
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
      <View style={{ flexDirection: 'column' }}><FoldField label={label} empty={words.choose} text={value ? words.time(value) : null} open={open} onPress={() => setOpen(!open)} basis="auto" testID={testID} /></View>
      {open ? (
        <View testID={testID} accessibilityLabel={label} {...arrows(across, rtl)}>
          {grid(hours, (h) => <Cell key={h} label={words.hour(`${h}:00`)} said={words.hour(`${h}:00`)} on={h === hour} onPress={() => { onChange(of(h)[0]!); if (of(h).length === 1) setOpen(false); }} testID={testID ? `${testID}-h-${h}` : undefined} />)}
          {hour && of(hour).length > 1 ? <View style={{ paddingTop: space.sm }}>{grid(of(hour), (t) => <Cell key={t} label={`:${t.slice(3).replace(/\d/g, (n) => words.number(Number(n)))}`} said={words.time(t)} on={t === value} onPress={() => { onChange(t); setOpen(false); }} testID={testID ? `${testID}-${t}` : undefined} />)}</View> : null}
        </View>
      ) : null}
    </View>
  );
}
