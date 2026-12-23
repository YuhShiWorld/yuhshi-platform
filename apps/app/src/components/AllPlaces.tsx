/**
 * All of YuhShi (owner, 2026-12-23; rule "all-of-yuhshi", registers/all-places.v1.json): every place people go to, in groups,
 * each with its picture and its name. Search shows it until someone types. A place whose screen isn't in this build is
 * left out, so a new service appears by itself. A-Z inside each group, in the reader's language (rule "menu-order").
 */
import { PixelRatio, Pressable, View, useWindowDimensions } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { menuSort } from '@yuhshi/registers/menu-order';
import { placeGroups } from '@yuhshi/registers/all-places';
import { borderWidth, parts, space } from '@yuhshi/tokens';
import { pressStyle, Text, useReducedMotion, useSpacing, useTheme } from '@yuhshi/ui';
import { useApp } from '../context';
import { CONTENT_MAX, useWide } from './Chrome';
import { StickerArt } from './StickerArt';

const P = parts.places;

export function AllPlaces({ titles, onGo }: { titles: Record<string, WordKey>; onGo: (id: string) => void }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const { edge } = useSpacing();
  const { width } = useWindowDimensions();
  const wide = useWide();
  const reduced = useReducedMotion();
  const across = PixelRatio.getFontScale() > P.largeText || width < P.smallBelow ? P.across.small : wide ? P.across.wide : P.across.phone;
  const size = Math.floor((Math.min(width, CONTENT_MAX) - edge * 2 - P.gap * (across - 1)) / across);
  const nameOf = (id: string) => w.t(titles[id]!);
  return (
    <View style={{ gap: parts.page.sectionGap }} testID="all-places">
      {placeGroups((id) => Boolean(titles[id])).map((g) => (
        <View key={g.id} style={{ gap: space.sm, paddingHorizontal: edge }}>
          <Text variant="heading.card" accessibilityRole="header">{w.t(`places.group.${g.id}` as WordKey)}</Text>
          <View accessibilityRole="list" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: P.gap }}>
            {menuSort(g.places, (p) => nameOf(p.screen), w.lang).map((p) => {
              const name = nameOf(p.screen);
              const about = w.t(`places.${p.screen}` as WordKey);
              return (
                <Pressable
                  key={p.screen}
                  accessibilityRole="link"
                  accessibilityLabel={`${name}. ${about}`}
                  onPress={() => onGo(p.screen)}
                  style={({ pressed }) => [
                    { width: size, minHeight: P.tile, padding: space.sm, gap: space.xs, alignItems: 'center', justifyContent: 'center', borderRadius: parts.card.radius, borderWidth: borderWidth.hairline, borderColor: colors.border.subtle, backgroundColor: colors.background.card },
                    pressStyle(pressed, reduced),
                  ]}
                  testID={`place-${p.screen}`}
                >
                  <StickerArt id={p.art} size={P.art} color={colors.brand.text} still />
                  <Text variant="meta.footnote" align="center" style={{ fontWeight: '700' }}>{name}</Text>
                  <Text variant="meta.timestamp" align="center" tone="secondary">{about}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      ))}
    </View>
  );
}
