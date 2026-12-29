/** Blurred areas on a video, under the picture: added, sized, given their time and taken away. They are moved on the picture itself. */
import { View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { space } from '@yuhshi/tokens';
import { Button, Choice, Text } from '@yuhshi/ui';
import { useApp } from '../context';
import type { TextItem } from './edits';
import { clamp, newItem, SIZE_MIN, sizeMax, timesFor, WHEN, whenOf, type When } from './text-layer';

export const isBlur = (t: TextItem) => t.kind === 'blur';

export function VideoBlurPanel({ items, onItems, selected, onSelect, video }: {
  items: TextItem[];
  onItems: (t: TextItem[]) => void;
  selected: string | null;
  onSelect: (id: string | null) => void;
  video: { now: number; length: number };
}) {
  const { w } = useApp();
  const chosen = items.find((t) => t.id === selected && isBlur(t)) ?? null;
  const change = (p: Partial<TextItem>) => chosen && onItems(items.map((t) => (t.id === chosen.id ? { ...t, ...p } : t)));
  return (
    <View style={{ gap: space.md }} testID="blur-tools">
      <Text variant="meta.footnote" tone="secondary">{w.t('blur.stays')}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        <Button
          size="sm"
          label={w.t('editor.addBlur')}
          onPress={() => {
            const t = newItem('blur', { size: 0.35, y: items.some((x) => isBlur(x) && Math.abs(x.y - 0.5) < 0.1) ? 0.25 : 0.5 });
            onItems([...items, t]);
            onSelect(t.id);
          }}
          testID="blur-add"
        />
        {chosen ? (
          <>
            <Button size="sm" variant="secondary" label={w.t('editor.bigger')} onPress={() => change({ size: clamp(chosen.size * 1.15, SIZE_MIN, sizeMax('blur')) })} testID="blur-bigger" />
            <Button size="sm" variant="secondary" label={w.t('editor.smaller')} onPress={() => change({ size: clamp(chosen.size / 1.15, SIZE_MIN, sizeMax('blur')) })} testID="blur-smaller" />
            <Button size="sm" variant="secondary" icon="delete" label={w.t('editor.removeItem')} onPress={() => { onSelect(null); onItems(items.filter((t) => t.id !== chosen.id)); }} testID="blur-remove" />
          </>
        ) : null}
      </View>
      {chosen ? (
        <Choice<When> order={{ fixed: 'scale' }} label={w.t('editor.when')} value={whenOf(chosen)} onChange={(v) => change({ from: undefined, to: undefined, ...timesFor(v, video.now, video.length) })} options={WHEN.map((v) => ({ value: v, label: w.t(`editor.when.${v}` as WordKey) }))} layout="menu" flush testID="blur-when" />
      ) : null}
    </View>
  );
}
