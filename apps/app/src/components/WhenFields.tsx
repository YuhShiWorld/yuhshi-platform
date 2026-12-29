/** Choosing a day and a time on this device's own clock: the server gets the exact moment, everyone reads it in theirs. */
import { space } from '@yuhshi/tokens';
import { Text } from '@yuhshi/ui';
import { View } from 'react-native';
import { useApp } from '../context';
import { DayField, dayHere, TimeField, timesEvery } from './DayField';

const QUARTERS = timesEvery(15);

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
  return (
    <View style={{ gap: space.md }}>
      <DayField fields={[{ label: w.t('events.field.day'), value: value.day, onChange: (day) => onChange({ ...value, day }), min: dayHere(), max: dayHere(aheadDays), testID: 'when-day' }]} />
      <TimeField label={w.t('events.field.time')} value={value.time} onChange={(time) => onChange({ ...value, time })} times={QUARTERS} testID="when-time" />
      <Text variant="meta.footnote" tone="secondary" {...(error ? { accessibilityRole: 'alert' as const } : {})} testID="when-note">{error ?? w.t('events.field.timeHint', { zone: zoneName() })}</Text>
    </View>
  );
}
