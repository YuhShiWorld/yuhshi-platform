/** "Important", once a week, where a Live is started (Keep up settings, improvement 32; build session M1). */
import { useEffect, useState } from 'react';
import { Check, Text, useCinema } from '@yuhshi/ui';
import { useApp } from '../context';

export function ImportantLive({ value, onChange }: { value: boolean; onChange: (on: boolean) => void }) {
  const { w, session } = useApp();
  const cinema = useCinema();
  const [from, setFrom] = useState<string | null | undefined>(undefined);
  useEffect(() => void session.api.get<{ from: string | null }>('/v1/me/important-live').then((r) => r.ok && setFrom(r.data.from)), [session]);
  if (from === undefined) return null;
  if (from) return <Text variant="meta.footnote" color={cinema.inkSoft} testID="important-live-next">{w.t('importantLive.next', { date: w.date(from, { dateStyle: 'medium' }) })}</Text>;
  return <Check flush label={w.t('importantLive.label')} hint={w.t('importantLive.hint')} checked={value} onChange={onChange} testID="important-live" />;
}
