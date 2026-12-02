import { useRef, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { create } from '@yuhshi/registers';
import { parts, space } from '@yuhshi/tokens';
import { Button, Check, Choice, Text, TextField, useTheme } from '@yuhshi/ui';
import { useApp } from '../context';
import { CONTENT_MAX, Padded, TopBar, useWide } from '../components/Chrome';
import type { FilterId, Light } from './color';
import { change, clampSetting, historyOf, redo, startEdit, undo, type Aspect, type Edit, type History, type TextItem, type Use } from './edits';
import { Preview, type PreviewHandle } from './Preview';

/**
 * The photo editor (L27): crop and turn, light, Yuhshi filters, text and blurred areas. Every control is a button,
 * so it works by touch, keyboard and screen reader alike, at 200% text and right to left. Nothing is sent until Done;
 * the result is checked by Yuhshi's own scan like any picture.
 */
type Tool = (typeof create.editor.tools)[number];
const LIGHT_KEYS = Object.keys(create.editor.light) as (keyof Light)[];
const FILTERS = create.editor.filters as FilterId[];
let nextId = 0;

function Stepper({ label, shown, onLess, onMore, testID }: { label: string; value?: number; shown: string; onLess: () => void; onMore: () => void; testID: string }) {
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

export function Editor({ uri, use, onDone, onCancel }: { uri: string; use: Use; onDone: (base64: string) => void; onCancel: () => void }) {
  const { w, lite } = useApp();
  const { colors } = useTheme();
  // On wide screens the picture sits beside the controls, so both stay in view.
  const wide = useWide();
  const [h, setH] = useState<History>(() => historyOf(startEdit(use)));
  const [tool, setTool] = useState<Tool>('crop');
  const [original, setOriginal] = useState(false);
  const [busy, setBusy] = useState(false);
  const preview = useRef<PreviewHandle>(null);
  const e = h.now;
  const set = (patch: Partial<Edit>) => setH((old) => change(old, { ...old.now, ...patch }));
  const pct = (v: number) => `${v > 0 ? '+' : ''}${Math.round(v * 100)}`;
  const aspects = create.editor.aspects[use] as Aspect[];

  async function done() {
    setBusy(true);
    const kind = use === 'exchange' ? 'exchange' : use;
    const max = { exchange: lite ? 640 : 1280, profile: lite ? 256 : 512, cover: lite ? 600 : 1200 }[kind];
    const data = await preview.current!.export(max);
    setBusy(false);
    onDone(data);
  }

  return (
    <View role="dialog" aria-modal aria-label={w.t('editor.title')} style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, backgroundColor: colors.background.main }} testID="editor">
      <TopBar title={w.t('editor.title')} back={{ label: w.t('common.cancel'), onPress: onCancel }} />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: parts.page.edge }}>
        <View style={{ width: '100%', maxWidth: wide ? CONTENT_MAX * 1.6 : CONTENT_MAX, alignSelf: 'center', gap: space.lg, paddingTop: space.md, flexDirection: wide ? 'row' : 'column', alignItems: 'flex-start' }}>
          <View style={{ width: wide ? '55%' : '100%', gap: space.lg }}>
          <Padded>
            <Pressable onPressIn={() => setOriginal(true)} onPressOut={() => setOriginal(false)} accessibilityRole="image" accessibilityHint={w.t('editor.holdHint')}>
              <Preview ref={preview} uri={uri} edit={e} original={original} label={w.t(original ? 'editor.originalLabel' : 'editor.previewLabel')} />
            </Pressable>
          </Padded>
          <Padded>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              <Button size="sm" variant="ghost" label={w.t('editor.undo')} disabled={!h.past.length} onPress={() => setH(undo)} testID="editor-undo" />
              <Button size="sm" variant="ghost" label={w.t('editor.redo')} disabled={!h.future.length} onPress={() => setH(redo)} testID="editor-redo" />
              <Button size="sm" variant="ghost" label={w.t(original ? 'editor.showEdited' : 'editor.showOriginal')} onPress={() => setOriginal(!original)} testID="editor-compare" />
            </View>
          </Padded>
          </View>
          <View style={{ flex: 1, minWidth: 0, width: wide ? undefined : '100%', gap: space.lg }}>
          <Padded>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }} accessibilityRole="tablist">
              {create.editor.tools.map((t) => (
                <Button key={t} size="sm" variant={tool === t ? 'primary' : 'secondary'} label={w.t(`editor.tool.${t}` as WordKey)} selected={tool === t} onPress={() => setTool(t)} testID={`editor-tool-${t}`} />
              ))}
            </View>
          </Padded>
          <Padded>
            <View style={{ gap: space.sm }}>
              {tool === 'crop' ? (
                <>
                  {aspects.length > 1 ? (
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }} accessibilityRole="radiogroup" accessibilityLabel={w.t('editor.shape')}>
                      {aspects.map((a) => (
                        <Button key={a} size="sm" variant={e.aspect === a ? 'primary' : 'secondary'} selected={e.aspect === a} label={w.t(`editor.aspect.${a.replace(':', 'x')}` as WordKey)} onPress={() => set({ aspect: a, panX: 0, panY: 0 })} testID={`editor-aspect-${a}`} />
                      ))}
                    </View>
                  ) : null}
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                    <Button size="sm" variant="secondary" label={w.t('editor.turnLeft')} onPress={() => set({ rotate: (((e.rotate + 270) % 360) as Edit['rotate']) })} testID="editor-turn-left" />
                    <Button size="sm" variant="secondary" label={w.t('editor.turnRight')} onPress={() => set({ rotate: (((e.rotate + 90) % 360) as Edit['rotate']) })} testID="editor-turn-right" />
                    <Button size="sm" variant="secondary" label={w.t('editor.flip')} onPress={() => set({ flip: !e.flip })} testID="editor-flip" />
                  </View>
                  <Stepper label={w.t('editor.straighten')} value={e.straighten} shown={`${e.straighten}°`} onLess={() => set({ straighten: clampSetting('straighten', e.straighten - 1) })} onMore={() => set({ straighten: clampSetting('straighten', e.straighten + 1) })} testID="editor-straighten" />
                  <Stepper label={w.t('editor.zoom')} value={e.zoom - 1} shown={`${e.zoom.toFixed(2)}×`} onLess={() => set({ zoom: clampSetting('zoom', e.zoom - 0.25) })} onMore={() => set({ zoom: clampSetting('zoom', e.zoom + 0.25) })} testID="editor-zoom" />
                  {e.zoom > 1 ? (
                    <>
                      <Stepper label={w.t('editor.across')} value={e.panX} shown={pct(e.panX)} onLess={() => set({ panX: Math.max(-1, e.panX - 0.25) })} onMore={() => set({ panX: Math.min(1, e.panX + 0.25) })} testID="editor-pan-x" />
                      <Stepper label={w.t('editor.down')} value={e.panY} shown={pct(e.panY)} onLess={() => set({ panY: Math.max(-1, e.panY - 0.25) })} onMore={() => set({ panY: Math.min(1, e.panY + 0.25) })} testID="editor-pan-y" />
                    </>
                  ) : null}
                </>
              ) : null}
              {tool === 'light'
                ? LIGHT_KEYS.map((k) => {
                    const step = create.editor.light[k].step;
                    return (
                      <Stepper
                        key={k}
                        label={w.t(`editor.light.${k}` as WordKey)}
                        value={e.light[k]}
                        shown={pct(e.light[k])}
                        onLess={() => set({ light: { ...e.light, [k]: clampSetting(k, e.light[k] - step) } })}
                        onMore={() => set({ light: { ...e.light, [k]: clampSetting(k, e.light[k] + step) } })}
                        testID={`editor-light-${k}`}
                      />
                    );
                  })
                : null}
              {tool === 'filters' ? (
                <>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }} accessibilityRole="radiogroup" accessibilityLabel={w.t('editor.tool.filters')}>
                    {FILTERS.map((f) => (
                      <Button key={f} size="sm" variant={e.filter === f ? 'primary' : 'secondary'} selected={e.filter === f} label={w.t(`editor.filter.${f}` as WordKey)} onPress={() => set({ filter: f })} testID={`editor-filter-${f}`} />
                    ))}
                  </View>
                  {e.filter !== 'original' ? (
                    <Stepper label={w.t('editor.strength')} value={e.strength} shown={`${Math.round(e.strength * 100)}%`} onLess={() => set({ strength: Math.max(0, Number((e.strength - 0.1).toFixed(1))) })} onMore={() => set({ strength: Math.min(1, Number((e.strength + 0.1).toFixed(1))) })} testID="editor-strength" />
                  ) : null}
                  <Text variant="meta.footnote" tone="secondary">{w.t('editor.fair')}</Text>
                </>
              ) : null}
              {tool === 'text' ? <TextTool edit={e} set={set} /> : null}
              {tool === 'blur' ? <BlurTool edit={e} set={set} /> : null}
            </View>
          </Padded>
          <Padded>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
              <Button label={w.t('editor.done')} loading={busy} onPress={() => void done()} testID="editor-done" />
              <Button variant="ghost" label={w.t('common.cancel')} onPress={onCancel} />
            </View>
          </Padded>
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

const PLACES = { top: 0.15, middle: 0.5, bottom: 0.85 } as const;

function TextTool({ edit, set }: { edit: Edit; set: (p: Partial<Edit>) => void }) {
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
          set({ texts: [...edit.texts, { id: `t${nextId++}`, text: text.trim(), x: 0.5, y: PLACES[place], size: 0.06, style, box }] });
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

const SPOTS = ['top-start', 'top', 'top-end', 'start', 'centre', 'end', 'bottom-start', 'bottom', 'bottom-end'] as const;
const SIZES = { small: 0.2, medium: 0.33, large: 0.5 } as const;

function BlurTool({ edit, set }: { edit: Edit; set: (p: Partial<Edit>) => void }) {
  const { w } = useApp();
  const [spot, setSpot] = useState<(typeof SPOTS)[number]>('centre');
  const [size, setSize] = useState<keyof typeof SIZES>('medium');
  const rtl = w.dir === 'rtl';
  return (
    <View style={{ gap: space.md }}>
      <Text variant="body.secondary" tone="secondary">{w.t('editor.blurHint')}</Text>
      <Choice label={w.t('editor.where')} flush value={spot} onChange={setSpot} options={SPOTS.map((s) => ({ value: s, label: w.t(`editor.spot.${s}` as WordKey) }))} testID="editor-blur-spot" />
      <Choice label={w.t('editor.size')} flush value={size} onChange={setSize} options={(['small', 'medium', 'large'] as const).map((s) => ({ value: s, label: w.t(`editor.blurSize.${s}` as WordKey) }))} testID="editor-blur-size" />
      <Button
        size="sm"
        variant="secondary"
        label={w.t('editor.addBlur')}
        onPress={() => {
          const s = SIZES[size];
          const col = spot.includes('start') ? (rtl ? 2 : 0) : spot.includes('end') ? (rtl ? 0 : 2) : 1;
          const row = spot.startsWith('top') ? 0 : spot.startsWith('bottom') ? 2 : 1;
          const x = [0.04, 0.5 - s / 2, 0.96 - s][col]!;
          const y = [0.04, 0.5 - s / 2, 0.96 - s][row]!;
          set({ blurs: [...edit.blurs, { id: `b${nextId++}`, x, y, w: s, h: s }] });
        }}
        testID="editor-add-blur"
      />
      {edit.blurs.length ? (
        <Button size="sm" variant="ghost" label={w.t('editor.removeBlurs', { count: edit.blurs.length })} onPress={() => set({ blurs: [] })} />
      ) : null}
    </View>
  );
}
