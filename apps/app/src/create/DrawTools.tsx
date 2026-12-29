/** The draw tool's panel, under the picture: the pen, its size and colour, the eraser, and shapes for who can't or won't draw. */
import { useState } from 'react';
import { View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { space } from '@yuhshi/tokens';
import { Button, Choice, OptionRow, Segmented, Text } from '@yuhshi/ui';
import { useApp } from '../context';
import { D, PENS, PEN_SIZES, SHAPES, type DrawnLine, type Pen, type PenSize, type Shape } from './draw';
import { ColourDots } from './ColourDots';
import { newItem, timesFor, WHEN, type Colour, type When } from './text-layer';
import type { TextItem } from './edits';

export interface PenSet {
  pen: Pen;
  size: PenSize;
  colour: Colour;
  erasing: boolean;
  when: When;
}
/** What the pen is set to stays while YuhEdit is open; it is never part of the edit's history. */
export const usePen = () => useState<PenSet>({ pen: 'pen', size: 'medium', colour: 'pulse', erasing: false, when: 'all' });
export const makeLine = (p: PenSet, video?: { now: number; length: number }): Omit<DrawnLine, 'id' | 'at'> => ({ pen: p.pen, size: p.size, colour: p.colour, ...(video ? timesFor(p.when, video.now, video.length) : {}) });

export function DrawPanel({ pen, onPen, lines, onLines, onShape, video }: {
  pen: PenSet;
  onPen: (p: PenSet) => void;
  lines: DrawnLine[];
  onLines: (l: DrawnLine[]) => void;
  /** A shape goes on the picture like words do, and the text tool opens on it. */
  onShape: (t: TextItem) => void;
  /** On a video; its Play is here, since a touch on the picture draws. */
  video?: { now: number; length: number; playing: boolean; play: () => void };
}) {
  const { w } = useApp();
  return (
    <View style={{ gap: space.md }} testID="draw-tools">
      <Text variant="meta.footnote" tone="secondary" accessibilityLiveRegion="polite">{w.t(lines.length >= D.maxLines ? 'draw.full' : pen.erasing ? 'draw.eraseHint' : 'draw.hint')}</Text>
      <OptionRow<Pen | 'eraser'>
        label={w.t('draw.pens')}
        value={pen.erasing ? 'eraser' : pen.pen}
        onChange={(p) => onPen(p === 'eraser' ? { ...pen, erasing: true } : { ...pen, pen: p, erasing: false })}
        options={[...PENS, 'eraser' as const].map((p) => ({ value: p, label: w.t(`draw.pen.${p}` as WordKey) }))}
        testID="draw-pen"
      />
      {pen.pen === 'fusion' || pen.erasing ? null : <ColourDots value={pen.colour} onChange={(colour) => onPen({ ...pen, colour, erasing: false })} testID="draw-colour" />}
      <Segmented<PenSize> label={w.t('draw.size')} value={pen.size} onChange={(size) => onPen({ ...pen, size })} options={PEN_SIZES.map((s) => ({ value: s, label: w.t(`draw.size.${s}` as WordKey) }))} testID="draw-size" />
      {video ? (
        <Choice<When> order={{ fixed: 'scale' }} label={w.t('editor.when')} value={pen.when} onChange={(when) => onPen({ ...pen, when })} options={WHEN.map((v) => ({ value: v, label: w.t(`editor.when.${v}` as WordKey) }))} layout="menu" flush testID="draw-when" />
      ) : null}
      {lines.length || video ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          {video ? <Button size="sm" variant="secondary" icon={video.playing ? 'pause' : 'play'} label={w.t(video.playing ? 'videoEditor.pause' : 'videoEditor.play')} onPress={video.play} testID="draw-play" /> : null}
          {lines.length ? <Button size="sm" variant="ghost" label={w.t('draw.clear')} onPress={() => { onPen({ ...pen, erasing: false }); onLines([]); }} testID="draw-clear" /> : null}
        </View>
      ) : null}
      <View style={{ gap: space.sm }}>
        <Text variant="label.control" tone="primary">{w.t('draw.shapes')}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          {SHAPES.map((s: Shape) => (
            <Button key={s} size="sm" variant="secondary" label={w.t(`draw.shape.${s}` as WordKey)} onPress={() => onShape(newItem('shape', { code: s, size: 0.3, colour: pen.colour, ...(video ? timesFor(pen.when, video.now, video.length) : {}) }))} testID={`draw-shape-${s}`} />
          ))}
        </View>
      </View>
    </View>
  );
}
