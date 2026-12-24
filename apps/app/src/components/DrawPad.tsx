/** Drawing paper for Swap Games (registers/swap-games.v1.json): a finger, a pen or a mouse; six colours, Undo line and Clear. */
import { useMemo, useRef, useState } from 'react';
import { PanResponder, Platform, Pressable, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import type { WordKey } from '@yuhshi/i18n';
import { swapGames as G } from '@yuhshi/registers/swap-games';
import { borderWidth, brand, neutral, parts, radius, space, touchTarget } from '@yuhshi/tokens';
import { Button, Text, useTheme } from '@yuhshi/ui';
import { useApp } from '../context';
import { linePath, type Line } from '../drawing-path';

const COLOURS = [['ink', brand.universe], ['spirit', brand.spirit], ['human', brand.human], ['pulse', brand.pulse], ['horizon', brand.horizon], ['orbit', brand.orbit]] as const;
const S = parts.swap;
const surface = { touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none', WebkitTouchCallout: 'none', cursor: 'crosshair' };

export function DrawPad({ lines, onChange, paper }: { lines: Line[]; onChange: (lines: Line[]) => void; paper: { current: unknown } }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const [colour, setColour] = useState<string>(COLOURS[0][1]);
  const [width, setWidth] = useState(0);
  const [now, setNow] = useState<Line | null>(null);
  // The pen reads the newest values: the responder is made once, so a line is never cut by a redraw.
  const live = useRef({ lines, onChange, colour, width, line: null as Line | null, x: 0, y: 0 });
  Object.assign(live.current, { lines, onChange, colour, width });
  const pan = useMemo(() => {
    const add = (x: number, y: number) => {
      const s = live.current;
      if (!s.line || !s.width || s.line.at.length >= G.drawing.maxPoints) return;
      const keep = (v: number, most: number) => Math.round(Math.min(most, Math.max(0, v / s.width)) * 1000) / 1000;
      s.line = { ...s.line, at: [...s.line.at, keep(x, 1), keep(y, 1 / S.paperAspect)] };
      setNow(s.line);
    };
    const end = () => {
      const s = live.current;
      if (s.line?.at.length) s.onChange([...s.lines, s.line]);
      s.line = null;
      setNow(null);
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        const s = live.current;
        s.line = { colour: s.colour, at: [] };
        s.x = e.nativeEvent.locationX;
        s.y = e.nativeEvent.locationY;
        add(s.x, s.y);
      },
      onPanResponderMove: (_e, g) => add(live.current.x + g.dx, live.current.y + g.dy),
      onPanResponderRelease: end,
      onPanResponderTerminate: end,
    });
  }, []);
  const all = now ? [...lines, now] : lines;
  const scale = width / G.drawing.sizePx;
  return (
    <View style={{ gap: space.sm, maxWidth: S.paperMax, width: '100%' }}>
      <View
        ref={paper as never}
        collapsable={false}
        accessible
        accessibilityRole="image"
        accessibilityLabel={w.t('game.paper')}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        {...pan.panHandlers}
        testID="draw-paper"
        style={[{ width: '100%', aspectRatio: S.paperAspect, borderRadius: radius.md, borderWidth: borderWidth.control, borderColor: colors.border.control, backgroundColor: neutral.white, overflow: 'hidden', direction: 'ltr' }, Platform.OS === 'web' ? (surface as object) : null]}
      >
        {width ? (
          <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}>
            <Svg width="100%" height="100%">
              {all.map((l, i) => <Path key={i} d={linePath(l, width)} stroke={l.colour} strokeWidth={G.drawing.lineWidth * scale} strokeLinecap="round" strokeLinejoin="round" fill="none" />)}
            </Svg>
          </View>
        ) : null}
      </View>
      <View accessibilityRole="radiogroup" accessibilityLabel={w.t('game.colour')} style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {COLOURS.map(([id, value]) => (
          <Pressable key={id} accessibilityRole="radio" accessibilityState={{ checked: colour === value }} aria-checked={colour === value} accessibilityLabel={w.t(`game.colour.${id}` as WordKey)} onPress={() => setColour(value)} testID={`draw-${id}`} style={{ width: touchTarget.min, height: touchTarget.min, alignItems: 'center', justifyContent: 'center' }}>
            <View style={{ padding: space.xxs, borderRadius: radius.full, borderWidth: borderWidth.control, borderColor: colour === value ? colors.text.primary : 'transparent' }}>
              <View style={{ width: S.dot, height: S.dot, borderRadius: radius.full, backgroundColor: value, borderWidth: borderWidth.hairline, borderColor: colors.border.control }} />
            </View>
          </Pressable>
        ))}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        <Button size="sm" variant="secondary" icon="undo" label={w.t('game.undoLine')} disabled={!lines.length} onPress={() => onChange(lines.slice(0, -1))} testID="draw-undo" />
        <Button size="sm" variant="ghost" icon="delete" label={w.t('game.clear')} disabled={!lines.length} onPress={() => onChange([])} testID="draw-clear" />
      </View>
      <Text variant="meta.footnote" tone="secondary">{w.t('game.drawHint')}</Text>
    </View>
  );
}
