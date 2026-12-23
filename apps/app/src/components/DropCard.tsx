/**
 * The card for one YuhDrop, for every place that shows drops (claude/build-split-m1-m5.md, "Doors between sessions":
 * `components/DropCard.tsx`, taking only the drop's id). It looks like YuhHome's tall cards (parts.home.tall): the
 * drop's picture full bleed, "From a YuhHop" (or YuhPub, YuhGo, G-YuhGo) with the countries' flags at the top, and the
 * title or who started it at the foot. A tap opens the drop in YuhVids (`openDrop`). A withdrawn or unavailable drop
 * shows neither picture nor words, only that it isn't available; a problem says Couldn't load · Try again in place.
 */
import { useCallback, useEffect, useState } from 'react';
import { PixelRatio, Pressable, View } from 'react-native';
import { borderWidth, cinemaFor, iconSize, neutral, parts, space } from '@yuhshi/tokens';
import { Flag, Icon, OnVideo, PassThroughScrims, Skeleton, Text, pressStyle, useOnVideoShadow, useReducedMotion, useTheme } from '@yuhshi/ui';
import type { WordKey } from '@yuhshi/i18n';
import { useApp } from '../context';
import { dropLabel, loadDrop, openDrop, type DropView } from '../drops';
import { StillImage } from './Still';

function countryName(lang: string): (code: string) => string {
  let names: Intl.DisplayNames | null = null;
  try {
    names = new Intl.DisplayNames([lang], { type: 'region' });
  } catch {
    names = null;
  }
  return (code) => names?.of(code) ?? code;
}

/** With no picture yet, the card is the night stage, so its white words always read (in both themes). */
const NIGHT = cinemaFor('dark').background;

export function DropCard({ id }: { id: string }) {
  const { w, session } = useApp();
  const { colors, scheme } = useTheme();
  const reduced = useReducedMotion();
  const shadow = useOnVideoShadow();
  const big = PixelRatio.getFontScale() > 1.6;
  const [view, setView] = useState<DropView>({ state: 'loading' });
  const load = useCallback(
    (force = false) => {
      let live = true;
      setView((v) => (v.state === 'ready' ? v : { state: 'loading' }));
      void loadDrop(session, id, force).then((v) => {
        if (live) setView(v);
      });
      return () => {
        live = false;
      };
    },
    [session, id],
  );
  useEffect(() => load(), [load]);

  const width = big ? parts.home.tall.width * 1.4 : parts.home.tall.width;
  const box = { width, minHeight: parts.home.tall.height, borderRadius: parts.home.cardRadius, overflow: 'hidden' as const };
  const edge = <View pointerEvents="none" style={{ position: 'absolute', top: 0, start: 0, end: 0, bottom: 0, borderRadius: parts.home.cardRadius, borderWidth: borderWidth.hairline, borderColor: scheme === 'dark' ? parts.home.edgeDark : parts.home.edgeLight }} />;

  if (view.state === 'loading') {
    return (
      <View style={[box, { backgroundColor: colors.background.secondary, padding: space.sm, justifyContent: 'flex-end' }]} accessibilityLabel={w.t('drops.card.loading')} testID={`drop-card-${id}`}>
        <Skeleton shape="text" rows={2} />
        {edge}
      </View>
    );
  }
  if (view.state === 'gone' || view.state === 'problem') {
    const words = view.state === 'problem' ? w.t(view.offline ? 'drops.card.offline' : 'drops.card.problem') : w.t(view.reason === 'withdrawn' ? 'drops.card.withdrawn' : 'drops.card.unavailable');
    const inner = (
      <View style={{ flex: 1, padding: space.sm, justifyContent: 'center', alignItems: 'center', gap: space.xs }}>
        <Icon name={view.state === 'problem' ? (view.offline ? 'offline' : 'redo') : 'hide'} size={iconSize.md} color={colors.text.secondary} />
        <Text variant="meta.footnote" color={colors.text.secondary} style={{ textAlign: 'center' }}>{words}</Text>
      </View>
    );
    if (view.state === 'problem') {
      return (
        <Pressable accessibilityRole="button" accessibilityLabel={words} onPress={() => load(true)} style={({ pressed }) => [box, { backgroundColor: colors.background.secondary }, pressStyle(pressed, reduced)]} testID={`drop-card-${id}`}>
          {inner}
          {edge}
        </Pressable>
      );
    }
    return (
      <View accessible accessibilityLabel={words} style={[box, { backgroundColor: colors.background.secondary }]} testID={`drop-card-${id}`}>
        {inner}
        {edge}
      </View>
    );
  }

  const d = view.drop;
  const from = w.t(`video.from.${d.kind}` as WordKey);
  const who = d.title ?? d.starter?.displayName ?? (d.starter?.username ? `@${d.starter.username}` : w.t('video.someone'));
  const label = dropLabel(d, from, countryName(w.lang), w.t('video.someone'));
  const flagSize = big ? parts.home.labelBig : parts.home.label;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityHint={w.t('drops.card.open')} onPress={() => openDrop(d.id)} style={({ pressed }) => [box, { backgroundColor: d.still ? colors.background.secondary : NIGHT }, pressStyle(pressed, reduced)]} testID={`drop-card-${id}`}>
      {d.still ? <StillImage id={d.still} cover /> : null}
      <OnVideo>
        <PassThroughScrims />
      </OnVideo>
      <View style={{ flex: 1, padding: space.sm, justifyContent: 'space-between', gap: space.sm }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.xxs }}>
          <Text variant="label.control" color={neutral.white} style={[shadow.text, { fontWeight: '800', fontSize: flagSize }]}>{from}</Text>
          {d.countries.slice(0, 3).map((c) => (
            <Flag key={c} code={c} size={flagSize} />
          ))}
        </View>
        <Text variant="label.control" color={neutral.white} style={[shadow.text, { fontWeight: '800' }]}>{who}</Text>
      </View>
      {edge}
    </Pressable>
  );
}
