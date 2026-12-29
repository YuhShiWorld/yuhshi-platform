/** Phones that stop apps to save battery (NOTICE 115; registers/notice.v1.json phones): what to change, by who made the phone. */
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { maker, MAKERS, type Maker } from '@yuhshi/registers/notice';
import { space } from '@yuhshi/tokens';
import { Button, Choice, Text } from '@yuhshi/ui';
import { useApp } from '../context';
import { phoneHere } from '../phone-maker';
import { StepPicture } from './StepPicture';

export function PhoneSteps({ open }: { /** Alerts didn't come: shown at once. */ open: boolean }) {
  const { w } = useApp();
  const [here, setHere] = useState<Awaited<ReturnType<typeof phoneHere>> | null>(null);
  const [chosen, setChosen] = useState<Maker | null>(null);
  const [asked, setAsked] = useState(false);
  useEffect(() => {
    let live = true;
    void phoneHere().then((h) => live && setHere(h));
    return () => { live = false; };
  }, []);
  if (!here?.android) return null;
  if (!open && !asked) return <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="ghost" label={w.t('phones.ask')} onPress={() => setAsked(true)} testID="phones-ask" /></View>;
  const m = chosen ?? here.maker ?? 'other';
  const app = here.app ?? w.t('phones.browser');
  return (
    <View style={{ gap: space.md }} testID={`phones-${m}`}>
      <Text variant="label.control" accessibilityRole="header">{w.t('phones.title')}</Text>
      <Text variant="body.secondary" tone="secondary">{w.t('phones.why', { app })}</Text>
      <Choice flush layout="menu" label={w.t('phones.maker')} options={MAKERS.map((x) => ({ value: x, label: maker(x).name ?? w.t('phones.other') }))} value={m} onChange={setChosen} testID="phones-maker" />
      {maker(m).steps.map((p, i) => (
        <View key={`${m}${i}`} style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.md }}>
          <StepPicture kind={p} />
          <Text variant="body.primary" style={{ flexGrow: 1, flexShrink: 1, flexBasis: space.giant * 2 }}>{`${w.number(i + 1)}. ${w.t(`phones.${m}.${i + 1}` as WordKey, { app })}`}</Text>
        </View>
      ))}
      <Text variant="meta.footnote" tone="secondary">{w.t('phones.names')}</Text>
    </View>
  );
}
