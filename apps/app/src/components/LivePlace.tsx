/** "Live from {place}", only where the host chooses it (Keep up settings, improvement 25; build session M1). A YuhAtlas country, never where the phone is. */
import { useMemo } from 'react';
import { View } from 'react-native';
import { space } from '@yuhshi/tokens';
import { Choice, Text, useCinema } from '@yuhshi/ui';
import { useApp } from '../context';
import { placeOptions } from '../lists';

const NONE = 'none';
export function LivePlace({ value, onChange }: { value: string | null; onChange: (code: string | null) => void }) {
  const { w } = useApp();
  const cinema = useCinema();
  const options = useMemo(() => [{ value: NONE, label: w.t('livePlace.none') }, ...placeOptions(w, w.lang)], [w]);
  return (
    <View style={{ gap: space.xs }} testID="live-place">
      <Text variant="label.control" color={cinema.ink} aria-hidden>{w.t('livePlace.label')}</Text>
      <Choice first={[NONE]} label={w.t('livePlace.label')} value={value ?? NONE} onChange={(v) => onChange(v === NONE ? null : v)} options={options} layout="menu" search={{ label: w.t('country.search'), empty: (query) => w.t('country.noResults', { query }) }} flush testID="live-place-choice" />
      <Text variant="meta.footnote" color={cinema.inkSoft}>{w.t('livePlace.hint')}</Text>
    </View>
  );
}
