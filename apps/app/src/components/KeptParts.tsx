/**
 * The parts of YuhShi on this device (Master Blueprint P-F: every part beyond the core "downloads the first time it is opened
 * and can be removed again"): what each one takes, and Remove. Only in a browser and in YuhShi Lite; elsewhere nothing shows.
 */
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { feedback as F } from '@yuhshi/registers/feedback';
import { space } from '@yuhshi/tokens';
import { Button, Text, useSpacing } from '@yuhshi/ui';
import { useApp } from '../context';
import { partsHere, removePart, type PartLine } from '../kept-parts';
import { TITLE_KEYS } from '../screen-titles';
import { Padded, Section } from './Chrome';

export function KeptParts() {
  const { w, platform } = useApp();
  const { edge } = useSpacing();
  const [here, setHere] = useState<Awaited<ReturnType<typeof partsHere>>>(null);
  const [said, setSaid] = useState<string | null>(null);
  const look = useCallback(() => void partsHere(platform).then(setHere, () => setHere(null)), [platform]);
  useEffect(look, [look]);
  if (!here) return null;

  const name = (id: string) => {
    const s = F.services.find((x) => x.id === id);
    const title = s?.name.startsWith('Yuh') ? undefined : TITLE_KEYS[s?.screens[0] ?? ''];
    return title ? w.t(title) : (s?.name ?? id);
  };
  const core = here.first + here.parts.filter((x) => x.core).reduce((a, x) => a + x.bytes, 0);
  const mine = here.parts.filter((x) => !x.core).map((x) => ({ ...x, name: name(x.service) })).sort((a, b) => a.name.localeCompare(b.name, w.lang));
  const remove = async (list: (PartLine & { name: string })[]) => {
    for (const x of list) await removePart(platform, x.service);
    setSaid(w.t('storage.parts.removed', { size: w.size(list.reduce((a, x) => a + x.bytes, 0)) }));
    look();
  };
  const line = { paddingHorizontal: edge, paddingVertical: space.md, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: space.sm } as const;
  return (
    <Section title={w.t('storage.parts.title')} hint={w.t('storage.parts.hint')}>
      <View style={line} testID="part-core">
        <Text variant="body.primary">{w.t('storage.parts.core')}</Text>
        <Text variant="body.secondary" tone="secondary">{w.size(core)}</Text>
      </View>
      {mine.map((x) => (
        <View key={x.service} style={line} testID={`part-${x.service}`}>
          <View style={{ flexShrink: 1 }}>
            <Text variant="body.primary">{x.name}</Text>
            <Text variant="body.secondary" tone="secondary">{w.size(x.bytes)} · {w.t('storage.parts.opened', { date: w.date(new Date(x.at)) })}</Text>
          </View>
          <Button size="sm" variant="secondary" label={w.t('storage.parts.remove')} accessibilityLabel={w.t('storage.parts.removeOne', { name: x.name })} onPress={() => void remove([x])} testID={`part-remove-${x.service}`} />
        </View>
      ))}
      <Padded>
        <View accessibilityLiveRegion="polite">{said ? <Text variant="body.secondary" tone="secondary" testID="parts-said">{said}</Text> : null}</View>
        {mine.length > 1 ? <Button size="sm" variant="ghost" label={w.t('storage.parts.removeAll')} onPress={() => void remove(mine)} testID="parts-remove-all" /> : null}
      </Padded>
    </Section>
  );
}
