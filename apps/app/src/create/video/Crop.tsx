import { useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, Platform, View, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { create } from '@yuhshi/registers';
import { cinemaDark, neutral, space } from '@yuhshi/tokens';
import { Button, Choice, Slider, Text, useInputKind } from '@yuhshi/ui';
import { useApp } from '../../context';
import { tick } from '../../haptics';
import { cropFor, cropPixels, cropZoom, dragFree, moveCrop, setCropSize, setCropZoom, snapCrop, zoomCrop, type Corner, type Crop, type CropShape, type Side } from './timeline';

/**
 * Crop in the video editor (owner, 2026-12-09): the whole picture with the kept part outlined. Drag any corner or side
 * to crop, free hand to any shape (owner, 2026-12-15: "it should be hand free"); drag inside to move; pinch to zoom; a
 * trackpad pinch (or Ctrl and the wheel) zooms too. The shapes Free, 9:16, 1:1, 4:5 and 16:9 are where the frame
 * starts; a drag makes it Free. Without touch, Width, Height, Zoom, Across and Down sliders do the same (rule 19). The
 * change is one Undo step, made when the finger lifts.
 */
const C = create.editor.video.crop;
const SHAPES = C.shapes as readonly CropShape[];
const CORNERS: Corner[] = ['tl', 'tr', 'bl', 'br'];
const SIDES: Side[] = ['top', 'bottom', 'left', 'right'];

export const wholePicture = (): Crop => ({ shape: 'free', x: 0, y: 0, w: 1, h: 1 });

type Mode = { kind: 'handle'; handle: Corner | Side } | { kind: 'move' } | { kind: 'pinch'; dist: number } | null;

const touchesOf = (e: GestureResponderEvent) => (e.nativeEvent.touches ?? []) as unknown as { pageX: number; pageY: number }[];
const spread = (t: { pageX: number; pageY: number }[]) => Math.hypot(t[0]!.pageX - t[1]!.pageX, t[0]!.pageY - t[1]!.pageY);

/** The frame drawn over the whole picture while Crop is open. `W` and `H` are the upright picture's pixels. */
export function CropOverlay({ crop, W, H, onCommit }: { crop: Crop; W: number; H: number; onCommit: (c: Crop) => void }) {
  const { w } = useApp();
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [draft, setDraft] = useState<Crop | null>(null);
  const shown = draft ?? crop;
  const latest = useRef({ crop, box, W, H, onCommit });
  latest.current = { crop, box, W, H, onCommit };
  const gesture = useRef<{ mode: Mode; start: Crop; now: Crop; snap: string; lastTap: number }>({ mode: null, start: crop, now: crop, snap: '', lastTap: 0 });

  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (e) => {
          const { crop: c, box: b } = latest.current;
          const t = touchesOf(e);
          gesture.current = { ...gesture.current, mode: null, start: c, now: c, snap: '' };
          if (t.length >= 2) {
            gesture.current.mode = { kind: 'pinch', dist: spread(t) };
            return;
          }
          // A corner within reach of the finger, else a side, else move.
          const x = e.nativeEvent.locationX;
          const y = e.nativeEvent.locationY;
          const reach = C.cornerHitPx;
          const L = c.x * b.w;
          const T = c.y * b.h;
          const Rt = (c.x + c.w) * b.w;
          const B = (c.y + c.h) * b.h;
          const at = (k: Corner) => ({ x: k === 'tl' || k === 'bl' ? L : Rt, y: k === 'tl' || k === 'tr' ? T : B });
          const near = CORNERS.map((k) => ({ k, d: Math.hypot(at(k).x - x, at(k).y - y) })).sort((a, z) => a.d - z.d)[0]!;
          const along = (v: number, a: number, z: number) => v >= a - reach / 2 && v <= z + reach / 2;
          const side = SIDES.map((k) => ({
            k,
            d: k === 'top' || k === 'bottom' ? (along(x, L, Rt) ? Math.abs((k === 'top' ? T : B) - y) : Infinity) : along(y, T, B) ? Math.abs((k === 'left' ? L : Rt) - x) : Infinity,
          })).sort((a, z) => a.d - z.d)[0]!;
          gesture.current.mode = near.d <= reach ? { kind: 'handle', handle: near.k } : side.d <= reach / 2 ? { kind: 'handle', handle: side.k } : { kind: 'move' };
        },
        onPanResponderMove: (e, g) => {
          const { box: b, W: pw, H: ph } = latest.current;
          if (!b.w || !b.h) return;
          const t = touchesOf(e);
          const s = gesture.current;
          // A second finger turns any drag into a pinch from where things are now.
          if (t.length >= 2 && s.mode?.kind !== 'pinch') {
            s.mode = { kind: 'pinch', dist: spread(t) };
            s.start = s.now;
          }
          if (t.length >= 2 && s.mode?.kind === 'pinch') {
            const next = zoomCrop(s.start, spread(t) / Math.max(1, s.mode.dist), pw, ph);
            s.now = next;
            return setDraft(next);
          }
          if (!s.mode || s.mode.kind === 'pinch') return;
          const moved = s.mode.kind === 'handle' ? dragFree(s.start, s.mode.handle, g.dx / b.w, g.dy / b.h) : moveCrop(s.start, g.dx / b.w, g.dy / b.h);
          // Edges click onto the thirds and the middle, with one light tap as they catch (owner, 2026-12-15).
          const { crop: next, snapped } = snapCrop(moved, s.mode.kind === 'handle' ? s.mode.handle : 'move');
          if (snapped && snapped !== s.snap) tick();
          s.snap = snapped;
          s.now = next;
          setDraft(next);
        },
        onPanResponderRelease: (_e, g) => {
          const s = gesture.current;
          // A double tap on the frame puts the whole picture back (owner, 2026-12-15).
          if (Math.abs(g.dx) < 6 && Math.abs(g.dy) < 6 && s.mode?.kind !== 'pinch') {
            const now = Date.now();
            const again = now - s.lastTap < 320;
            s.lastTap = again ? 0 : now;
            if (again) {
              s.mode = null;
              setDraft(null);
              if (latest.current.crop.w < 0.999 || latest.current.crop.h < 0.999) latest.current.onCommit(wholePicture());
              return;
            }
          }
          if (s.now !== latest.current.crop) latest.current.onCommit(s.now);
          s.mode = null;
          setDraft(null);
        },
        onPanResponderTerminate: () => {
          gesture.current.mode = null;
          setDraft(null);
        },
      }),
    [],
  );

  // Trackpad pinch and Ctrl + wheel (web): zoom around the crop's centre.
  const root = useRef<unknown>(null);
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const el = root.current as unknown as HTMLElement | null;
    if (!el?.addEventListener) return;
    const wheel = (ev: WheelEvent) => {
      if (!ev.ctrlKey) return;
      ev.preventDefault();
      const { crop: c, W: pw, H: ph, onCommit } = latest.current;
      onCommit(zoomCrop(c, ev.deltaY < 0 ? 1 + C.wheelZoomStep : 1 / (1 + C.wheelZoomStep), pw, ph));
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, []);

  const r = { left: shown.x * box.w, top: shown.y * box.h, width: shown.w * box.w, height: shown.h * box.h };
  const line = 2.5;
  const arm = Math.max(14, Math.min(28, Math.min(r.width, r.height) / 4));
  const dim = cinemaDark.glassStrong;
  return (
    <View
      ref={root as never}
      onLayout={(e: LayoutChangeEvent) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
      style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, touchAction: 'none', cursor: draft ? 'grabbing' : 'move' } as object}
      accessibilityLabel={w.t('videoEditor.cropFrame')}
      testID="video-crop-frame"
      {...responder.panHandlers}
    >
      {box.w ? (
        <>
          {/* The parts left out, darkened. */}
          <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, height: r.top, backgroundColor: dim }} />
          <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: r.top + r.height, bottom: 0, backgroundColor: dim }} />
          <View pointerEvents="none" style={{ position: 'absolute', left: 0, width: r.left, top: r.top, height: r.height, backgroundColor: dim }} />
          <View pointerEvents="none" style={{ position: 'absolute', left: r.left + r.width, right: 0, top: r.top, height: r.height, backgroundColor: dim }} />
          <View pointerEvents="none" testID="video-crop-kept" style={{ position: 'absolute', ...r, borderWidth: 1, borderColor: neutral.white }}>
            {draft
              ? [1, 2].map((k) => (
                  <View key={k}>
                    <View style={{ position: 'absolute', left: (r.width * k) / 3, top: 0, height: r.height, width: 1, backgroundColor: cinemaDark.inkSoft }} />
                    <View style={{ position: 'absolute', top: (r.height * k) / 3, left: 0, width: r.width, height: 1, backgroundColor: cinemaDark.inkSoft }} />
                  </View>
                ))
              : null}
          </View>
          {CORNERS.map((k) => {
            const left = k === 'tl' || k === 'bl';
            const top = k === 'tl' || k === 'tr';
            const x = left ? r.left - line : r.left + r.width - arm + line;
            const y = top ? r.top - line : r.top + r.height - arm + line;
            return (
              <View key={k} pointerEvents="none" testID={`video-crop-${k}`} style={{ position: 'absolute', left: x, top: y, width: arm, height: arm }}>
                {/* White with a dark edge, so the corners show on any picture. */}
                <View style={{ position: 'absolute', [top ? 'top' : 'bottom']: 0, left: 0, right: 0, height: line * 2, backgroundColor: neutral.white, borderWidth: 0.5, borderColor: cinemaDark.glassStrong }} />
                <View style={{ position: 'absolute', [left ? 'left' : 'right']: 0, top: 0, bottom: 0, width: line * 2, backgroundColor: neutral.white, borderWidth: 0.5, borderColor: cinemaDark.glassStrong }} />
              </View>
            );
          })}
          {SIDES.map((k) => {
            const flat = k === 'top' || k === 'bottom';
            const len = Math.min(arm * 1.4, (flat ? r.width : r.height) / 3);
            const pos = flat
              ? { left: r.left + r.width / 2 - len / 2, top: (k === 'top' ? r.top : r.top + r.height) - line, width: len, height: line * 2 }
              : { top: r.top + r.height / 2 - len / 2, left: (k === 'left' ? r.left : r.left + r.width) - line, height: len, width: line * 2 };
            return <View key={k} pointerEvents="none" testID={`video-crop-${k}`} style={{ position: 'absolute', ...pos, backgroundColor: neutral.white, borderWidth: 0.5, borderColor: cinemaDark.glassStrong }} />;
          })}
        </>
      ) : null}
    </View>
  );
}

/** Under the picture: the shape, and for mouse, trackpad, keyboard and TV the sliders that match the gestures. */
export function CropPanel({ crop, W, H, onChange, flip, onTurn, onFlip }: { crop: Crop | null; W: number; H: number; onChange: (c: Crop | null) => void; flip: boolean; onTurn: (by: 90 | -90) => void; onFlip: () => void }) {
  const { w } = useApp();
  const buttons = useInputKind().buttons;
  const c = crop ?? wholePicture();
  const zoom = cropZoom(c, W, H);
  const roomX = 1 - c.w;
  const roomY = 1 - c.h;
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  const px = cropPixels(W, H, crop);
  return (
    <View style={{ gap: space.sm }}>
      {/* Turn and flip, the same buttons as the photo editor's (owner, 2026-12-15). */}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        <Button size="sm" variant="secondary" label={w.t('editor.turnLeft')} onPress={() => onTurn(-90)} testID="video-turn-left" />
        <Button size="sm" variant="secondary" label={w.t('editor.turnRight')} onPress={() => onTurn(90)} testID="video-turn-right" />
        <Button size="sm" variant="secondary" selected={flip} label={w.t('editor.flip')} onPress={onFlip} testID="video-flip" />
      </View>
      <Choice<CropShape> order={{ fixed: 'amounts' }}
        label={w.t('videoEditor.shape')}
        value={c.shape}
        onChange={(shape) => onChange(shape === 'free' && !crop ? null : cropFor(shape, W, H))}
        options={SHAPES.map((s) => ({ value: s, label: w.t(`videoEditor.shape.${s.replace(':', 'x')}` as WordKey) }))}
        testID="video-crop-shape"
      />
      {/* The size it saves at, never upscaled; a note when that is below HD. */}
      <Text variant="meta.footnote" tone={px.belowHd ? 'primary' : 'secondary'} testID="video-crop-size">
        {px.belowHd ? w.t('videoEditor.cropBelowHd', { w: px.width, h: px.height }) : w.t('videoEditor.cropSaves', { w: px.width, h: px.height })}
      </Text>
      {buttons ? (
        <>
          <Slider label={w.t('editor.width')} value={c.w} min={C.minShare} max={1} step={0.05} format={pct} onChange={(v) => onChange(setCropSize(c, v, c.h))} testID="video-crop-width" />
          <Slider label={w.t('editor.height')} value={c.h} min={C.minShare} max={1} step={0.05} format={pct} onChange={(v) => onChange(setCropSize(c, c.w, v))} testID="video-crop-height" />
          <Slider label={w.t('editor.zoom')} value={zoom} min={1} max={1 / C.minShare} step={0.25} centre={1} format={(v) => `${v.toFixed(2)}×`} onChange={(v) => onChange(setCropZoom(c, v, W, H))} testID="video-crop-zoom" />
          {roomX > 0.001 ? <Slider label={w.t('editor.across')} value={c.x / roomX} min={0} max={1} step={0.05} format={pct} onChange={(v) => onChange({ ...c, x: Math.round(v * roomX * 10000) / 10000 })} testID="video-crop-across" /> : null}
          {roomY > 0.001 ? <Slider label={w.t('editor.down')} value={c.y / roomY} min={0} max={1} step={0.05} format={pct} onChange={(v) => onChange({ ...c, y: Math.round(v * roomY * 10000) / 10000 })} testID="video-crop-down" /> : null}
        </>
      ) : (
        <Text variant="meta.footnote" tone="secondary">{w.t('videoEditor.cropHint')}</Text>
      )}
    </View>
  );
}
