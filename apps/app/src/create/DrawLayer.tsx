/**
 * Drawing straight onto the picture in YuhEdit: a finger, a pen or the mouse makes a line, which is one step in the
 * history when it ends. With the eraser, a line is touched away whole. Outside the draw tool the lines are only shown.
 * Nobody needs to draw: the panel's shapes are placed with buttons and keys (rule "every-device").
 */
import { useMemo, useRef, useState } from 'react';
import { PanResponder, Platform, View, type LayoutChangeEvent } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { addPoint, D, lineShows, lineUnder, strokesOf, type DrawnLine } from './draw';

let next = 1;

export function DrawLayer({ lines, onChange, active, at, make, erasing, testID = 'draw-layer' }: {
  lines: DrawnLine[];
  onChange: (lines: DrawnLine[]) => void;
  active: boolean;
  /** The playing moment of a video, in seconds of the result; null on a photo. */
  at: number | null;
  /** The pen as it is set now, with its time on a video. */
  make: () => Omit<DrawnLine, 'id' | 'at'>;
  erasing: boolean;
  testID?: string;
}) {
  const [box, setBox] = useState({ width: 0, height: 0 });
  const [live, setLive] = useState<DrawnLine | null>(null);
  const [gone, setGone] = useState<string[]>([]);
  const now = useRef({ lines, onChange, make, erasing, box, at });
  now.current = { lines, onChange, make, erasing, box, at };
  const hands = useMemo(() => {
    let line: DrawnLine | null = null;
    let from = { x: 0, y: 0 };
    let taken: string[] = [];
    const wipe = (x: number, y: number) => {
      const n = now.current;
      const id = lineUnder(n.lines.filter((l) => !taken.includes(l.id) && lineShows(l, n.at)), x, y, n.box.width, n.box.height);
      if (id) setGone((taken = [...taken, id]));
    };
    const end = () => {
      const n = now.current;
      if (taken.length) n.onChange(n.lines.filter((l) => !taken.includes(l.id)));
      else if (line && n.lines.length < D.maxLines) n.onChange([...n.lines, line]);
      line = null;
      taken = [];
      setLive(null);
      setGone([]);
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        const n = now.current;
        from = { x: e.nativeEvent.locationX, y: e.nativeEvent.locationY };
        taken = [];
        line = null;
        if (n.erasing) return wipe(from.x, from.y);
        line = { id: `d${Date.now().toString(36)}${next++}`, ...n.make(), at: addPoint([], from.x / n.box.width, from.y / n.box.height) };
        setLive(line);
      },
      onPanResponderMove: (_, g) => {
        const n = now.current;
        const x = from.x + g.dx, y = from.y + g.dy;
        if (n.erasing) return wipe(x, y);
        if (!line) return;
        const at = addPoint(line.at, x / n.box.width, y / n.box.height);
        if (at !== line.at) setLive((line = { ...line, at }));
      },
      onPanResponderRelease: end,
      // Something took the touch away (a call, Quick hide): what was drawn so far stays.
      onPanResponderTerminate: end,
    });
  }, []);
  const shown = [...lines.filter((l) => !gone.includes(l.id) && lineShows(l, at)), ...(live ? [live] : [])];
  return (
    <View
      {...(active ? hands.panHandlers : null)}
      pointerEvents={active ? 'auto' : 'none'}
      // Drawing is never also a tap on the video behind it.
      {...(Platform.OS === 'web' && active ? ({ onClick: (e: { stopPropagation: () => void }) => e.stopPropagation() } as object) : null)}
      onLayout={(e: LayoutChangeEvent) => setBox({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}
      style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, overflow: 'hidden', ...(Platform.OS === 'web' ? ({ touchAction: active ? 'none' : 'auto', cursor: active ? 'crosshair' : 'default', userSelect: 'none' } as object) : null) }}
      testID={testID}
    >
      {box.width && shown.length ? (
        <Svg width={box.width} height={box.height} pointerEvents="none">
          {shown.flatMap((l) => strokesOf(l, box.width, box.height).map((s, i) => <Path key={`${l.id}-${i}`} d={s.d} stroke={s.colour} strokeOpacity={s.alpha} strokeWidth={s.width} strokeLinecap="round" strokeLinejoin="round" fill="none" />))}
        </Svg>
      ) : null}
    </View>
  );
}
