/**
 * The editors' frame (owner, 2026-12-09: "minimal, as big platforms do"): the picture first, filling the screen; at
 * the top Cancel, Undo, Redo and one Done; at the bottom one row of tools. Tapping a tool opens its small panel just
 * above the row; tapping it again closes it. On wide screens the picture sits beside the panel. Shared by the photo
 * and video editors, and the place every future editor starts from.
 */
import { useState, type ReactNode } from 'react';
import { Platform, Pressable, useWindowDimensions, View } from 'react-native';
import { create } from '@yuhshi/registers';
import { parts, space } from '@yuhshi/tokens';
import { Button, Icon, OptionRow, Segmented, Slider, Text, TextField, ToolBar, useTheme, type IconName, type Tool, KeyboardScroll } from '@yuhshi/ui';
import type { WordKey } from '@yuhshi/i18n';
import { useApp } from '../context';
import { useSpacing } from '@yuhshi/ui';
import type { Light } from './color';
import { clampSetting, type TextItem } from './edits';

export function EditorFrame<T extends string>(props: {
  title: string;
  testID: string;
  onCancel: () => void;
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  doneLabel: string;
  onDone: () => void;
  doneBusy?: boolean;
  doneDisabled?: boolean;
  testPrefix: string;
  picture: ReactNode;
  /** One short line under the picture: time, length, a note. */
  status?: ReactNode;
  tools: ReadonlyArray<Tool<T>>;
  tool: T | null;
  onTool: (t: T | null) => void;
  panel: ReactNode;
  /** Shown instead of the tools (loading, can't edit). */
  blocked?: ReactNode;
}) {
  const { w } = useApp();
  const { colors } = useTheme();
  const { edge } = useSpacing();
  const { width, height } = useWindowDimensions();
  const wide = width >= 900 && height >= 520;
  // Small phones and large text: Undo and Redo move under the picture, so the top bar stays one row.
  const compact = width < 360;
  const short = height < 600;
  const undoRedo = (
    <>
      <IconTap icon="undo" label={w.t('editor.undo')} disabled={!props.canUndo} onPress={props.onUndo} testID={`${props.testPrefix}-undo`} />
      <IconTap icon="redo" label={w.t('editor.redo')} disabled={!props.canRedo} onPress={props.onRedo} testID={`${props.testPrefix}-redo`} />
    </>
  );
  const status = (
    <>
      {compact ? <View style={{ flexDirection: 'row', justifyContent: 'center' }}>{undoRedo}</View> : null}
      {props.status}
    </>
  );
  const bar = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingHorizontal: edge, paddingVertical: space.xs, borderBottomWidth: 1, borderBottomColor: colors.border.subtle, backgroundColor: colors.background.main }}>
      {/* A plain button on the plain bar: the on-video RailButton's dark halo is only for sitting on a picture. */}
      <IconTap icon="close" label={w.t('common.cancel')} onPress={props.onCancel} testID={`${props.testPrefix}-cancel`} />
      {/* The title shows where there is room; the dialog is always named for screen readers. */}
      {width >= 560 ? (
        <Text variant="heading.card" style={{ flex: 1, minWidth: 0 }} accessibilityRole="header">
          {props.title}
        </Text>
      ) : (
        <View style={{ flex: 1 }} />
      )}
      {compact ? null : undoRedo}
      <Button size="sm" label={compact ? w.t('editor.doneShort') : props.doneLabel} accessibilityLabel={props.doneLabel} loading={props.doneBusy} disabled={props.doneDisabled} onPress={props.onDone} testID={`${props.testPrefix}-done`} />
    </View>
  );
  const panel = props.tool && props.panel ? (
    <View style={{ maxHeight: wide ? undefined : Math.max(160, height * 0.42), flexShrink: 1, borderTopWidth: 1, borderTopColor: colors.border.subtle, backgroundColor: colors.background.card }} testID={`${props.testPrefix}-panel`}>
      <KeyboardScroll keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: edge, paddingVertical: space.md, gap: space.md }}>
        {props.panel}
      </KeyboardScroll>
    </View>
  ) : null;
  const tools = props.blocked ?? (
    <View style={{ paddingVertical: space.xs, borderTopWidth: 1, borderTopColor: colors.border.subtle, backgroundColor: colors.background.main }}>
      <ToolBar label={w.t('editor.tools')} tools={props.tools} active={props.tool} onChoose={props.onTool} testID={`${props.testPrefix}-tools`} />
    </View>
  );
  return (
    <View role="dialog" aria-modal aria-label={props.title} style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, zIndex: 60, backgroundColor: colors.background.main }} testID={props.testID}>
      {bar}
      {wide ? (
        <View style={{ flex: 1, flexDirection: 'row', minHeight: 0 }}>
          <View style={{ flex: 1, minWidth: 0, padding: space.md, gap: space.sm }}>
            <View style={{ flex: 1, minHeight: 0, alignItems: 'center', justifyContent: 'center' }}>{props.picture}</View>
            {status}
          </View>
          <View style={{ width: 380, borderStartWidth: 1, borderStartColor: colors.border.subtle }}>
            {tools}
            {panel ?? (
              <View style={{ padding: space.lg }}>
                <Text variant="body.secondary" tone="secondary">{w.t('editor.chooseTool')}</Text>
              </View>
            )}
          </View>
        </View>
      ) : short ? (
        // Short screens (landscape phones, 200% text): picture, status and panel scroll together above the tools,
        // so nothing ever overlaps.
        <>
          <KeyboardScroll style={{ flex: 1 }} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: space.md }}>
            <View style={{ height: Math.max(140, Math.round(height * 0.4)), paddingHorizontal: edge, paddingTop: space.sm, alignItems: 'center', justifyContent: 'center' }}>{props.picture}</View>
            <View style={{ paddingHorizontal: edge, paddingTop: space.xs }}>{status}</View>
            {props.tool && props.panel ? (
              <View style={{ marginTop: space.sm, paddingHorizontal: edge, paddingVertical: space.md, gap: space.md, borderTopWidth: 1, borderTopColor: colors.border.subtle, backgroundColor: colors.background.card }} testID={`${props.testPrefix}-panel`}>
                {props.panel}
              </View>
            ) : null}
          </KeyboardScroll>
          {tools}
        </>
      ) : (
        <>
          <View style={{ flex: 1, minHeight: 120, paddingHorizontal: edge, paddingTop: space.sm, gap: space.xs }}>
            <View style={{ flex: 1, minHeight: 0, alignItems: 'center', justifyContent: 'center' }}>{props.picture}</View>
            {status}
          </View>
          {panel}
          {tools}
        </>
      )}
    </View>
  );
}

function IconTap({ icon, label, onPress, disabled, testID }: { icon: IconName; label: string; onPress: () => void; disabled?: boolean; testID?: string }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      testID={testID}
      {...(Platform.OS === 'web' ? ({ title: label } as object) : {})}
      style={({ pressed }) => ({ minWidth: parts.toolBar.icon + space.lg, minHeight: 44, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.35 : pressed ? 0.7 : 1 })}
    >
      <Icon name={icon} color={colors.text.primary} />
    </Pressable>
  );
}

/** Light: tabs choose the setting (a dot marks the changed ones), one slider sets it; Reset puts them all back. */
export function LightPanel({ light, onChange, testPrefix }: { light: Light; onChange: (l: Light) => void; testPrefix: string }) {
  const { w } = useApp();
  const keys = Object.keys(create.editor.light) as (keyof Light)[];
  const [k, setK] = useState<keyof Light>(keys[0]!);
  const r = create.editor.light[k];
  const pct = (v: number) => `${v > 0 ? '+' : ''}${Math.round(v * 100)}`;
  const changed = keys.some((x) => light[x] !== 0);
  return (
    <>
      <OptionRow label={w.t('editor.tool.light')} value={k} onChange={setK} options={keys.map((x) => ({ value: x, label: w.t(`editor.light.${x}` as WordKey), marked: light[x] !== 0 }))} testID={`${testPrefix}-light-tabs`} />
      <Slider label={w.t(`editor.light.${k}` as WordKey)} value={light[k]} min={r.min} max={r.max} step={r.step} centre={0} format={pct} onChange={(v) => onChange({ ...light, [k]: clampSetting(k, v) })} testID={`${testPrefix}-light-${k}`} />
      {changed ? (
        <Button size="sm" variant="ghost" icon="reset" label={w.t('editor.resetLight')} onPress={() => onChange(Object.fromEntries(keys.map((x) => [x, 0])) as unknown as Light)} testID={`${testPrefix}-light-reset`} />
      ) : null}
    </>
  );
}

/** Filters: a row of previews of the person's own picture; the chosen one (not Original) gets a strength slider. */
export function FiltersPanel<F extends string>({ filters, filter, strength, previews, onFilter, onStrength, testPrefix }: { filters: readonly F[]; filter: F; strength: number; previews: Partial<Record<F, string>>; onFilter: (f: F) => void; onStrength: (s: number) => void; testPrefix: string }) {
  const { w } = useApp();
  const { colors } = useTheme();
  return (
    <>
      <OptionRow
        label={w.t('editor.tool.filters')}
        value={filter}
        onChange={onFilter}
        options={filters.map((f) => ({
          value: f,
          label: w.t(`editor.filter.${f}` as WordKey),
          preview: previews[f] ? (
            // A real picture: the person's own frame with this filter, drawn by the same painter as the result.
            Platform.OS === 'web' ? <img src={previews[f]} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} /> : null
          ) : (
            <View style={{ flex: 1, backgroundColor: colors.background.secondary }} />
          ),
        }))}
        testID={`${testPrefix}-filters`}
      />
      {filter !== 'original' ? (
        <Slider label={w.t('editor.strength')} value={strength} min={0} max={1} step={0.1} format={(v) => `${Math.round(v * 100)}%`} onChange={onStrength} testID={`${testPrefix}-strength`} />
      ) : null}
      <Text variant="meta.footnote" tone="secondary">{w.t('editor.fair')}</Text>
    </>
  );
}

/** Text: type, choose a look and a place, add; added texts are chips with a remove. */
let nextText = 0;
const PLACES = { top: 0.15, middle: 0.5, bottom: 0.85 } as const;
export function TextPanel({ edit, set }: { edit: { texts: TextItem[] }; set: (p: { texts: TextItem[] }) => void }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const [text, setText] = useState('');
  const [style, setStyle] = useState<TextItem['style']>('light');
  const [place, setPlace] = useState<keyof typeof PLACES>('bottom');
  const [box, setBox] = useState<'box' | 'plain'>('box');
  return (
    <>
      <TextField label={w.t('editor.text')} value={text} onChangeText={setText} maxLength={120} multiline testID="editor-text" />
      <OptionRow
        label={w.t('editor.textLook')}
        value={`${style}-${box}` as string}
        onChange={(v) => {
          const [s, b] = v.split('-') as [TextItem['style'], 'box' | 'plain'];
          setStyle(s);
          setBox(b);
        }}
        options={(['light', 'dark', 'brand'] as const).flatMap((s) => (['box', 'plain'] as const).map((b) => ({ value: `${s}-${b}`, label: `${w.t(`editor.textStyle.${s}` as WordKey)}${b === 'box' ? ` · ${w.t('editor.textBoxShort')}` : ''}` })))}
        testID="editor-text-look"
      />
      <Segmented label={w.t('editor.place')} value={place} onChange={setPlace} options={(['top', 'middle', 'bottom'] as const).map((p) => ({ value: p, label: w.t(`editor.place.${p}` as WordKey) }))} testID="editor-text-place" />
      <Button
        size="sm"
        icon="add"
        label={w.t('editor.addText')}
        disabled={!text.trim()}
        onPress={() => {
          set({ texts: [...edit.texts, { id: `t${nextText++}`, text: text.trim(), x: 0.5, y: PLACES[place], size: 0.06, style, box: box === 'box' }] });
          setText('');
        }}
        testID="editor-add-text"
      />
      {edit.texts.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
          {edit.texts.map((t) => (
            <Pressable
              key={t.id}
              accessibilityRole="button"
              accessibilityLabel={w.t('editor.removeText', { text: t.text })}
              onPress={() => set({ texts: edit.texts.filter((x) => x.id !== t.id) })}
              style={{ minHeight: 44, maxWidth: '100%', flexDirection: 'row', alignItems: 'center', gap: parts.chip.gap, paddingHorizontal: parts.chip.paddingInline, borderRadius: parts.chip.radius, borderWidth: 1, borderColor: colors.border.control }}
            >
              <Text variant="label.control" numberOfLines={1} style={{ flexShrink: 1 }}>{t.text}</Text>
              <Icon name="close" size={16} color={colors.text.secondary} />
            </Pressable>
          ))}
        </View>
      ) : null}
    </>
  );
}
