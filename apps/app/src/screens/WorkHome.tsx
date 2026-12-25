/**
 * YuhWork (approved layout "All of YuhShi", 2026-12-08; registers/work.v1.json): "What do you need done?", Offer a
 * service, the kinds of work, and services as cards. Words that match come first, then services in the person's own
 * languages, then the newest. No ratings, counts or paid places.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { work as W } from '@yuhshi/registers/work';
import { parts, space } from '@yuhshi/tokens';
import { Banner, Button, ChipTabs, KeyboardGroup, Skeleton, Text, TextField, useSpacing } from '@yuhshi/ui';
import { Padded, Page } from '../components/Chrome';
import { WorkCardView } from '../components/WorkParts';
import { useApp } from '../context';
import { AdSlot } from '../components/AdSlot';
import { adSpots } from '@yuhshi/registers/ads';
import { askFor, kindWords, openService, workProblem, type WorkCard } from '../work';
import type { Navigate } from './Shell';

type Found = { items: WorkCard[]; more: boolean; yours: boolean; offers: boolean };
/** Where the person was, so Back returns to the same kind of work and search. */
const kept: { kind: string | null; q: string } = { kind: W.categories[0]!.id, q: '' };

export function WorkHome({ nav }: { nav: Navigate }) {
  const { w, session } = useApp();
  const { compact } = useSpacing();
  const [kind, setKind] = useState(kept.kind);
  const [q, setQ] = useState(kept.q);
  const [found, setFound] = useState<Found | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [box, setBox] = useState(0);
  const asked = useRef(0);
  Object.assign(kept, { kind, q });
  const load = useCallback(
    async (after?: string) => {
      const n = ++asked.current;
      // A search looks through every kind of work; the chips are for looking around.
      const query = [q.trim() ? `q=${encodeURIComponent(q.trim())}` : kind ? `category=${kind}` : '', after ? `after=${after}` : ''].filter(Boolean).join('&');
      const r = await session.api.get<Found>(`/v1/work${query ? `?${query}` : ''}`);
      if (n !== asked.current) return;
      if (!r.ok) return setProblem(workProblem(w, r));
      setProblem(null);
      setFound((f) => (after && f ? { ...r.data, items: [...f.items, ...r.data.items] } : r.data));
    },
    [kind, q, session, w],
  );
  useEffect(() => {
    const t = setTimeout(() => void load(), q ? 200 : 0);
    return () => clearTimeout(t);
  }, [load, q]);
  const P = parts.work;
  const columns = compact || box < P.twoFrom ? 1 : box >= P.threeFrom ? 3 : 2;
  const cell = box ? Math.floor((box - P.gap * (columns - 1)) / columns) : 0;
  const words = q.trim();
  return (
    <Page testID="work">
      <KeyboardGroup style={{ gap: parts.page.stackGap }}>
        <Padded>
          <View style={{ gap: space.md, paddingTop: space.sm }} onLayout={(e) => setBox(e.nativeEvent.layout.width)}>
            <TextField label={w.t('work.search')} value={q} onChangeText={setQ} autoCorrect={false} returnKeyType="search" maxLength={100} testID="work-query" />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              <Button size="sm" variant="secondary" icon="add" label={w.t('work.offer')} onPress={() => nav.open('discover.work-offers')} testID="work-offer" />
              <Button size="sm" variant="secondary" icon="services" label={w.t('talent.projects')} onPress={() => nav.open('discover.projects')} testID="work-projects" />
              {found?.yours ? <Button size="sm" variant="secondary" icon="services" label={w.t('work.yours')} onPress={() => nav.open('discover.work-mine')} testID="work-yours" /> : null}
            </View>
            <ChipTabs quiet label={w.t('work.kinds')} value={words ? null : kind} onChange={(c) => { setFound(null); setQ(''); setKind(c); }} wrap={box >= P.twoFrom} tabs={W.categories.map((c) => ({ value: c.id, label: kindWords(w, c.id) }))} testID="work-kind" />
          </View>
        </Padded>
        <Padded>
          {problem ? (
            <Banner tone="info" icon="offline" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="work-problem" />
          ) : !found ? (
            <Skeleton shape="list" rows={4} />
          ) : (
            <View style={{ gap: space.lg }}>
              {found.items.length ? (
                <View accessibilityRole="list" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: P.gap }} testID="work-items">
                  {found.items.map((c, k) => [
                    // One promoted service after the first (registers/ads.v1.json places.work).
                    adSpots('work', found.items.length).includes(k) && !words ? <View key="ad" style={{ width: cell || '100%' }}><AdSlot nav={nav} place="work" topic={kind} /></View> : null,
                    <WorkCardView key={c.id} card={c} width={cell || undefined} stacked={columns === 3} onAsk={() => askFor(nav, c.id)} onView={() => openService(nav, c.id)} />,
                  ])}
                </View>
              ) : (
                <View style={{ gap: space.sm }} testID="work-empty">
                  <Text variant="heading.card" accessibilityRole="header">{words ? w.t('work.noneFor', { q: words }) : w.t('work.none')}</Text>
                  <Text variant="body.secondary" tone="secondary">{w.t(words ? 'work.tryAnother' : 'work.noneBody')}</Text>
                </View>
              )}
              {found.more ? <Button variant="secondary" fullWidth label={w.t('work.more')} loading={adding} onPress={() => { setAdding(true); void load(found.items.at(-1)!.id).finally(() => setAdding(false)); }} testID="work-more" /> : null}
              <Text variant="body.secondary" tone="secondary" testID="work-note">{w.t('work.note')}</Text>
            </View>
          )}
        </Padded>
      </KeyboardGroup>
    </Page>
  );
}
