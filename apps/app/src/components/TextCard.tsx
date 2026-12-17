/**
 * A text YuhYarn's card (MVP2 decision 5, owner 2026-12-16: words on a colour card). The same card everywhere it shows:
 * the player, the composer, the post screen and My videos. Colours come only from `textCards` in @yuhshi/tokens (the
 * brand palette, each with an ink that passes AA); the words take the largest step of the type scale that fits the
 * room, so a short line is big and 500 characters still fit without scrolling, also at 200% text.
 */
import { useState } from 'react';
import { PixelRatio, View, type LayoutChangeEvent, type ViewStyle } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { space, textCards, typography, type TextCardId } from '@yuhshi/tokens';
import { KeyboardScroll, Text } from '@yuhshi/ui';
import { breakable, directionOf } from '../text-breaks';

export { breakable };

export type TextCardValue = { words: string; card: string };

/** The steps the words can take, largest first (all from the type scale). */
const STEPS = ['display.hero', 'heading.screen', 'heading.section', 'heading.card', 'body.reading', 'body.primary', 'body.secondary'] as const;
type Step = (typeof STEPS)[number];

/** Scripts whose letters are about as wide as they are tall. */
const WIDE = /[\u1100-\u11ff\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\uf900-\ufaff]/u;

/** Roughly how tall the words are at this size in this width (wrapping by words, each line break kept). */
export function wordsHeight(words: string, width: number, fontSize: number, lineHeight: number): number {
  const perChar = WIDE.test(words) ? 1 : 0.56;
  // A word is never broken in the middle (L20): a size where the longest word can't fit on one line doesn't fit.
  const longest = Math.max(0, ...words.split(/[\s\u200B]+/u).map((t) => [...t].length));
  if (!WIDE.test(words) && longest * fontSize * perChar > width) return Infinity;
  const perLine = Math.max(1, Math.floor(width / (fontSize * perChar)));
  const lines = words.split('\n').reduce((n, line) => n + Math.max(1, Math.ceil([...line].length / perLine)), 0);
  return lines * fontSize * lineHeight;
}

/**
 * The largest step that fits, and the most the person's text size may still grow it. When even the smallest step
 * would overflow at their text size, it grows as far as it fits instead (never past their own size).
 */
export function fitWords(words: string, width: number, height: number, fontScale: number): { step: Step; maxScale: number; overflow: boolean } {
  for (const step of STEPS) {
    const t = typography[step];
    if (wordsHeight(words, width, t.fontSize * fontScale, t.lineHeight) <= height) return { step, maxScale: Math.max(1, fontScale), overflow: false };
  }
  const t = typography['body.secondary'];
  let scale = Math.max(1, fontScale);
  while (scale > 1 && !(wordsHeight(words, width, t.fontSize * scale, t.lineHeight) <= height)) scale -= 0.1;
  const maxScale = Math.max(1, Math.round(scale * 10) / 10);
  return { step: 'body.secondary', maxScale, overflow: !(wordsHeight(words, width, t.fontSize * maxScale, t.lineHeight) <= height) };
}

const cardOf = (id: string) => textCards[(id in textCards ? id : 'spirit') as TextCardId];

/** The card's fill: one colour, or Fusion's gradient from Spirit to violet. */
export function CardFill({ card, radius = 0 }: { card: string; radius?: number }) {
  const c = cardOf(card);
  const to = 'fillTo' in c ? c.fillTo : null;
  if (!to) return <View pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, backgroundColor: c.fill, borderRadius: radius }} />;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, borderRadius: radius, overflow: 'hidden' }}>
      <Svg width="100%" height="100%" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id={`fill-${card}`} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={c.fill} />
            <Stop offset="1" stopColor={to} />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill={`url(#fill-${card})`} />
      </Svg>
    </View>
  );
}

/**
 * The card with its words, filling the room it is given. `room` keeps the words clear of what sits over the card
 * (the player's name, rail and progress at the bottom; its top bar), as shares of the height.
 */
/** The phone a preview is drawn for, then scaled down: a small card breaks its lines exactly as people will see them. */
const PREVIEW = { width: 360, height: 640 } as const;

/**
 * The words alone, over a card drawn elsewhere (the player draws the card under its scrims and the words above them).
 * When even the smallest step can't fit (the longest text at 200% text on a small phone), the words scroll inside their
 * room with `scroll`; everywhere else around them still takes the player's swipes and taps.
 */
export function TextCardWords({ value, room = { top: 0.08, bottom: 0.08 }, side = 0.08, preview = false, scroll = false, testID }: { value: TextCardValue; room?: { top: number; bottom: number }; side?: number; preview?: boolean; scroll?: boolean; testID?: string }) {
  const [measured, setMeasured] = useState({ width: 0, height: 0 });
  // A preview lays the words out on a phone-sized card and scales it to the room it has.
  const size = preview && measured.width ? PREVIEW : measured;
  const scale = preview && measured.width ? measured.width / PREVIEW.width : 1;
  const c = cardOf(value.card);
  const width = size.width * (1 - 2 * side);
  const height = size.height * (1 - room.top - room.bottom);
  const shown = breakable(value.words);
  const fit = size.width ? fitWords(shown, width, height, PixelRatio.getFontScale()) : null;
  const words = (
    <Text variant={fit?.step ?? 'body.secondary'} color={c.ink} align="center" maxFontSizeMultiplier={fit?.maxScale ?? 1} style={{ writingDirection: directionOf(value.words) }} testID={testID ? `${testID}-words` : undefined}>
      {shown}
    </Text>
  );
  const box = { position: 'absolute' as const, top: size.height * room.top, bottom: size.height * room.bottom, left: size.width * side, right: size.width * side };
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 }} onLayout={(e: LayoutChangeEvent) => setMeasured({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}>
      <View pointerEvents="box-none" style={preview && measured.width ? { position: 'absolute', width: PREVIEW.width, height: PREVIEW.height, left: (measured.width - PREVIEW.width) / 2, top: (measured.height - PREVIEW.height) / 2, transform: [{ scale }] } : { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 }}>
        {scroll && fit?.overflow ? (
          <KeyboardScroll style={box} contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', paddingVertical: space.sm }} showsVerticalScrollIndicator testID={testID ? `${testID}-scroll` : undefined}>
            {words}
          </KeyboardScroll>
        ) : (
          // Until the card is measured the words wait unseen (read out all the same), so nothing jumps when they size.
          <View pointerEvents="none" style={[box, { justifyContent: 'center', opacity: fit ? 1 : 0 }]}>
            {words}
          </View>
        )}
      </View>
    </View>
  );
}

/** The card with its words, filling the room it is given. */
export function TextCard({ value, room, side, radius = 0, preview = false, testID, style }: { value: TextCardValue; room?: { top: number; bottom: number }; side?: number; radius?: number; preview?: boolean; testID?: string; style?: ViewStyle }) {
  return (
    <View style={[{ flex: 1, overflow: 'hidden', borderRadius: radius }, style]} testID={testID}>
      <CardFill card={value.card} radius={radius} />
      <TextCardWords value={value} {...(room ? { room } : {})} {...(side !== undefined ? { side } : {})} preview={preview} {...(testID ? { testID } : {})} />
    </View>
  );
}
