/**
 * YuhMarket (Discover › Market; approved preview "YuhMarket categories and previews", 2026-12-09; registers/market.v1.json):
 * search, Sell on YuhMarket, the 11 tabs with each group's categories under them, and the items as cards, newest first. A
 * search for something that lives elsewhere (services, tickets, lessons) says where, never a dead end. No counts, ratings
 * or rankings. An item opens in the shared sheet.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { market as M } from '@yuhshi/registers/market';
import { parts, space } from '@yuhshi/tokens';
import { Banner, Button, ChipTabs, KeyboardGroup, Skeleton, Text, TextField, useSpacing } from '@yuhshi/ui';
import type { WordKey } from '@yuhshi/i18n';
import { HomeMarketAgain } from '../components/MarketOnHome';
import { CartButton } from '../components/CartButton';
import { Padded, Page } from '../components/Chrome';
import { MarketCardView } from '../components/ListingCard';
import { MarketItemSheet } from '../components/MarketItemSheet';
import { StoreList } from '../components/StoreList';
import { AdSlot } from '../components/AdSlot';
import { useApp } from '../context';
import { categoryName, chosenItem, closeItem, ELSEWHERE, groupName, onItemChosen, problemWords, storeKindAsked, takeStoreKind, type MarketCard } from '../market';
import type { Navigate } from './Shell';

type Group = (typeof M.tabs)[number];
type Found = { items: MarketCard[]; more: boolean; elsewhere: string | null };
/** Where the person was, so Back from an item, the library or selling returns to the same tab and search. */
const kept: { tab: string; category: string | null; q: string } = { tab: 'all', category: null, q: '' };

export function MarketHome({ nav }: { nav: Navigate }) {
  const { w, session } = useApp();
  const { compact } = useSpacing();
  // Opened at one kind of app (Find mini apps in a call): the Apps tab, that kind chosen.
  const [storeAt, setStoreAt] = useState<{ kind: string; turn: number } | null>(() => {
    const k = storeKindAsked();
    return k ? { kind: k, turn: 1 } : null;
  });
  const [tab, setTab] = useState<string>(storeAt ? 'apps' : kept.tab);
  const [category, setCategory] = useState<string | null>(kept.category);
  const [q, setQ] = useState(kept.q);
  const [found, setFound] = useState<Found | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(chosenItem());
  const [box, setBox] = useState(0);
  const [adding, setAdding] = useState(false);
  const asked = useRef(0);
  Object.assign(kept, { tab, category, q });
  // Used up only once the screen really stands: a drawing React throws away must not lose it.
  useEffect(() => void takeStoreKind(), []);
  useEffect(
    () =>
      onItemChosen(() => {
        setOpen(chosenItem());
        const k = takeStoreKind();
        if (!k) return;
        setCategory(null);
        setQ('');
        setTab('apps');
        setStoreAt((t) => ({ kind: k, turn: (t?.turn ?? 0) + 1 }));
      }),
    [],
  );

  const load = useCallback(
    async (after?: string) => {
      // Apps are YuhStore's own list (StoreList).
      if (tab === 'apps') return;
      const n = ++asked.current;
      const query = [`group=${tab}`, category ? `category=${category}` : '', q.trim() ? `q=${encodeURIComponent(q.trim())}` : '', after ? `before=${after}` : ''].filter(Boolean).join('&');
      const r = await session.api.get<Found>(`/v1/market?${query}`);
      // Only the newest question's answer counts: typing quickly never shows an older one.
      if (n !== asked.current) return;
      if (!r.ok) return setProblem(problemWords(w, r));
      setProblem(null);
      setFound((f) => (after && f ? { ...r.data, items: [...f.items, ...r.data.items] } : r.data));
    },
    [tab, category, q, session, w],
  );
  useEffect(() => {
    const t = setTimeout(() => void load(), q ? 200 : 0);
    return () => clearTimeout(t);
  }, [load, q]);

  const group = M.groups.find((g) => g.id === tab);
  const columns = compact || (box > 0 && box < parts.market.oneBelow) ? 1 : box >= parts.market.fourFrom ? 4 : box >= parts.market.threeFrom ? 3 : 2;
  const cell = box ? Math.floor((box - parts.market.gap * (columns - 1)) / columns) : 0;
  const wrap = box >= parts.market.fourFrom;
  const note = group && 'cultureRules' in group ? w.t('market.cultureNote') : tab === 'courses' ? w.t('market.coursesNote') : tab === 'apps' ? w.t('market.appsNote') : null;
  const choose = (t: string | null) => {
    setCategory(null);
    setFound(null);
    setTab(t ?? 'all');
  };
  const lives = found?.elsewhere ?? null;
  return (
    <Page testID="market">
      <KeyboardGroup style={{ gap: parts.page.stackGap }}>
        <Padded>
          <View style={{ gap: space.md, paddingTop: space.sm }} onLayout={(e) => setBox(e.nativeEvent.layout.width)}>
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space.sm }}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <TextField label={w.t(tab === 'apps' ? 'store.search' : 'market.search')} value={q} onChangeText={setQ} autoCorrect={false} autoCapitalize="none" returnKeyType="search" maxLength={80} testID="market-query" />
              </View>
              <CartButton testID="market-cart-open" />
            </View>
            {tab === 'apps' ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                <Button size="sm" icon="link" label={w.t('store.connected')} onPress={() => nav.open('settings.apps')} testID="store-yours" />
                <Button size="sm" variant="secondary" icon="add" label={w.t('store.make')} onPress={() => nav.open('discover.store-making')} testID="store-make" />
              </View>
            ) : (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                <Button size="sm" icon="add" label={w.t('market.sell')} onPress={() => nav.open('discover.market-selling')} testID="market-sell" />
                <Button size="sm" variant="secondary" icon="download" label={w.t('market.library')} onPress={() => nav.open('discover.market-library')} testID="market-library" />
                <Button size="sm" variant="secondary" icon="pay-receipt" label={w.t('market.lic.open')} onPress={() => nav.open('discover.market-licensing')} testID="market-licensing" />
              </View>
            )}
            <ChipTabs label={w.t('market.tabs')} value={tab} onChange={choose} wrap={wrap} tabs={(M.tabs as readonly Group[]).map((t) => ({ value: t as string, label: t === 'all' ? w.t('market.all') : groupName(w, t) }))} testID="market-tab" />
            {group && group.categories.length > 1 ? (
              <ChipTabs quiet label={w.t('market.categories')} value={category} onChange={(c) => { setFound(null); setCategory(c); }} wrap={wrap} tabs={group.categories.map((c) => ({ value: c.id, label: categoryName(w, c.id) }))} testID="market-category" />
            ) : null}
            {note ? <Text variant="body.secondary" tone="secondary" testID="market-group-note">{note}</Text> : null}
          </View>
        </Padded>
        <Padded>
          {q.trim() && tab !== 'apps' && !problem && !lives ? <View style={{ paddingBottom: space.md }}><AdSlot nav={nav} place="market" query={q.trim()} /></View> : null}
          {tab === 'apps' ? (
            <StoreList key={storeAt?.turn ?? 0} nav={nav} q={q} wrap={wrap} {...(storeAt ? { kind: storeAt.kind } : {})} />
          ) : problem ? (
            <Banner tone="info" icon="offline" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="market-problem" />
          ) : lives ? (
            <View style={{ gap: space.sm }} testID="market-elsewhere">
              <Text variant="heading.card" accessibilityRole="header">{w.t('market.elsewhereTitle')}</Text>
              <Text variant="body.primary">{w.t(`market.elsewhere.${lives}` as WordKey)}</Text>
              {ELSEWHERE[lives] ? <View style={{ alignItems: 'flex-start' }}><Button size="sm" label={w.t('market.openPlace', { name: lives })} onPress={() => nav.open(ELSEWHERE[lives]!)} testID="market-elsewhere-open" /></View> : <Text variant="body.secondary" tone="secondary">{w.t('market.placeSoon', { name: lives })}</Text>}
            </View>
          ) : !found ? (
            <Skeleton shape="list" rows={4} />
          ) : found.items.length ? (
            <View style={{ gap: space.lg }}>
              <View accessibilityRole="list" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: parts.market.gap }} testID="market-items">
                {/* One ad after the first item, or a search ad above what was found (YuhAds, registers/ads.v1.json). */}
                {found.items.map((c, i) => [
                  <MarketCardView key={c.id} card={c} width={cell || undefined} onPress={() => setOpen(c.id)} />,
                  i === 0 && !q.trim() ? <AdSlot key="ad" nav={nav} place="market" topic={tab === 'all' ? null : tab} near={c.title} width={cell || undefined} /> : null,
                ])}
              </View>
              {found.more ? (
                <Button variant="secondary" fullWidth label={w.t('market.more')} loading={adding} onPress={() => { setAdding(true); void load(found.items.at(-1)!.id).finally(() => setAdding(false)); }} testID="market-more" />
              ) : null}
            </View>
          ) : (
            <View style={{ gap: space.sm }} testID="market-empty">
              <Text variant="heading.card" accessibilityRole="header">{q.trim() ? w.t('market.noneFor', { q: q.trim() }) : w.t('market.noneYet')}</Text>
              <Text variant="body.secondary" tone="secondary">{q.trim() ? w.t('market.tryAnother') : tab === 'courses' ? w.t('market.placeSoon', { name: 'YuhLearn' }) : w.t('market.beFirst')}</Text>
              {q.trim() || tab === 'courses' ? null : <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="secondary" icon="add" label={w.t('market.sell')} onPress={() => nav.open('discover.market-selling')} testID="market-empty-sell" /></View>}
            </View>
          )}
          <HomeMarketAgain />
        </Padded>
      </KeyboardGroup>
      <MarketItemSheet id={open} nav={nav} onClose={() => { closeItem(); setOpen(null); }} />
    </Page>
  );
}
