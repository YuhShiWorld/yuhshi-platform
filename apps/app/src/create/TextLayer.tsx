/**
 * Text on pictures and videos, YuhShi-style (open build list B11): the layer over the picture in every editor (photos,
 * videos, YuhYarns, exchange photos, covers). Words, emoji, flags and stickers sit where they will be saved.
 *
 * - Touch: one finger moves an item anywhere; two fingers pinch it bigger or smaller and twist it a full 360°; it
 *   snaps onto the centre lines (shown while they hold it); dragged onto the bin at the foot, it is removed. A tap
 *   chooses an item; a tap on chosen words types straight onto the picture.
 * - Mouse, keyboard and TV (rule "gestures": a button for every gesture where there is no touch): drag with the
 *   mouse; arrows move, + and − size, [ and ] turn, Enter types, Delete removes; the panel has the same as buttons.
 * - Screen readers: every item is named and has the same actions.
 *
 * On a video, only the items showing at the playing moment are drawn (`showsAt`). Nothing here is saved by itself:
 * a change is one step in the editor's history, taken when the finger lets go.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Image, PanResponder, Platform, Text as RNText, View, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import type { WordKey } from '@yuhshi/i18n';
import { brand, cinemaDark, iconSize, parts, space } from '@yuhshi/tokens';
import { Flag, Icon, OnPictureField, useInputKind, useReducedMotion, useTheme } from '@yuhshi/ui';
import { useApp } from '../context';
import { StickerArt } from '../components/StickerArt';
import { dayStickerBox, dayStickerUri, dayStickerWords, isDaySticker, readyDayStickers } from './day-studio';
import { shapePath } from './draw';
import type { TextItem } from './edits';
import { binOf, COLOURS, SIZE_MIN, clamp, inBin, itemWords, lookOf, paintOf, pinch, showsAt, sizeMax, snapTo, turnTo, twoFingers } from './text-layer';

type Live = { id: string; x: number; y: number; size: number; angle: number; across: boolean; down: boolean; overBin: boolean } | null;

export function TextLayer({
  items,
  onChange,
  active,
  at,
  selected,
  onSelect,
  editing,
  onEditing,
  testID = 'text-layer',
}: {
  items: TextItem[];
  onChange: (items: TextItem[]) => void;
  /** The text tool is open: items can be chosen, moved, sized, turned and typed. Otherwise they are only drawn. */
  active: boolean;
  /** The playing moment of a video, in seconds of the result; null on a photo. */
  at: number | null;
  selected: string | null;
  onSelect: (id: string | null) => void;
  editing: string | null;
  onEditing: (id: string | null) => void;
  testID?: string;
}) {
  const { w } = useApp();
  const { colors } = useTheme();
  const [box, setBox] = useState({ width: 0, height: 0 });
  const [live, setLive] = useState<Live>(null);
  const shown = items.filter((t) => t.id === editing || t.id === live?.id || showsAt(t, at));
  return (
    <View
      pointerEvents={active ? 'box-none' : 'none'}
      onLayout={(e: LayoutChangeEvent) => setBox({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}
      style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, overflow: 'hidden' }}
      testID={testID}
    >
      {/* A tap on the picture away from every item lets go of the chosen one. */}
      {active && selected ? (
        <View
          accessible={false}
          onStartShouldSetResponder={() => true}
          onResponderRelease={() => {
            onEditing(null);
            onSelect(null);
          }}
          style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 }}
        />
      ) : null}
      {live?.across ? <View pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, left: box.width / 2 - parts.textOnPicture.guide / 2, width: parts.textOnPicture.guide, backgroundColor: brand.human }} testID={`${testID}-guide-across`} /> : null}
      {live?.down ? <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: box.height / 2 - parts.textOnPicture.guide / 2, height: parts.textOnPicture.guide, backgroundColor: brand.human }} testID={`${testID}-guide-down`} /> : null}
      {box.width > 0
        ? shown.map((t) => (
            <Item
              key={t.id}
              item={live?.id === t.id ? { ...t, x: live.x, y: live.y, size: live.size, angle: live.angle } : t}
              box={box}
              active={active}
              chosen={selected === t.id}
              typing={editing === t.id}
              onLive={setLive}
              onCommit={(next) => {
                setLive(null);
                if (next === 'remove') {
                  onSelect(null);
                  onEditing(null);
                  onChange(items.filter((x) => x.id !== t.id));
                } else onChange(items.map((x) => (x.id === t.id ? { ...x, ...next } : x)));
              }}
              onWords={(text) => onChange(items.map((x) => (x.id === t.id ? { ...x, text, prompt: undefined } : x)))}
              onTap={() => {
                // A template's empty place opens for writing with one tap.
                if (t.prompt) onSelect(t.id);
                if ((selected === t.id || t.prompt) && (t.kind ?? 'text') === 'text') onEditing(t.id);
                else onSelect(t.id);
              }}
              onChoose={() => onSelect(t.id)}
              onDoneTyping={() => {
                onEditing(null);
                // Words left empty are taken away; nothing empty is ever saved on a picture.
                if (!items.find((x) => x.id === t.id)?.text.trim() && (t.kind ?? 'text') === 'text') onChange(items.filter((x) => x.id !== t.id));
              }}
            />
          ))
        : null}
      {live ? (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: binOf(box).x - binOf(box).reach,
            top: binOf(box).y - binOf(box).reach,
            width: binOf(box).reach * 2,
            height: binOf(box).reach * 2,
            borderRadius: binOf(box).reach,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: live.overBin ? colors.state.error.text : cinemaDark.scrim,
            transform: [{ scale: live.overBin ? 1.15 : 1 }],
          }}
          accessibilityLabel={w.t('editor.bin')}
          testID={`${testID}-bin`}
        >
          <Icon name="delete" size={Math.min(iconSize.md, binOf(box).reach)} color={cinemaDark.ink} />
        </View>
      ) : null}
    </View>
  );
}

function Item({
  item,
  box,
  active,
  chosen,
  typing,
  onLive,
  onCommit,
  onWords,
  onTap,
  onChoose,
  onDoneTyping,
}: {
  item: TextItem;
  box: { width: number; height: number };
  active: boolean;
  chosen: boolean;
  typing: boolean;
  onLive: (l: Live) => void;
  onCommit: (next: Partial<TextItem> | 'remove') => void;
  onWords: (text: string) => void;
  onTap: () => void;
  onChoose: () => void;
  onDoneTyping: () => void;
}) {
  const { w } = useApp();
  const { colors } = useTheme();
  const input = useInputKind();
  const reduced = useReducedMotion();
  const kind = item.kind ?? 'text';
  const px = Math.max(12, item.size * box.width);
  const angle = item.angle ?? 0;
  // The newest values for the gesture, which is made once.
  const now = useRef({ item, box, onLive, onCommit, onTap });
  now.current = { item, box, onLive, onCommit, onTap };
  const responder = useMemo(() => {
    let start = { x: 0, y: 0, size: 0, angle: 0 };
    let fingers: { distance: number; angle: number } | null = null;
    let moved = false;
    let last: Live = null;
    const point = (e: GestureResponderEvent, i: number) => {
      const t = e.nativeEvent.touches[i];
      return t ? { x: t.pageX, y: t.pageY } : null;
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      // A hold or a twist is never handed to a scrolling area behind the picture.
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        const t = now.current.item;
        start = { x: t.x, y: t.y, size: t.size, angle: t.angle ?? 0 };
        fingers = null;
        moved = false;
        last = null;
      },
      onPanResponderMove: (e, g) => {
        const b = now.current.box;
        const a = point(e, 0);
        const c = point(e, 1);
        let next = { x: start.x, y: start.y, size: start.size, angle: start.angle };
        if (a && c) {
          const f = twoFingers(a, c);
          fingers ??= f;
          next = { ...next, ...pinch({ size: start.size, angle: start.angle }, fingers, f, sizeMax(now.current.item.kind)) };
          moved = true;
        } else if (Math.hypot(g.dx, g.dy) > 4 || moved) {
          moved = true;
          next.x = start.x + g.dx / b.width;
          next.y = start.y + g.dy / b.height;
        } else return;
        const s = snapTo(next.x, next.y);
        // The finger's place inside the picture, for the bin at its foot.
        const fx = start.x * b.width + g.dx;
        const fy = start.y * b.height + g.dy;
        last = { id: now.current.item.id, x: s.x, y: s.y, size: next.size, angle: next.angle, across: s.across, down: s.down, overBin: !(a && c) && inBin({ x: fx, y: fy }, b) };
        now.current.onLive(last);
      },
      onPanResponderRelease: () => {
        if (!moved || !last) {
          now.current.onLive(null);
          now.current.onTap();
          return;
        }
        if (last.overBin) now.current.onCommit('remove');
        else now.current.onCommit({ x: last.x, y: last.y, size: last.size, angle: last.angle });
      },
      onPanResponderTerminate: () => now.current.onLive(null),
    });
  }, []);
  useEffect(() => () => onLive(null), [onLive]);

  // The same moves as buttons and keys, for a mouse, keyboard, TV or screen reader.
  const nudge = (d: Partial<{ dx: number; dy: number; size: number; turn: number }>) =>
    onCommit({
      x: clamp(item.x + (d.dx ?? 0), 0, 1),
      y: clamp(item.y + (d.dy ?? 0), 0, 1),
      size: clamp(item.size * (d.size ?? 1), SIZE_MIN, sizeMax(kind)),
      angle: turnTo(angle + (d.turn ?? 0)),
    });
  const step = 0.02;
  const words = itemWords(item) || w.t('editor.emptyText');
  const name =
    kind === 'blur' ? w.t('blur.item') : kind === 'shape' ? w.t(`draw.shape.${item.code}` as WordKey) : kind === 'flag' ? w.t('editor.itemFlag', { country: w.country(item.code ?? '') }) : kind === 'sticker' && isDaySticker(item.code) ? dayStickerWords(item.code, (k, p) => w.t(k, p)) : kind === 'sticker' ? w.t('editor.itemSticker') : kind === 'emoji' ? w.t('editor.itemEmoji', { emoji: item.text }) : w.t('editor.itemText', { text: words });
  const actions = [
    { name: 'activate', label: kind === 'text' ? w.t('editor.typeHere') : w.t('editor.choose') },
    { name: 'moveUp', label: w.t('editor.moveUp') },
    { name: 'moveDown', label: w.t('editor.moveDown') },
    { name: 'moveLeft', label: w.t('editor.moveLeft') },
    { name: 'moveRight', label: w.t('editor.moveRight') },
    { name: 'bigger', label: w.t('editor.bigger') },
    { name: 'smaller', label: w.t('editor.smaller') },
    { name: 'turn', label: w.t('editor.turn') },
    { name: 'remove', label: w.t('editor.removeItem') },
  ];
  const act = (a: string) => {
    if (a === 'activate') return onTap();
    if (a === 'moveUp') return nudge({ dy: -step });
    if (a === 'moveDown') return nudge({ dy: step });
    if (a === 'moveLeft') return nudge({ dx: -step });
    if (a === 'moveRight') return nudge({ dx: step });
    if (a === 'bigger') return nudge({ size: 1.1 });
    if (a === 'smaller') return nudge({ size: 1 / 1.1 });
    if (a === 'turn') return nudge({ turn: 15 });
    if (a === 'remove') return onCommit('remove');
  };
  const keys = (e: { nativeEvent: { key: string }; preventDefault?: () => void }) => {
    if (typing) return;
    const map: Record<string, string> = { ArrowUp: 'moveUp', ArrowDown: 'moveDown', ArrowLeft: 'moveLeft', ArrowRight: 'moveRight', '+': 'bigger', '=': 'bigger', '-': 'smaller', ']': 'turn', Delete: 'remove', Backspace: 'remove', Enter: 'activate' };
    if (e.nativeEvent.key === '[') {
      e.preventDefault?.();
      return nudge({ turn: -15 });
    }
    const a = map[e.nativeEvent.key];
    if (a) {
      e.preventDefault?.();
      act(a);
    }
  };

  const p = paintOf(item);
  const big = Math.max(box.width, box.height) * 2;
  const shape = kind === 'shape' ? shapePath(item.code, px) : null;
  const content =
    kind === 'blur' ? (
      // The blur itself is painted into the picture, so it is seen exactly as it will be saved; this is what is held.
      <View style={{ width: px, height: px }} />
    ) : shape ? (
      <Svg width={px * 1.2} height={px * 0.9} viewBox={`${-px * 0.6} ${-px * 0.45} ${px * 1.2} ${px * 0.9}`}>
        <Path d={shape.d} stroke={COLOURS[lookOf(item).colour]} strokeWidth={shape.width} strokeLinecap="round" strokeLinejoin="round" fill="none" />
      </Svg>
    ) : kind === 'flag' ? (
      <Flag code={item.code ?? ''} size={px} />
    ) : kind === 'sticker' && isDaySticker(item.code) ? (
      <DayStickerPicture code={item.code} size={px} />
    ) : kind === 'sticker' ? (
      <StickerArt id={item.code ?? ''} size={px} color={colors.text.primary} still={reduced} />
    ) : typing ? (
      <OnPictureField value={item.prompt ? '' : item.text} onChangeText={onWords} onDone={onDoneTyping} label={w.t('editor.typeHere')} fontSize={px} color={p.ink} stroke={p.stroke} testID="text-layer-typing" />
    ) : (
      <RNText
        allowFontScaling={false}
        style={{
          fontSize: px,
          lineHeight: px * 1.25,
          fontWeight: '700',
          color: p.ink,
          textAlign: 'center',
          ...(p.box && kind === 'text' ? { backgroundColor: p.box, borderRadius: px * 0.4, paddingHorizontal: px / 2, paddingVertical: px * 0.12, overflow: 'hidden' } : null),
          ...(p.shadow && kind === 'text' ? { textShadowColor: cinemaDark.glassStrong, textShadowRadius: px * 0.25, textShadowOffset: { width: 0, height: px * 0.04 } } : null),
          ...(p.stroke && kind === 'text' ? { textShadowColor: p.stroke, textShadowRadius: Math.max(2, px * 0.12) } : null),
        }}
      >
        {item.text}
      </RNText>
    );
  return (
    <View
      pointerEvents="box-none"
      style={{ position: 'absolute', left: item.x * box.width - big / 2, top: item.y * box.height - big / 2, width: big, height: big, alignItems: 'center', justifyContent: 'center' }}
    >
      <View
        {...(active && !typing ? responder.panHandlers : null)}
        accessible={active}
        accessibilityRole="adjustable"
        accessibilityLabel={name}
        accessibilityState={{ selected: chosen }}
        accessibilityActions={active ? actions : undefined}
        onAccessibilityAction={(e) => act(e.nativeEvent.actionName)}
        // A keyboard user who reaches an item chooses it; its chosen edge is the focus ring.
        {...(Platform.OS === 'web' && active ? ({ focusable: true, onClick: (e: { stopPropagation: () => void }) => e.stopPropagation(), onKeyDown: keys, onFocus: () => !chosen && onChoose() } as object) : null)}
        style={{
          maxWidth: box.width * 0.92,
          transform: [{ rotate: `${angle}deg` }],
          padding: kind === 'blur' ? 0 : space.xxs,
          borderRadius: kind === 'blur' ? 0 : space.xs,
          borderWidth: active && (chosen || kind === 'blur' || item.prompt) ? parts.textOnPicture.chosenEdge : 0,
          ...(item.prompt && active && !typing ? { opacity: 0.8 } : null),
          borderColor: chosen ? brand.human : cinemaDark.ink,
          borderStyle: input.finePointer && !input.coarsePointer ? 'solid' : 'dashed',
          ...(Platform.OS === 'web' ? ({ cursor: active ? 'move' : 'default', userSelect: 'none', touchAction: 'none', outlineStyle: 'none' } as object) : null),
        }}
        testID={`text-item-${item.id}`}
      >
        {content}
      </View>
    </View>
  );
}

/** A YuhShi Day sticker on the picture, at its own width, drawn from the same art the saved picture uses. */
function DayStickerPicture({ code, size }: { code: string; size: number }) {
  const [uri, setUri] = useState<string | null>(() => dayStickerUri(code));
  useEffect(() => {
    if (uri) return;
    let live = true;
    void readyDayStickers().then(() => live && setUri(dayStickerUri(code)));
    return () => {
      live = false;
    };
  }, [code, uri]);
  const box = dayStickerBox(code, size);
  return uri ? <Image source={{ uri }} style={{ width: box.w, height: box.h }} resizeMode="contain" accessibilityIgnoresInvertColors /> : <View style={{ width: box.w, height: box.h }} />;
}
