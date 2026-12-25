/** A lens as a still drawing (registers/lenses.v1.json): the small pictures people choose from, and the photo editor on phones. */
import { useId } from 'react';
import { View } from 'react-native';
import Svg, { Circle, Defs, G, Image, Path, LinearGradient, RadialGradient, Rect, Stop, Text } from 'react-native-svg';
import { backShapes, isOwnBack, lenses, lensShapes, type Back, type LensPick, type Shape } from '@yuhshi/registers/lenses';
import { lensArtUri } from '../create/lens';

type Size = { width: number; height: number };
export function LensSvg({ lens, at = lenses.motion.stillAt, ...size }: Size & { lens: LensPick; at?: number }) {
  return <Drawing {...size} shapes={lensShapes(lens, size.width, size.height, at)} art={lens.id} />;
}

/** A background as a small picture: the scene, or a room more and more out of focus. */
export function BackSvg({ back, ...size }: Size & { back: Back | null }) {
  if (isOwnBack(back)) {
    const { from, to, shapes } = backShapes(back, size.width, size.height);
    return <Drawing {...size} shapes={shapes} sky={[from, to]} />;
  }
  const u = size.width;
  const room = ([[0.2, 0.22, 0.16, '#F5B942'], [0.82, 0.3, 0.13, '#20C6B2'], [0.78, 0.74, 0.1, '#FF705E'], [0.14, 0.7, 0.12, '#FFFFFF']] as const).flatMap(([x, y, r, colour]): Shape[] =>
    back ? [{ k: 'glow', x: x * u, y: y * u, r: r * u * (back === 'soft' ? 1.7 : 3), colour, a: back === 'soft' ? 0.95 : 0.6 }] : [{ k: 'dot', x: x * u, y: y * u, r: r * u, colour, a: 0.9 }],
  );
  return <Drawing {...size} shapes={room} />;
}

function Drawing({ shapes, art, sky, width, height }: Size & { shapes: Shape[]; art?: string; sky?: [string, string] }) {
  const id = useId().replace(/\W/g, '');
  const lights = [...new Set(shapes.flatMap((s) => (s.k === 'glow' ? [s.colour] : [])))];
  const name = (c: string) => `${id}${lights.indexOf(c)}`;
  return (
    <View pointerEvents="none" aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ position: 'absolute', left: 0, top: 0, width, height }}>
      <Svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
        <Defs>
          {sky ? (
            <LinearGradient id={`${id}sky`} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={sky[0]} />
              <Stop offset="1" stopColor={sky[1]} />
            </LinearGradient>
          ) : null}
          {lights.map((c) => (
            <RadialGradient key={c} id={name(c)} cx="50%" cy="50%" r="50%">
              <Stop offset="0" stopColor={c} stopOpacity={1} />
              <Stop offset="1" stopColor={c} stopOpacity={0} />
            </RadialGradient>
          ))}
        </Defs>
        {sky ? <Rect width={width} height={height} fill={`url(#${id}sky)`} /> : null}
        {shapes.map((s, i) => {
          if (s.k === 'glow') return <Circle key={i} cx={s.x} cy={s.y} r={s.r} fill={`url(#${name(s.colour)})`} opacity={s.a} />;
          if (s.k === 'dot') return <Circle key={i} cx={s.x} cy={s.y} r={s.r} fill={s.colour} opacity={s.a} />;
          if (s.k === 'path') return <Path key={i} d={s.d} transform={`translate(${s.x} ${s.y}) rotate(${s.turn}) scale(${s.s})`} opacity={s.a} {...(s.line ? { fill: 'none', stroke: s.colour, strokeWidth: s.line } : { fill: s.colour })} />;
          if (s.k === 'art') return <Image key={i} href={lensArtUri(art!)} x={-s.w / 2} y={-s.h / 2} width={s.w} height={s.h} preserveAspectRatio="none" transform={`translate(${s.x} ${s.y})${s.flip ? ' scale(-1 1)' : ''}`} opacity={s.a} />;
          const foot = s.x + s.tail * s.w * 0.28;
          const y = s.y + s.h / 2;
          return (
            <G key={i} opacity={s.a}>
              <Rect x={s.x - s.w / 2} y={s.y - s.h / 2} width={s.w} height={s.h} rx={s.h / 2} fill={s.colour} />
              <Path d={`M${foot - s.size * 0.35} ${y - 1}L${foot + s.tail * s.size * 0.35} ${y + s.size * 0.5}L${foot + s.size * 0.35} ${y - 1}Z`} fill={s.colour} />
              <Text x={s.x} y={s.y + s.size * 0.36} fontSize={s.size} fontWeight="700" fontFamily="Figtree_700Bold, Noto Sans, Noto Sans Arabic, sans-serif" textAnchor="middle" fill={s.ink}>{s.words}</Text>
            </G>
          );
        })}
      </Svg>
    </View>
  );
}
