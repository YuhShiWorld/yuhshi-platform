import { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { create } from '@yuhshi/registers';
import { space } from '@yuhshi/tokens';
import { Button, OptionRow, Segmented, Slider, Text, type IconName } from '@yuhshi/ui';
import { useApp } from '../context';
import type { FilterId, Light } from './color';
import { change, clampSetting, historyOf, ratio, redo, startEdit, undo, type Aspect, type Edit, type History, type Use } from './edits';
import { Preview, type PreviewHandle } from './Preview';
import { EditorFrame, FiltersPanel, LightPanel } from './frame';
import { DrawLayer } from './DrawLayer';
import { DrawPanel, makeLine, usePen } from './DrawTools';
import { TemplatePanel } from './TemplateTools';
import { templateOf, written } from './templates';
import { TextLayer } from './TextLayer';
import { TextPanel } from './TextTools';
import { readyItems } from './item-pictures';
import { readyPick } from './backdrop';
import { LensPanel } from '../components/LensPanel';

/**
 * The photo editor (L27): crop and turn, light, YuhShi filters, text, drawing and blurred areas, one tool at a time on the
 * minimal frame (owner, 2026-12-09). Sliders, tabs and buttons all work by touch, keyboard and screen reader alike,
 * at 200% text and right to left. Nothing is sent until Done;
 * the result is checked by YuhShi's own scan like any picture.
 */
type Tool = (typeof create.editor.tools)[number];
const LIGHT_KEYS = Object.keys(create.editor.light) as (keyof Light)[];
const FILTERS = create.editor.filters as FilterId[];
let nextId = 0;


export function Editor({ uri, use, paper = false, onDone, onCancel }: { uri: string; use: Use; /** White paper to draw on instead of a photo. */ paper?: boolean; onDone: (base64: string) => void; onCancel: () => void }) {
  const { w, lite } = useApp();
  const [h, setH] = useState<History>(() => historyOf(startEdit(use)));
  const [tool, setTool] = useState<Tool | null>(paper ? 'draw' : null);
  const [original, setOriginal] = useState(false);
  const [busy, setBusy] = useState(false);
  const preview = useRef<PreviewHandle>(null);
  // Text on the picture (B11): the chosen item, and the words being typed straight onto the picture.
  const [chosen, setChosen] = useState<string | null>(null);
  const [typing, setTyping] = useState<string | null>(null);
  // While the picture is made, a template's places nobody wrote in are gone from it.
  const [saving, setSaving] = useState(false);
  const [pen, setPen] = usePen();
  const placing = tool === 'text' || tool === 'templates' || tool === 'draw';
  const e = h.now;
  // The whole picture always shows: as wide as there is room, but never taller than the room above the tools.
  const [room, setRoom] = useState({ w: 0, h: 0 });
  const shownWidth = Math.floor(Math.min(560, room.w, room.h * ratio(e.aspect)));
  const set = (patch: Partial<Edit>) => setH((old) => change(old, { ...old.now, ...patch }));
  const pct = (v: number) => `${v > 0 ? '+' : ''}${Math.round(v * 100)}`;
  const aspects = create.editor.aspects[use] as Aspect[];
  const previews = useFilterPreviews(uri, tool === 'filters', e.light);

  async function done() {
    setBusy(true);
    const kind = use === 'exchange' ? 'exchange' : use;
    const max = { exchange: lite ? 640 : 1280, profile: lite ? 256 : 512, cover: lite ? 600 : 1200, thumbnailUpright: lite ? 720 : 1280, thumbnailWide: lite ? 720 : 1280, square: lite ? 720 : 1280, adPortrait: lite ? 720 : 1280 }[kind];
    // Every flag and sticker is ready before the picture is made, so none is left out.
    await readyItems(e.texts);
    // Phones save what is shown, so nothing is left chosen or open for typing.
    setChosen(null);
    setTyping(null);
    setSaving(true);
    await new Promise((r) => setTimeout(r, 60));
    const data = await preview.current!.export(max);
    setBusy(false);
    setSaving(false);
    onDone(data);
  }

  const icons: Record<Tool, IconName> = { crop: 'crop', light: 'light', filters: 'filters', text: 'text', draw: 'edit', blur: 'hide', templates: 'idea', lens: 'fusion' };
  // Nothing on white paper needs light, filters or a blur.
  const tools = create.editor.tools.filter((t) => !paper || t === 'draw' || t === 'text').map((t) => ({
    id: t as Tool,
    label: w.t(`editor.tool.${t}` as WordKey),
    icon: icons[t as Tool] ?? 'edit',
    marked: (t === 'crop' && (e.rotate !== 0 || e.flip || e.straighten !== 0 || e.zoom !== 1)) || (t === 'light' && LIGHT_KEYS.some((k) => e.light[k] !== 0)) || (t === 'filters' && e.filter !== 'original') || (t === 'lens' && !!e.lens) || (t === 'text' && e.texts.length > 0) || (t === 'templates' && !!templateOf(e.texts)) || (t === 'draw' && !!e.lines?.length) || (t === 'blur' && e.blurs.length > 0),
  }));
  const S = create.editor.straighten;
  const Z = create.editor.zoom;
  const panel =
    tool === 'crop' ? (
      <>
        {aspects.length > 1 ? (
          <Segmented label={w.t('editor.shape')} value={e.aspect} onChange={(a) => set({ aspect: a, panX: 0, panY: 0 })} options={aspects.map((a) => ({ value: a, label: w.t(`editor.aspect.${a.replace(':', 'x')}` as WordKey) }))} testID="editor-aspect" />
        ) : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          <Button size="sm" variant="secondary" label={w.t('editor.turnLeft')} onPress={() => set({ rotate: (((e.rotate + 270) % 360) as Edit['rotate']) })} testID="editor-turn-left" />
          <Button size="sm" variant="secondary" label={w.t('editor.turnRight')} onPress={() => set({ rotate: (((e.rotate + 90) % 360) as Edit['rotate']) })} testID="editor-turn-right" />
          <Button size="sm" variant="secondary" selected={e.flip} label={w.t('editor.flip')} onPress={() => set({ flip: !e.flip })} testID="editor-flip" />
        </View>
        <Slider label={w.t('editor.straighten')} value={e.straighten} min={S.min} max={S.max} step={S.step} centre={0} format={(v) => `${v}°`} onChange={(v) => set({ straighten: clampSetting('straighten', v) })} testID="editor-straighten" />
        <Slider label={w.t('editor.zoom')} value={e.zoom} min={Z.min} max={Z.max} step={Z.step} centre={1} format={(v) => `${v.toFixed(2)}×`} onChange={(v) => set({ zoom: clampSetting('zoom', v) })} testID="editor-zoom" />
        {e.zoom > 1 ? (
          <>
            <Slider label={w.t('editor.across')} value={e.panX} min={-1} max={1} step={0.25} centre={0} format={pct} onChange={(v) => set({ panX: v })} testID="editor-pan-x" />
            <Slider label={w.t('editor.down')} value={e.panY} min={-1} max={1} step={0.25} centre={0} format={pct} onChange={(v) => set({ panY: v })} testID="editor-pan-y" />
          </>
        ) : null}
      </>
    ) : tool === 'light' ? (
      <LightPanel light={e.light} onChange={(light) => set({ light })} testPrefix="editor" />
    ) : tool === 'filters' ? (
      <FiltersPanel filters={FILTERS} filter={e.filter} strength={e.strength} previews={previews} onFilter={(filter) => set({ filter })} onStrength={(strength) => set({ strength })} testPrefix="editor" />
    ) : tool === 'lens' ? (
      <LensPanel value={e.lens ?? null} onChange={(lens) => void readyPick(lens).then((ok) => set({ lens: ok ? lens : null }))} testPrefix="editor" />
    ) : tool === 'text' ? (
      <TextPanel edit={e} set={set} selected={chosen} onSelect={setChosen} onEditing={setTyping} />
    ) : tool === 'templates' ? (
      <TemplatePanel look={e} set={(l) => set(l)} seconds={null} shape={ratio(e.aspect)} testPrefix="editor" />
    ) : tool === 'draw' ? (
      <DrawPanel
        pen={pen}
        onPen={setPen}
        lines={e.lines ?? []}
        onLines={(lines) => set({ lines })}
        onShape={(t) => {
          set({ texts: [...e.texts, t] });
          setTool('text');
          setChosen(t.id);
        }}
      />
    ) : tool === 'blur' ? (
      <BlurTool edit={e} set={set} />
    ) : null;

  return (
    <EditorFrame<Tool>
      title={w.t(paper ? 'draw.title' : 'editor.title')}
      testID="editor"
      testPrefix="editor"
      onCancel={onCancel}
      onUndo={() => setH(undo)}
      onRedo={() => setH(redo)}
      canUndo={h.past.length > 0}
      canRedo={h.future.length > 0}
      doneLabel={w.t(paper ? 'draw.done' : 'editor.done')}
      doneDisabled={paper && !e.lines?.length && !written(e.texts).length}
      onDone={() => void done()}
      doneBusy={busy}
      picture={
        // While the text or draw tool is open the picture is where things are placed, so holding it no longer shows the original.
        <View onLayout={(ev) => setRoom({ w: ev.nativeEvent.layout.width, h: ev.nativeEvent.layout.height })} style={{ flex: 1, alignSelf: 'stretch', minHeight: 0, alignItems: 'center', justifyContent: 'center' }}>
        <Pressable onPressIn={() => !placing && setOriginal(true)} onPressOut={() => setOriginal(false)} accessibilityRole="image" accessibilityHint={placing ? undefined : w.t('editor.holdHint')} style={{ width: shownWidth }} testID="editor-picture">
          <Preview ref={preview} uri={uri} edit={saving ? { ...e, texts: written(e.texts) } : e} original={original} label={w.t(original ? 'editor.originalLabel' : 'editor.previewLabel')}>
            {original ? null : <DrawLayer lines={e.lines ?? []} onChange={(lines) => set({ lines })} active={tool === 'draw'} at={null} make={() => makeLine(pen)} erasing={pen.erasing} />}
            {original ? null : <TextLayer items={saving ? written(e.texts) : e.texts} onChange={(texts) => set({ texts })} active={tool === 'text' || tool === 'templates'} at={null} selected={chosen} onSelect={setChosen} editing={typing} onEditing={setTyping} />}
          </Preview>
        </Pressable>
        </View>
      }
      status={placing ? undefined : <Text variant="meta.footnote" tone="secondary" align="center">{w.t(original ? 'editor.originalLabel' : 'editor.holdHint')}</Text>}
      tools={tools}
      tool={tool}
      onTool={(t) => {
        setTool(t);
        if (t !== 'text' && t !== 'templates') {
          setChosen(null);
          setTyping(null);
        }
      }}
      panel={panel}
    />
  );
}

/** Small previews of the person's own photo with each filter, made by the video painter (web). */
function useFilterPreviews(uri: string, on: boolean, light: Light): Partial<Record<FilterId, string>> {
  const [out, setOut] = useState<Partial<Record<FilterId, string>>>({});
  useEffect(() => {
    if (!on || Platform.OS !== 'web' || typeof document === 'undefined') return;
    let live = true;
    const img = new window.Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      void import('./video/paint').then(({ FramePainter }) => {
        if (!live) return;
        try {
          const h = 120;
          const wpx = Math.max(2, Math.round((img.naturalWidth / Math.max(1, img.naturalHeight)) * h));
          const src = document.createElement('canvas');
          src.width = wpx;
          src.height = h;
          src.getContext('2d')?.drawImage(img, 0, 0, wpx, h);
          const p = new FramePainter(wpx, h);
          const next: Partial<Record<FilterId, string>> = {};
          for (const f of FILTERS) {
            p.paint(src, 0, { light, filter: f, strength: 1, texts: [] }, 0);
            next[f] = p.canvas.toDataURL('image/jpeg', 0.7);
          }
          setOut(next);
        } catch {
          setOut({});
        }
      });
    };
    img.src = uri;
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uri, on]);
  return out;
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
      <Text variant="label.control" tone="primary">{w.t('editor.where')}</Text>
      <OptionRow label={w.t('editor.where')} value={spot} onChange={setSpot} options={SPOTS.map((s) => ({ value: s, label: w.t(`editor.spot.${s}` as WordKey) }))} testID="editor-blur-spot" />
      <Segmented label={w.t('editor.size')} value={size} onChange={setSize} options={(['small', 'medium', 'large'] as const).map((s) => ({ value: s, label: w.t(`editor.blurSize.${s}` as WordKey) }))} testID="editor-blur-size" />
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
