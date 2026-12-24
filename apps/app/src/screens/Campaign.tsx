/**
 * YuhCampaign (registers/campaign.v1.json; the approved boards): briefs from businesses, what you applied to, what you
 * are making with everything to post and by when, and what is done. Never how many others applied.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { campaign as R } from '@yuhshi/registers/campaign';
import { parts, space } from '@yuhshi/tokens';
import { Banner, Button, ChipTabs, EmptyState, Row, Skeleton, Text, useSpacing } from '@yuhshi/ui';
import { usd } from '../ads';
import { campaignProblem, categoryWords, openBrand, openBrief, openPlace, placeState, WORKING, type BriefCard, type MyPlace } from '../campaign';
import { BriefCardView, Deliverables, LineTabs } from '../components/CampaignParts';
import { Padded, Page, Section } from '../components/Chrome';
import { useApp } from '../context';
import { isolate } from '../text-breaks';
import type { Navigate } from './Shell';

type Tab = 'open' | 'applied' | 'making' | 'done';
type Found = { items: BriefCard[]; more: boolean; brand: boolean };
/** Where the person was, so Back returns there. */
const kept: { tab: Tab; about: string } = { tab: 'open', about: 'all' };

export function CampaignHome({ nav }: { nav: Navigate }) {
  const { w, session } = useApp();
  const { compact } = useSpacing();
  const [tab, setTab] = useState<Tab>(kept.tab);
  const [about, setAbout] = useState(kept.about);
  const [found, setFound] = useState<Found | null>(null);
  const [mine, setMine] = useState<MyPlace[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [box, setBox] = useState(0);
  const asked = useRef(0);
  Object.assign(kept, { tab, about });
  const load = useCallback(async (after?: string) => {
    const n = ++asked.current;
    const q = [about === 'all' ? '' : `category=${about}`, after ? `after=${after}` : ''].filter(Boolean).join('&');
    const [r, m] = await Promise.all([session.api.get<Found>(`/v1/campaigns${q ? `?${q}` : ''}`), after ? null : session.api.get<{ items: MyPlace[] }>('/v1/campaigns/mine')]);
    if (n !== asked.current) return;
    setProblem(campaignProblem(w, r) ?? (m ? campaignProblem(w, m) : null));
    if (r.ok) setFound((f) => (after && f ? { ...r.data, items: [...f.items, ...r.data.items] } : r.data));
    if (m?.ok) setMine(m.data.items);
  }, [about, session, w]);
  useEffect(() => void load(), [load]);
  const P = parts.campaign;
  const columns = compact || box < P.twoFrom ? 1 : box >= P.threeFrom ? 3 : 2;
  const cell = box ? Math.floor((box - P.gap * (columns - 1)) / columns) : undefined;
  const making = mine?.filter((p) => WORKING.includes(p.state)) ?? [];
  const applied = mine?.filter((p) => p.state === 'applied' || p.state === 'no') ?? [];
  const done = mine?.filter((p) => p.state === 'done' || p.state === 'stopped') ?? [];
  const open = (p: MyPlace) => openPlace(nav, p.id);
  const waits = !problem && (tab === 'open' ? !found : !mine);
  const list = (all: MyPlace[]) => all.map((p) => <Row key={p.id} title={isolate(p.title)} detail={`${isolate(p.brand)} · ${usd(w, p.youGetCents)}\n${p.isNew ? `${w.t('work.new')} · ` : ''}${placeState(w, p, 'creator')}`} onPress={() => open(p)} testID={`campaign-mine-${p.id}`} />);
  const none = (key: 'applied' | 'making' | 'done') => <Padded><EmptyState kind="first-use" icon="mission" title={w.t(`camp.none.${key}`)} body={w.t(`camp.noneBody.${key}`)} action={{ label: w.t('camp.tab.open'), onPress: () => setTab('open') }} testID="campaign-none" /></Padded>;
  return (
    <Page testID="screen-campaign.home">
      <Padded>
        <View style={{ gap: space.lg }} onLayout={(e) => setBox(e.nativeEvent.layout.width)}>
          <LineTabs label={w.t('camp.title')} value={tab} onChange={setTab} tabs={(['open', 'applied', 'making', 'done'] as const).map((t) => ({ value: t, label: w.t(`camp.tab.${t}`) }))} testID="campaign-tab" />
          {tab === 'open' ? <ChipTabs label={w.t('camp.about')} value={about} onChange={(v) => { setFound(null); setAbout(v ?? 'all'); }} wrap={box >= P.twoFrom} tabs={[{ value: 'all', label: w.t('ads.all') }, ...R.categories.map((c) => ({ value: c.id, label: categoryWords(w, c.id) }))]} testID="campaign-about" /> : null}
          {problem ? <Banner tone="info" icon="offline" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="campaign-problem" /> : waits ? <Skeleton shape="list" rows={4} /> : null}
          {tab === 'open' && found ? (
            found.items.length ? (
              <View accessibilityRole="list" style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'stretch', gap: P.gap }} testID="campaign-briefs">
                {found.items.map((c) => <BriefCardView key={c.id} card={c} width={cell} onOpen={() => (c.place && c.place.state !== 'withdrawn' ? openPlace(nav, c.place.id) : openBrief(nav, c.id))} />)}
              </View>
            ) : (
              <View style={{ gap: space.xs }} testID="campaign-empty">
                <Text variant="heading.card" accessibilityRole="header">{w.t('camp.empty')}</Text>
                <Text variant="body.secondary" tone="secondary">{w.t('camp.emptyBody')}</Text>
              </View>
            )
          ) : null}
          {tab === 'open' && found?.more ? <Button fullWidth variant="secondary" label={w.t('camp.more')} loading={adding} onPress={() => { setAdding(true); void load(found.items.at(-1)!.id).finally(() => setAdding(false)); }} testID="campaign-more" /> : null}
        </View>
      </Padded>
      {mine && (tab === 'making' || (tab === 'open' && making.length)) ? (making.length ? <Section title={w.t('camp.deliverables')}><Deliverables items={making} onOpen={open} /></Section> : none('making')) : null}
      {mine && tab === 'applied' ? (applied.length ? <Section>{list(applied)}</Section> : none('applied')) : null}
      {mine && tab === 'done' ? (done.length ? <Section>{list(done)}</Section> : none('done')) : null}
      {found && tab === 'open' ? (
        <Section>
          <Row icon="services" title={w.t(found.brand ? 'camp.yourBriefs' : 'camp.forBusiness')} detail={w.t(found.brand ? 'camp.yourBriefsHint' : 'camp.forBusinessHint')} onPress={() => (found.brand ? openBrand(nav, null) : nav.open('business.home'))} testID="campaign-brand" />
        </Section>
      ) : null}
    </Page>
  );
}
