import { useState } from 'react';
import { View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { space } from '@yuhshi/tokens';
import { Button, Check, Choice, Text, TextField } from '@yuhshi/ui';
import { useApp } from '../context';
import type { TextItem } from './edits';

/** Controls shared by the photo and video editors: a labelled − and + stepper, and the text tool. */
let nextText = 0;

export function Stepper({ label, shown, onLess, onMore, testID }: { label: string; value?: number; shown: string; onLess: () => void; onMore: () => void; testID: string }) {
  const { w } = useApp();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: space.sm, paddingVertical: space.xs }} testID={testID}>
      <Text variant="body.primary" style={{ flexShrink: 1 }}>{`${label} · ${shown}`}</Text>
      <View style={{ flexDirection: 'row', gap: space.sm }} accessibilityLabel={label} accessibilityValue={{ text: shown }}>
        <Button size="sm" variant="secondary" label="−" accessibilityLabel={w.t('editor.less', { name: label })} onPress={onLess} testID={`${testID}-less`} />
        <Button size="sm" variant="secondary" label="+" accessibilityLabel={w.t('editor.more', { name: label })} onPress={onMore} testID={`${testID}-more`} />
      </View>
    </View>
  );
}

const PLACES = { top: 0.15, middle: 0.5, bottom: 0.85 } as const;

export function TextTool({ edit, set }: { edit: { texts: TextItem[] }; set: (p: { texts: TextItem[] }) => void }) {
  const { w } = useApp();
  const [text, setText] = useState('');
  const [style, setStyle] = useState<TextItem['style']>('light');
  const [place, setPlace] = useState<keyof typeof PLACES>('bottom');
  const [box, setBox] = useState(true);
  return (
    <View style={{ gap: space.md }}>
      <TextField label={w.t('editor.text')} value={text} onChangeText={setText} maxLength={120} multiline testID="editor-text" />
      <Choice label={w.t('editor.textLook')} flush value={style} onChange={setStyle} options={(['light', 'dark', 'brand'] as const).map((s) => ({ value: s, label: w.t(`editor.textStyle.${s}` as WordKey) }))} testID="editor-text-style" />
      <Choice label={w.t('editor.place')} flush value={place} onChange={setPlace} options={(['top', 'middle', 'bottom'] as const).map((p) => ({ value: p, label: w.t(`editor.place.${p}` as WordKey) }))} testID="editor-text-place" />
      <Check flush label={w.t('editor.textBox')} checked={box} onChange={setBox} testID="editor-text-box" />
      <Button
        size="sm"
        variant="secondary"
        label={w.t('editor.addText')}
        disabled={!text.trim()}
        onPress={() => {
          set({ texts: [...edit.texts, { id: `t${nextText++}`, text: text.trim(), x: 0.5, y: PLACES[place], size: 0.06, style, box }] });
          setText('');
        }}
        testID="editor-add-text"
      />
      {edit.texts.map((t) => (
        <View key={t.id} style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: space.sm }}>
          <Text variant="body.primary" style={{ flexShrink: 1 }}>{t.text}</Text>
          <Button size="sm" variant="ghost" label={w.t('editor.remove')} onPress={() => set({ texts: edit.texts.filter((x) => x.id !== t.id) })} />
        </View>
      ))}
    </View>
  );
}

