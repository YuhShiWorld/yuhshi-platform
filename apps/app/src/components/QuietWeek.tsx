/**
 * Quiet hours by day, and for class or work (NOTICE, point 38; registers/notice.v1.json week). A few people need it, so it
 * is one row and a sheet; each day is one line that opens in place.
 */
import { useState } from 'react';
import { View } from 'react-native';
import { notice as N } from '@yuhshi/registers/notice';
import { quietOn, WEEKDAYS, type PushPrefs, type QuietSpan, type Weekday } from '@yuhshi/registers/push';
import { iconSize, space } from '@yuhshi/tokens';
import { Check, Choice, Icon, Row, Text, useSpacing, useTheme } from '@yuhshi/ui';
import { useApp } from '../context';
import { AppSheet } from './AppSheet';
import { Padded } from './Chrome';

const WORKDAYS = N.week.classOrWork.days as Weekday[];
/** 5 January 2026 was a Monday. */
const dayName = (lang: string, d: Weekday) => new Intl.DateTimeFormat(lang, { weekday: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, 0, 5 + WEEKDAYS.indexOf(d))));

export function useHours() {
  const { w } = useApp();
  const time = (h: number) => new Intl.DateTimeFormat(w.lang, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, 0, 1, h)));
  return { time, hours: Array.from({ length: 24 }, (_, h) => ({ value: String(h), label: time(h) })), says: (s: QuietSpan) => w.t('week.span', { from: time(s.from), to: time(s.to) }) };
}

/** From and To, side by side where there is room. The same hour twice would be no hours, so it isn't offered. */
export function FromTo({ value, onChange, testID }: { value: QuietSpan; onChange: (s: QuietSpan) => void; testID: string }) {
  const { w } = useApp();
  const { hours } = useHours();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md, paddingVertical: space.md }}>
      {(['from', 'to'] as const).map((k) => (
        <View key={k} style={{ flexGrow: 1, flexShrink: 1, flexBasis: space.giant * 2, gap: space.xs }}>
          <Text variant="label.control" aria-hidden>{w.t(k === 'from' ? 'push.quietFrom' : 'push.quietTo')}</Text>
          <Choice flush order={{ fixed: 'scale' }} label={w.t(k === 'from' ? 'push.quietFrom' : 'push.quietTo')} options={hours.filter((h) => h.value !== String(value[k === 'from' ? 'to' : 'from']))} value={String(value[k])} onChange={(h) => onChange({ from: value.from, to: value.to, [k]: Number(h) })} testID={`${testID}-${k}`} />
        </View>
      ))}
    </View>
  );
}

export function QuietWeek({ prefs, set }: { prefs: PushPrefs; set: (x: Partial<PushPrefs>) => void }) {
  const { w } = useApp();
  const { says } = useHours();
  const { rowInline } = useSpacing();
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const [day, setDay] = useState<Weekday | null>(null);
  const [picking, setPicking] = useState(false);
  const own = prefs.quietDays ?? {};
  const busy = prefs.busy ?? null;
  const all = prefs.quiet;
  const what = (d: Weekday) => {
    const s = quietOn(prefs, d);
    return s ? says(s) : w.t('week.none');
  };
  const differ = WEEKDAYS.filter((d) => d in own);
  const change = (d: Weekday, to: QuietSpan | null | undefined) => {
    const { [d]: _, ...rest } = own;
    set({ quietDays: to === undefined ? rest : { ...rest, [d]: to } });
  };
  const which = !busy ? 'weekdays' : picking ? 'some' : busy.days.length === 7 ? 'all' : busy.days.join() === WORKDAYS.join() ? 'weekdays' : 'some';
  return (
    <>
      {all ? <Row icon="timer" title={w.t('week.row')} detail={differ.length ? differ.map((d) => w.t('week.day', { day: dayName(w.lang, d), what: what(d) })).join(' · ') : w.t('week.same')} onPress={() => setOpen(true)} testID="push-quiet-days" /> : null}
      <Check label={w.t('busy.title')} hint={w.t('busy.hint')} checked={!!busy} onChange={(on) => { setPicking(false); set({ busy: on ? { days: WORKDAYS, from: N.week.classOrWork.from, to: N.week.classOrWork.to } : null }); }} testID="push-busy" />
      {busy ? (
        <Padded>
          <FromTo value={busy} onChange={(s) => set({ busy: { ...busy, ...s } })} testID="push-busy" />
          <View style={{ gap: space.xs, paddingBottom: space.md }}>
            <Text variant="label.control" aria-hidden>{w.t('busy.days')}</Text>
            <Choice flush layout="list" order={{ fixed: 'scale' }} label={w.t('busy.days')} options={(['weekdays', 'all', 'some'] as const).map((v) => ({ value: v, label: w.t(`busy.${v}`) }))} value={which} onChange={(v) => { setPicking(v === 'some'); if (v !== 'some') set({ busy: { ...busy, days: v === 'all' ? [...WEEKDAYS] : WORKDAYS } }); }} testID="push-busy-days" />
          </View>
          {which === 'some' ? WEEKDAYS.map((d) => <Check key={d} flush label={dayName(w.lang, d)} checked={busy.days.includes(d)} onChange={(on) => {
            const days = WEEKDAYS.filter((x) => (x === d ? on : busy.days.includes(x)));
            // The last day stays: without any day it is switched off above.
            if (days.length) set({ busy: { ...busy, days } });
          }} testID={`push-busy-${d}`} />) : null}
        </Padded>
      ) : null}
      <AppSheet open={open && !!all} title={w.t('week.title')} onClose={() => { setOpen(false); setDay(null); }} testID="quiet-week">
        <Text variant="body.secondary" tone="secondary">{w.t('week.body')}</Text>
        {WEEKDAYS.map((d) => {
          const mode = !(d in own) ? 'like' : own[d] ? 'own' : 'none';
          return (
            <View key={d}>
              <View style={{ marginHorizontal: -rowInline }}>
                <Row title={dayName(w.lang, d)} detail={what(d)} action trailing={<Icon name={day === d ? 'collapse' : 'expand'} size={iconSize.sm} color={colors.text.muted} />} onPress={() => setDay(day === d ? null : d)} testID={`quiet-day-${d}`} />
              </View>
              {day === d ? (
                <View style={{ paddingVertical: space.sm }}>
                  <Choice flush layout="list" order={{ fixed: 'scale' }} label={dayName(w.lang, d)} options={(['like', 'own', 'none'] as const).map((v) => ({ value: v, label: w.t(`week.${v}`) }))} value={mode} onChange={(v) => change(d, v === 'like' ? undefined : v === 'none' ? null : (quietOn(prefs, d) ?? all!))} testID="quiet-day-mode" />
                  {mode === 'own' ? <FromTo value={own[d]!} onChange={(s) => change(d, s)} testID="quiet-day" /> : null}
                </View>
              ) : null}
            </View>
          );
        })}
      </AppSheet>
    </>
  );
}
