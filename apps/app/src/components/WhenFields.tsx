/** Choosing a day and a time on this device's own clock: the server gets the exact moment, everyone reads it in theirs. */
import { useMemo } from 'react';
import { space } from '@yuhshi/tokens';
import { Choice, Text } from '@yuhshi/ui';
import { View } from 'react-native';
import { useApp } from '../context';

export type When = { day: string | null; time: string | null };
const pad = (n: number) => String(n).padStart(2, '0');
const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** This device's time zone, in words people know ("Africa/Accra" is Africa/Accra; no underscores). */
export function zoneName(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone.replace(/_/g, ' ');
  } catch {
    return '';
  }
}
export function whenFrom(startsAt: string | null): When {
  if (!startsAt) return { day: null, time: null };
  const d = new Date(startsAt);
  return { day: dayKey(d), time: `${pad(d.getHours())}:${pad(Math.floor(d.getMinutes() / 15) * 15)}` };
}
/** The chosen moment as the server takes it, or null until both are chosen. */
export function momentOf(w: When): string | null {
  if (!w.day || !w.time) return null;
  const [y, mo, d] = w.day.split('-').map(Number) as [number, number, number];
  const [h, mi] = w.time.split(':').map(Number) as [number, number];
  return new Date(y, mo - 1, d, h, mi).toISOString();
}

export function WhenFields({ value, onChange, aheadDays, error }: { value: When; onChange: (v: When) => void; aheadDays: number; error?: string }) {
  const { w } = useApp();
  const days = useMemo(() => {
    const now = new Date();
    return Array.from({ length: aheadDays + 1 }, (_, i) => {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
      return { value: dayKey(d), label: i === 0 ? w.t('events.today') : i === 1 ? w.t('events.tomorrow') : w.date(d, { weekday: 'short', day: 'numeric', month: 'short' }) };
    });
  }, [aheadDays, w]);
  const times = useMemo(() => Array.from({ length: 96 }, (_, i) => {
    const d = new Date(2026, 0, 1, Math.floor(i / 4), (i % 4) * 15);
    return { value: `${pad(d.getHours())}:${pad(d.getMinutes())}`, label: w.date(d, { hour: 'numeric', minute: '2-digit' }) };
  }), [w]);
  return (
    <View style={{ gap: space.md }}>
      <Choice order={{ fixed: 'dates' }} label={w.t('events.field.day')} value={value.day} onChange={(day) => onChange({ ...value, day })} options={days} layout="menu" flush testID="when-day" />
      <Choice order={{ fixed: 'dates' }} label={w.t('events.field.time')} value={value.time} onChange={(time) => onChange({ ...value, time })} options={times} layout="menu" flush testID="when-time" />
      <Text variant="meta.footnote" tone="secondary" {...(error ? { accessibilityRole: 'alert' as const } : {})} testID="when-note">{error ?? w.t('events.field.timeHint', { zone: zoneName() })}</Text>
    </View>
  );
}
