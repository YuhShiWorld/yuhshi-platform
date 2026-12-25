/**
 * YuhStore's list, under YuhMarket › Apps (approved preview, 2026-12-08): the kinds of apps, up to 3 labelled YuhShi
 * picks, then every app in its fair order. Nothing here can be bought: no ads, no paid places.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { store as S } from '@yuhshi/registers/store';
import { parts, space } from '@yuhshi/tokens';
import { Banner, Button, ChipTabs, Skeleton, Text } from '@yuhshi/ui';
import { useApp } from '../context';
import { AdSlot } from '../components/AdSlot';
import { adSpots } from '@yuhshi/registers/ads';
import type { Navigate } from '../screens/Shell';
import { openApp, storeProblem, type StoreCard } from '../store';
import { AppRow } from './StoreParts';

type Found = { picks: StoreCard[]; items: StoreCard[]; more: boolean };
const kept = { chip: 'all' };

export function StoreList({ nav, q, wrap, kind }: { nav: Navigate; q: string; wrap: boolean; kind?: string }) {
  const { w, session, lite } = useApp();
  const [chip, setChip] = useState(kind ?? kept.chip);
  const [found, setFound] = useState<Found | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const asked = useRef(0);
  kept.chip = chip;
  const load = useCallback(
    async (after?: string) => {
      const n = ++asked.current;
      const query = [chip === 'free' ? 'free=1' : chip === 'all' ? '' : `category=${chip}`, q.trim() ? `q=${encodeURIComponent(q.trim())}` : '', lite ? 'lite=1' : '', after ? `after=${after}` : ''].filter(Boolean).join('&');
      const r = await session.api.get<Found>(`/v1/store${query ? `?${query}` : ''}`);
      if (n !== asked.current) return;
      if (!r.ok) return setProblem(storeProblem(w, r));
      setProblem(null);
      setFound((f) => (after && f ? { ...f, items: [...f.items, ...r.data.items], more: r.data.more } : r.data));
    },
    [chip, q, lite, session, w],
  );
  useEffect(() => {
    const t = setTimeout(() => void load(), q ? 200 : 0);
    return () => clearTimeout(t);
  }, [load, q]);
  const list = (apps: StoreCard[], pick = false) => (
    <View accessibilityRole="list" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: parts.store.gap }}>
      {apps.map((a, k) => [
        // One promoted app beside the list, after the first; the list's own order is never sold (registers/ads.v1.json places.store).
        !pick && adSpots('store', apps.length).includes(k) ? <View key="ad" style={{ width: '100%', minWidth: 0 }}><AdSlot nav={nav} place="store" /></View> : null,
        <AppRow key={a.id} app={a} pick={pick} onPress={() => openApp(nav, a.id)} />,
      ])}
      {/* Keeps an odd last app the width of the others where there are two across. */}
      {apps.length % 2 ? <View style={{ flexGrow: 1, flexBasis: parts.store.cardMin, height: 0 }} /> : null}
    </View>
  );
  return (
    <View style={{ gap: space.lg }} testID="store-list">
      <ChipTabs quiet label={w.t('store.sections')} value={chip} onChange={(c) => { setFound(null); setChip(c ?? 'all'); }} wrap={wrap} tabs={[{ value: 'all', label: w.t('store.all') }, ...S.categories.map((c) => ({ value: c, label: w.t(`store.cat.${c}` as WordKey) })), { value: 'free', label: w.t('store.free') }]} testID="store-chip" />
      {problem ? (
        <Banner tone="info" icon="offline" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="store-problem" />
      ) : !found ? (
        <Skeleton shape="list" rows={4} />
      ) : (
        <>
          {found.picks.length ? (
            <View style={{ gap: space.sm }} testID="store-picks">
              <View>
                <Text variant="heading.card" accessibilityRole="header">{w.t('store.picks')}</Text>
                <Text variant="body.secondary" tone="secondary">{w.t('store.picksHint')}</Text>
              </View>
              {list(found.picks, true)}
            </View>
          ) : null}
          {found.items.length ? (
            <View style={{ gap: space.sm }} testID="store-items">
              {found.picks.length ? <Text variant="heading.card" accessibilityRole="header">{w.t('store.all')}</Text> : null}
              {list(found.items)}
            </View>
          ) : (
            <View style={{ gap: space.sm }} testID="store-empty">
              <Text variant="heading.card" accessibilityRole="header">{q.trim() ? w.t('store.noneFor', { q: q.trim() }) : w.t('store.none')}</Text>
              <Text variant="body.secondary" tone="secondary">{q.trim() ? w.t('market.tryAnother') : w.t('store.noneBody')}</Text>
            </View>
          )}
          {found.more ? <Button variant="secondary" fullWidth label={w.t('store.more')} loading={adding} onPress={() => { setAdding(true); void load(found.items.at(-1)!.id).finally(() => setAdding(false)); }} testID="store-more" /> : null}
          <Text variant="body.secondary" tone="secondary" testID="store-note">{w.t('store.note')}</Text>
        </>
      )}
    </View>
  );
}
