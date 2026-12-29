/** What a culture lens, YuhGift or pattern is: where it is from, what it means, who drew it, and a way to say something is wrong. */
import { useState } from 'react';
import { View } from 'react-native';
import { lenses } from '@yuhshi/registers/lenses';
import { space } from '@yuhshi/tokens';
import { Button, Text, TextField } from '@yuhshi/ui';
import { useApp } from '../context';
import { needWords } from '../needs';
import { isolate } from '../text-breaks';

export function AboutCulture({ id, lines }: { id: string; lines: string[] }) {
  const { w, session } = useApp();
  const [open, setOpen] = useState(false);
  const [words, setWords] = useState('');
  const [said, setSaid] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    const r = await session.api.post(`/v1/lenses/${id}/tell`, { words: words.trim() });
    setBusy(false);
    setSaid(r.ok ? w.t('lens.told') : r.kind === 'offline' ? w.t('lens.offline') : (r.message ?? w.t('common.somethingWrong')));
    if (r.ok) setOpen(false);
  };
  return (
    <View style={{ gap: space.xxs }} testID="lens-about">
      <Text variant="body.primary" style={{ fontWeight: '700' }}>{isolate(lines[0]!)}</Text>
      <Text variant="body.secondary">{isolate(lines[1]!)}</Text>
      <Text variant="meta.footnote" tone="secondary">{lines[2]!}</Text>
      {open ? (
        <View style={{ gap: space.sm, paddingTop: space.xs }}>
          <TextField label={w.t('lens.what')} value={words} onChangeText={setWords} multiline maxLength={lenses.culture.limits.note} testID="lens-tell-words" />
          <Button size="sm" label={w.t('lens.send')} needs={[needWords(w, words, { label: w.t('lens.what'), field: 'lens-tell-words' }, 5)]} loading={busy} onPress={() => void send()} testID="lens-tell-send" />
        </View>
      ) : !said ? (
        <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="ghost" icon="report" label={w.t('lens.wrong')} onPress={() => setOpen(true)} testID="lens-tell" /></View>
      ) : null}
      {said ? <Text variant="meta.footnote" tone="secondary" accessibilityLiveRegion="polite">{said}</Text> : null}
    </View>
  );
}
