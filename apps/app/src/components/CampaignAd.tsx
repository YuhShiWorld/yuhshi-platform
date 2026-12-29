/**
 * A creator's video as an ad (registers/ads.v1.json creators), on the page the business and the creator share: the business
 * asks with a last day, the creator says yes with that day or an earlier one, or no, and takes a yes back with one tap.
 */
import { useState } from 'react';
import { View } from 'react-native';
import { ads as R, rightsDay } from '@yuhshi/registers/ads';
import { space } from '@yuhshi/tokens';
import { Banner, Button, Text } from '@yuhshi/ui';
import { dayWords, openAds } from '../ads';
import type { MadeVideo, PlaceView } from '../campaign';
import { useApp } from '../context';
import type { Navigate } from '../screens/Shell';
import { AppSheet } from './AppSheet';
import { DayField } from './DayField';

const ahead = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

export function LendVideo({ v, p, name, nav, act }: { v: MadeVideo; p: PlaceView; /** The other side. */ name: string; nav: Navigate; act: (path: string, body?: Record<string, unknown>) => Promise<string | null> }) {
  const { w } = useApp();
  const brand = p.role === 'brand';
  const ad = v.ad ?? null;
  const [open, setOpen] = useState(false);
  const [until, setUntil] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const from = rightsDay(new Date());
  const mayAsk = brand && v.mayAd === true && (!ad || ad.state === 'ended');
  if (!mayAsk && (!ad || ad.state === 'ended' || (ad.state === 'no' && !brand))) return null;
  const go = async (what: string, path: string, body: Record<string, unknown> = {}) => {
    setBusy(what);
    const bad = await act(`videos/${v.id}/${path}`, body);
    setBusy(null);
    setProblem(bad);
    if (!bad) setOpen(false);
  };
  const show = () => {
    setProblem(null);
    setUntil(brand ? ahead(R.creators.defaultDays) : ad!.until);
    setOpen(true);
  };
  const says = mayAsk ? null : w.t(ad!.state === 'yes' ? 'camp.ad.may' : ad!.state === 'no' ? 'camp.ad.saidNo' : brand ? 'camp.ad.asked' : 'camp.ad.wants', { name, day: dayWords(w, ad!.until) });
  const small = (label: string, onPress: () => void, id: string) => <Button size="sm" variant="secondary" label={label} accessibilityLabel={`${label}: ${v.title || w.t('search.video')}`} loading={busy === 'stop'} onPress={onPress} testID={`${id}-${v.id}`} />;
  const stop = () => void go('stop', 'ad-stop');
  return (
    <View style={{ gap: space.sm, alignItems: 'flex-start' }} testID={`lend-${v.id}`}>
      {says ? <Text variant="body.primary" accessibilityLiveRegion="polite" testID={`lend-says-${v.id}`}>{says}</Text> : null}
      {mayAsk ? small(w.t('camp.ad.use'), show, 'lend-ask')
        : ad!.state === 'asked' ? (brand ? small(w.t('camp.ad.back'), stop, 'lend-stop') : small(w.t('camp.ad.answer'), show, 'lend-answer'))
          : ad!.state === 'yes' ? (brand ? small(w.t('ads.title'), () => openAds(nav, p.campaign.orgId!), 'lend-ads') : small(w.t('camp.ad.stop'), stop, 'lend-stop')) : null}
      {problem && !open ? <Text variant="body.secondary" accessibilityRole="alert" testID={`lend-problem-${v.id}`}>{problem}</Text> : null}
      {open ? (
        <AppSheet open title={w.t('camp.ad.use')} onClose={() => setOpen(false)} testID="lend-sheet" footer={
          <View style={{ gap: space.sm }}>
            <Button fullWidth label={w.t(brand ? 'camp.ad.ask' : 'camp.ad.yes')} loading={busy === 'yes'} onPress={() => void go('yes', brand ? 'ad' : 'ad-answer', brand ? { until } : { yes: true, until })} testID="lend-yes" />
            {brand ? null : <Button fullWidth variant="secondary" label={w.t('camp.ad.no')} loading={busy === 'no'} onPress={() => void go('no', 'ad-answer', { yes: false })} testID="lend-no" />}
          </View>
        }>
          <View style={{ gap: space.md }}>
            <Text variant="body.primary">{w.t(brand ? 'camp.ad.askSays' : 'camp.ad.yesSays', { name })}</Text>
            <DayField today={from} fields={[{ label: w.t('camp.ad.last'), value: until, onChange: setUntil, min: from, max: brand ? ahead(R.creators.maxDays) : ad!.until, testID: 'lend-until' }]} />
            {problem ? <Banner tone="warning" icon="failed" message={problem} testID="lend-sheet-problem" /> : null}
          </View>
        </AppSheet>
      ) : null}
    </View>
  );
}
