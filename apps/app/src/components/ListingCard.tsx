/**
 * A YuhMarket item as a card (approved preview, 2026-12-09): its picture, or its group's own colour, with the category at
 * the foot; the title; Free or the price; who made it and where from. No counts, ratings or "bestseller" (rule 31).
 * `ListingCard` is the door for the rest of YuhShi: it takes only the item's id and finds the rest itself.
 */
import { useEffect, useState } from 'react';
import { PixelRatio, Pressable, View } from 'react-native';
import { borderWidth, iconSize, parts, space } from '@yuhshi/tokens';
import { Flag, Icon, OnVideo, PassThroughScrims, Skeleton, Text, useSpacing, useTheme, type IconName } from '@yuhshi/ui';
import { useApp } from '../context';
import { categoryName, groupColor, isolate, openListing, priceWords, sellerName, useSay, type MarketCard } from '../market';
import type { Navigate } from '../screens/Shell';
import { breakable } from '../text-breaks';
import { PictureImage } from './Still';

export const PREVIEW_ICON: Readonly<Record<string, IconName>> = { pages: 'learn', image: 'photo', sample: 'text-card', video: 'video', audio: 'music' };

/** The coloured tile, with the item's picture over it once it has loaded; the words sit on a dark foot over a picture. */
export function MarketThumb({ card, height = parts.market.thumb, words = true }: { card: Pick<MarketCard, 'id' | 'category' | 'picture' | 'preview'>; height?: number; words?: boolean }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const [shown, setShown] = useState(true);
  const pictured = Boolean(card.picture) && shown;
  return (
    <View style={{ height, borderRadius: parts.market.thumbRadius, overflow: 'hidden', backgroundColor: groupColor(card.category), justifyContent: 'flex-end' }}>
      {card.picture ? <PictureImage path={`/v1/market/items/${card.id}/pictures/${card.picture.id}?w=320`} onFail={() => setShown(false)} testID={`market-picture-${card.id}`} /> : null}
      {pictured ? null : (
        <View style={{ position: 'absolute', top: space.sm, end: space.sm }}>
          <Icon name={PREVIEW_ICON[card.preview] ?? 'market'} size={iconSize.md} color={colors.brand.onFill} />
        </View>
      )}
      {words ? (
        <View style={{ padding: space.sm, backgroundColor: pictured ? 'rgba(14, 15, 23, 0.62)' : 'transparent' }}>
          <Text variant="meta.footnote" color={colors.brand.onFill} numberOfLines={2} style={{ fontWeight: '700' }}>
            {categoryName(w, card.category)}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

/** A small tag: Free in Human's green, anything else plain. */
export function MarketTag({ label, free = false, testID }: { label: string; free?: boolean; testID?: string }) {
  const { colors } = useTheme();
  return (
    <View style={{ borderRadius: parts.chip.radius, paddingHorizontal: parts.chip.paddingInline, paddingVertical: parts.chip.paddingBlock, backgroundColor: colors.background.secondary, borderWidth: borderWidth.hairline, borderColor: free ? colors.state.success.text : colors.border.subtle }} testID={testID}>
      <Text variant="meta.footnote" color={free ? colors.state.success.text : colors.text.primary} style={{ fontWeight: '700' }}>
        {label}
      </Text>
    </View>
  );
}

export function MarketCardView({ card, onPress, width }: { card: MarketCard; onPress: () => void; width?: number }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const { compact } = useSpacing();
  const price = priceWords(w, useSay(), card);
  const from = card.seller.country ? w.country(card.seller.country) : null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[card.title, categoryName(w, card.category), price, card.licence ? w.t('market.licence') : null, sellerName(w, card.seller), from].filter(Boolean).join('. ')}
      accessibilityHint={w.t('market.openHint')}
      onPress={onPress}
      testID={`market-item-${card.id}`}
      {...({ dataSet: { part: 'market-card' } } as object)}
      style={({ pressed }) => ({
        ...(width ? { width } : { flexGrow: 1 }),
        backgroundColor: pressed ? colors.background.secondary : colors.background.card,
        borderWidth: parts.card.border,
        borderColor: colors.border.subtle,
        borderRadius: parts.card.radius,
        padding: compact ? space.sm : parts.market.cardPadding,
        gap: space.xs,
      })}
    >
      <MarketThumb card={card} />
      <Text variant="label.control" numberOfLines={3} style={{ fontWeight: '700' }} {...({ dir: 'auto' } as object)}>
        {isolate(card.title)}
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
        <MarketTag label={price} free={card.from === null} />
        {card.licence ? <MarketTag label={w.t('market.licence')} /> : null}
      </View>
      <Text variant="meta.footnote" tone="secondary">
        {breakable(sellerName(w, card.seller))}
        {from ? ` · ${from}` : ''}
      </Text>
    </Pressable>
  );
}

/**
 * An item in YuhHome's YuhMarket row, in the size of the YuhGlints there (HOME's three card sizes): its picture, or its
 * group's colour; the price at the top; the title and who made it at the foot. What a file is shows as its small icon.
 */
export function MarketTile({ card, onPress }: { card: MarketCard; onPress: () => void }) {
  const { w } = useApp();
  const { colors, scheme } = useTheme();
  const [shown, setShown] = useState(true);
  const price = priceWords(w, useSay(), card);
  const from = card.seller.country ? w.country(card.seller.country) : null;
  const width = parts.home.tall.width * (PixelRatio.getFontScale() > 1.6 ? 1.4 : 1);
  const pictured = Boolean(card.picture) && shown;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[card.title, categoryName(w, card.category), price, sellerName(w, card.seller), from].filter(Boolean).join('. ')}
      accessibilityHint={w.t('market.openHint')}
      onPress={onPress}
      testID={`home-market-${card.id}`}
      style={({ pressed }) => ({ width, minHeight: parts.home.tall.height, borderRadius: parts.home.cardRadius, overflow: 'hidden', opacity: pressed ? 0.85 : 1, backgroundColor: groupColor(card.category) })}
    >
      {card.picture ? <PictureImage path={`/v1/market/items/${card.id}/pictures/${card.picture.id}?w=320`} onFail={() => setShown(false)} testID={`home-market-picture-${card.id}`} /> : null}
      <OnVideo>
        <PassThroughScrims />
      </OnVideo>
      <View style={{ flex: 1, padding: space.sm, justifyContent: 'space-between', gap: space.sm }}>
        <View style={{ flexDirection: 'row' }}>
          <MarketTag label={price} free={card.from === null} />
        </View>
        {/* Without a picture, what it is stands in the middle, so the card never looks empty. */}
        {pictured ? null : <View aria-hidden style={{ alignItems: 'center' }}><Icon name={PREVIEW_ICON[card.preview] ?? 'market'} size={iconSize.xl} color={colors.brand.onFill} /></View>}
        <View style={{ gap: space.xxs }}>
          <Text variant="label.control" color={colors.brand.onFill} numberOfLines={3} style={{ fontWeight: '700' }} {...({ dir: 'auto' } as object)}>
            {isolate(card.title)}
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
            {card.seller.country ? <Flag code={card.seller.country} size={iconSize.xs} /> : null}
            <Text variant="meta.footnote" color={colors.brand.onFill} numberOfLines={1} style={{ flexShrink: 1 }}>
              {breakable(sellerName(w, card.seller))}
            </Text>
          </View>
        </View>
      </View>
      <View pointerEvents="none" style={{ position: 'absolute', top: 0, start: 0, end: 0, bottom: 0, borderRadius: parts.home.cardRadius, borderWidth: borderWidth.hairline, borderColor: scheme === 'dark' ? parts.home.edgeDark : parts.home.edgeLight }} />
    </Pressable>
  );
}

/** The door (claude/build-split-m1-m5.md): a card for a YuhMarket item anywhere in YuhShi, from its id alone. */
export function ListingCard({ id, nav }: { id: string; nav: Navigate }) {
  const { session } = useApp();
  const [card, setCard] = useState<MarketCard | null | 'gone'>(null);
  useEffect(() => {
    let live = true;
    void session.api.get<{ item: MarketCard }>(`/v1/market/items/${id}`).then((r) => live && setCard(r.ok ? r.data.item : 'gone'));
    return () => {
      live = false;
    };
  }, [id, session]);
  if (card === 'gone') return null;
  return card ? <MarketCardView card={card} onPress={() => openListing(nav, id)} /> : <Skeleton shape="record" />;
}
