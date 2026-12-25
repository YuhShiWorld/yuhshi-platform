/**
 * YuhMarket's one row on YuhHome (owner approved, 2026-12-25; registers/market.v1.json home): late on the page, newest
 * first, one item from each seller. HOME's own row and tall card, with the picture on top and the words under it on the
 * group's colour, so nobody takes it for a video. Never a count, a star or a sale. The server decides what is in it
 * (`/v1/market/home`); what the person said no to, and whether the row shows at all, stays on their device.
 */
import { useEffect, useState, type ComponentType, type ReactNode } from 'react';
import { PixelRatio, Pressable, View } from 'react-native';
import { market as M } from '@yuhshi/registers/market';
import { parts, space } from '@yuhshi/tokens';
import { Button, Flag, Icon, Text, pressStyle, useReducedMotion, useTheme } from '@yuhshi/ui';
import { useApp } from '../context';
import type { ChipId } from '../home';
import { categoryName, groupColor, isolate, openListing, priceWords, reportListing, sellerName, useSay, type MarketCard } from '../market';
import type { Navigate } from '../screens/Shell';
import { AppSheet } from './AppSheet';
import { PREVIEW_ICON } from './ListingCard';
import { PictureImage } from './Still';

type RowProps = { id: string; name: string; about: string; all: string; onAll: () => void; problem: boolean; onRetry: () => void; loading: boolean; tall?: boolean; children: ReactNode };

export function HomeMarket({ nav, active, chip, round, onRetry, say, Row, Edge }: { nav: Navigate; active: boolean; chip: ChipId; /** Goes up when YuhHome is refreshed. */ round: number; onRetry: () => void; /** YuhHome's own passing line. */ say: (words: string) => void; Row: ComponentType<RowProps>; Edge: ComponentType }) {
  const { w, session, prefs, setPrefs, snap } = useApp();
  const [items, setItems] = useState<MarketCard[] | null>(null);
  const [problem, setProblem] = useState(false);
  const [why, setWhy] = useState<MarketCard | null>(null);
  const off = prefs.homeMarket === false;
  const no = prefs.homeMarketNo ?? [];
  useEffect(() => {
    if (!active || off) return;
    let live = true;
    setProblem(false);
    void session.api.get<{ items: MarketCard[] }>(`/v1/market/home?chip=${chip}`).then((r) => {
      if (!live) return;
      setProblem(!r.ok);
      if (r.ok) setItems(r.data.items ?? []);
    });
    return () => {
      live = false;
    };
  }, [active, off, chip, session, round]);
  if (off) return null;
  const shown = (items ?? []).filter((x) => !no.includes(x.id)).slice(0, M.home.items);
  // Nothing to show is left out, never an empty row; the sheet goes with it.
  if (items && !shown.length && !problem) return null;
  const place = snap.me?.country ?? null;
  return (
    <>
      <Row id="market" name="YuhMarket" about={w.t('home.marketAbout')} all={w.t('home.allMarket')} onAll={() => nav.open('discover.market')} problem={problem} onRetry={onRetry} loading={items === null && !problem} tall>
        {shown.map((it) => <MarketTall key={it.id} item={it} Edge={Edge} onPress={() => openListing(nav, it.id)} onMore={() => setWhy(it)} />)}
      </Row>
      <AppSheet open={why !== null} title={w.t('home.why')} onClose={() => setWhy(null)} testID="home-market-why">
        {why ? (
          <View style={{ gap: space.xs, paddingBottom: space.md }}>
            <Text variant="body.primary" style={{ fontWeight: '700' }} {...({ dir: 'auto' } as object)}>{isolate(why.title)}</Text>
            <Text variant="body.secondary" tone="secondary">{chip === 'country' && place ? w.t('home.whyMarketCountry', { country: w.country(place) }) : w.t('home.whyMarket')}</Text>
            <Button variant="ghost" fullWidth label={w.t('home.notInterested')} onPress={() => {
              setPrefs({ homeMarketNo: [...no.filter((x) => x !== why.id), why.id].slice(-M.home.keepNo) });
              setWhy(null);
              say(w.t('home.marketGone'));
            }} testID="home-market-not-interested" />
            <Button variant="ghost" fullWidth label={w.t('home.marketHide')} onPress={() => {
              setPrefs({ homeMarket: false });
              say(w.t('home.marketHidden'));
            }} testID="home-market-hide" />
            <Button variant="ghost" fullWidth label={w.t('home.report')} onPress={() => {
              const id = why.id;
              setWhy(null);
              reportListing(nav, id);
            }} testID="home-market-report" />
          </View>
        ) : null}
      </AppSheet>
    </>
  );
}

function MarketTall({ item, Edge, onPress, onMore }: { item: MarketCard; Edge: ComponentType; onPress: () => void; onMore: () => void }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const big = PixelRatio.getFontScale() > 1.6;
  const price = priceWords(w, useSay(), item);
  const [failed, setFailed] = useState(false);
  const pic = failed ? null : item.picture;
  const H = parts.home;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[item.title, categoryName(w, item.category), price, sellerName(w, item.seller), item.seller.country ? w.country(item.seller.country) : null].filter(Boolean).join('. ')}
      accessibilityActions={[{ name: 'more', label: w.t('home.why') }]}
      onAccessibilityAction={onMore}
      onPress={onPress}
      onLongPress={onMore}
      style={({ pressed }) => [{ width: big ? H.tall.width * 1.4 : H.tall.width, minHeight: H.tall.height, borderRadius: H.cardRadius, overflow: 'hidden', backgroundColor: groupColor(item.category) }, pressStyle(pressed, reduced)]}
      testID={`home-market-${item.id}`}
    >
      <View aria-hidden style={{ height: H.marketPicture, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', backgroundColor: 'rgba(255, 255, 255, 0.14)' }}>
        {/* A tall cover shows whole, its title with it; every other picture fills the space. */}
        {pic ? (
          <View style={{ height: '100%', width: pic.height > pic.width ? H.marketPicture * (pic.width / pic.height) : '100%', overflow: 'hidden' }}>
            <PictureImage path={`/v1/market/items/${item.id}/pictures/${pic.id}?w=320`} onFail={() => setFailed(true)} testID={`home-market-picture-${item.id}`} />
          </View>
        ) : <Icon name={PREVIEW_ICON[item.preview] ?? 'market'} size={H.marketIcon} color={colors.brand.onFill} />}
      </View>
      <View style={{ flex: 1, padding: space.sm, gap: space.xxs }}>
        <Text variant="label.control" color={colors.brand.onFill} numberOfLines={big ? 4 : 2} style={{ fontWeight: '800' }} {...({ dir: 'auto' } as object)}>{isolate(item.title)}</Text>
        <Text variant="meta.footnote" color={colors.brand.onFill} style={{ fontWeight: '600', marginTop: 'auto' }}>{price}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xxs }}>
          {item.seller.country ? <Flag code={item.seller.country} size={H.label} /> : null}
          <Text variant="meta.footnote" color={colors.brand.onFill} numberOfLines={1} style={{ flexShrink: 1, fontWeight: '600' }}>{sellerName(w, item.seller)}</Text>
        </View>
      </View>
      <Edge />
    </Pressable>
  );
}

/** At the foot of YuhMarket: the way back for someone who took the row off YuhHome. */
export function HomeMarketAgain() {
  const { w, prefs, setPrefs } = useApp();
  if (prefs.homeMarket !== false) return null;
  return (
    <View style={{ alignItems: 'flex-start', gap: space.xs, paddingTop: space.xl }} testID="market-home-again">
      <Text variant="body.secondary" tone="secondary">{w.t('home.marketIsOff')}</Text>
      <Button size="sm" variant="secondary" label={w.t('home.marketShow')} onPress={() => setPrefs({ homeMarket: undefined })} testID="market-home-show" />
    </View>
  );
}
