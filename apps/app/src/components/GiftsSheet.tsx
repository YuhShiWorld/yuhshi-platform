import { Image, Platform, Pressable, View } from 'react-native';
import { SvgUri } from 'react-native-svg';
import { countryPack } from '@yuhshi/registers';
import { giftsByCollection, type Gift } from '@yuhshi/registers/gifts';
import { parts, radius, space } from '@yuhshi/tokens';
import { Banner, Text, useTheme } from '@yuhshi/ui';
import { useState } from 'react';
import { useApp } from '../context';
import { giftStills } from '../gift-art';

const STILL = 64;

/** A gift's still picture: the Lite still in Lite mode, light or dark with the theme (L25: lists show stills only). */
function GiftStill({ id, lite }: { id: string; lite: boolean }) {
  const { scheme } = useTheme();
  const art = giftStills[id];
  if (!art) return <View style={{ width: STILL, height: STILL }} />;
  const source = lite ? (scheme === 'dark' ? art.liteDark : art.liteLight) : scheme === 'dark' ? art.dark : art.light;
  if (Platform.OS === 'web') return <Image source={source} style={{ width: STILL, height: STILL }} accessibilityIgnoresInvertColors />;
  return <SvgUri uri={Image.resolveAssetSource(source)?.uri ?? null} width={STILL} height={STILL} />;
}

/**
 * YuhGifts on a video (Master Blueprint L25; contracts giftPlaces: posts, lives, events, lessons, experiences and
 * culture contributions, never exchanges, chats, messages or games). Shown only on other people's YuhGlints and
 * YuhYarns. Until Giving opens in the person's country (a lawyer-confirmed switch in registers/countries.v1.json) and
 * the Gift Shop is built, the sheet shows the gifts and says honestly that giving is not open yet.
 * The receiver's share is never shown to the sender (owner, 2026-12-10: "Sender is not supposed to have that message,
 * only the receiver"); the receiver sees it with their own gifts and earnings.
 */
export function GiftsSheetBody({ creator }: { creator: string }) {
  const { w, country, lite } = useApp();
  const open = country ? countryPack(country).giving?.buy === true : false;
  const { colors } = useTheme();
  const [picked, setPicked] = useState<Gift | null>(null);
  const meaning = (g: Gift) => (g.meaning as Record<string, string>)[w.lang] ?? g.meaning.en;
  return (
    <View style={{ gap: space.md }} testID="gifts-sheet">
      <Text variant="body.secondary" tone="secondary">{w.t('gifts.intro', { name: creator })}</Text>
      {!open ? <Banner tone="info" icon="pending" message={w.t('gifts.notOpen')} testID="gifts-not-open" /> : null}
      {giftsByCollection().map((c) => (
        <View key={c.id} style={{ gap: space.sm }} testID={`gifts-${c.id}`}>
          <Text variant="heading.section" accessibilityRole="header">{c.name}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {c.gifts.map((g) => (
              <Pressable
                key={g.id}
                accessibilityRole="button"
                accessibilityLabel={`${g.name}. ${meaning(g)}`}
                accessibilityState={{ selected: picked?.id === g.id }}
                onPress={() => setPicked(g)}
                testID={`gift-${g.id}`}
                style={({ pressed }) => ({ width: STILL + space.lg, alignItems: 'center', gap: space.xxs, paddingVertical: space.xs, borderRadius: radius.lg, opacity: pressed ? 0.7 : 1, borderWidth: parts.focus.width, borderColor: picked?.id === g.id ? colors.brand.text : 'transparent' })}
              >
                <GiftStill id={g.id} lite={lite} />
                <Text variant="meta.footnote" numberOfLines={2} style={{ textAlign: 'center' }}>{g.name}</Text>
              </Pressable>
            ))}
          </View>
          {/* What the chosen gift means, right under its row. */}
          {picked && picked.collection === c.id ? (
            <View style={{ gap: space.xxs }} accessibilityLiveRegion="polite" testID="gift-picked">
              <Text variant="heading.card">{picked.name}</Text>
              <Text variant="body.secondary" tone="secondary">{meaning(picked)}</Text>
            </View>
          ) : null}
        </View>
      ))}
    </View>
  );
}
