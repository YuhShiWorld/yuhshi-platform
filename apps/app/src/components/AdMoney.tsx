/**
 * An ad's money (registers/ads.v1.json ways, learning, gather, left): the three ways to pay in plain words, amounts that
 * wait until tomorrow, "Still learning", and what is left after the business's own costs, for its owner alone.
 */
import { useState } from 'react';
import { View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { ads as R, adWays, bigChange, highestCents, lowestCents, mostCents, resultOf, targetKept, type AdPay, type AdWay } from '@yuhshi/registers/ads';
import { space } from '@yuhshi/tokens';
import { Banner, Button, Card, Text, TextField } from '@yuhshi/ui';
import { usd, type AdView } from '../ads';
import { useApp } from '../context';
import { centsOf, plain } from '../screens/MarketSell';
import { useOwnMoney } from '../show-hide';
import { PickCards } from './AdParts';
import { AppSheet } from './AppSheet';

const goalOf = (ad: AdView) => ad.campaign?.goal ?? 'traffic';
export const wayOf = (ad: AdView): AdWay => ad.bidWay ?? 'cap';
const bidLabel: Record<AdPay, WordKey> = { views: 'ads.b.bidViews', clicks: 'ads.b.bidClicks', done: 'ads.b.bidClicks', leads: 'ads.b.bidLeads', messages: 'ads.b.bidMessages' };

/** How you pay, and the one amount that way needs. */
export function WayToPay({ ad, bid, target, daily, onBid, onTarget, onWay, err }: { ad: AdView; bid: string; target: string; daily: number; onBid: (t: string) => void; onTarget: (t: string) => void; onWay: (way: AdWay) => void; err: (k: string) => { error?: string } }) {
  const { w } = useApp();
  const way = wayOf(ad);
  const result = resultOf(goalOf(ad));
  return (
    <>
      <PickCards<AdWay> label={w.t('ads.way.title')} value={way} onChange={onWay} options={adWays.map((x) => ({ value: x, label: w.t(`ads.way.${x}` as WordKey), hint: w.t(`ads.way.${x}Hint` as WordKey) }))} testID="ad-way" />
      {way === 'cap' ? <TextField label={w.t(bidLabel[ad.payBy])} hint={w.t('ads.b.bidHint', { low: usd(w, lowestCents(ad.payBy)), high: usd(w, highestCents(ad.payBy)) })} value={bid} onChangeText={onBid} keyboardType="decimal-pad" maxLength={8} {...err('bidCents')} testID="ad-bid" /> : null}
      {way === 'target' ? <TextField label={w.t('ads.way.targetFor', { what: w.t(`ads.res.${result}` as WordKey) })} hint={`${w.t('ads.way.from', { low: usd(w, lowestCents(ad.payBy)) })} ${w.t(targetKept(ad.payBy, goalOf(ad)) ? 'ads.way.kept' : 'ads.way.aimed')}`} value={target} onChangeText={onTarget} keyboardType="decimal-pad" maxLength={8} {...err('targetCents')} testID="ad-target" /> : null}
      {way === 'most' && daily > 0 ? <Text variant="body.secondary" tone="secondary" testID="ad-way-most-says">{w.t('ads.way.mostSays', { price: usd(w, mostCents(ad.payBy, daily)), what: w.t(`ads.res.${ad.payBy}` as WordKey) })}</Text> : null}
    </>
  );
}

/** Said before a change that starts the learning again, for an ad that is running. */
export function LearnAgain({ ad, why }: { ad: AdView; why: 'content' | 'where' | 'amount' }) {
  const { w } = useApp();
  return ad.state === 'running' ? <Banner tone="info" icon="pending" message={w.t(`ads.learn.${why}` as WordKey)} testID="ad-learn-again" /> : null;
}
/** Whether what is typed is a change big enough for that; what already waits was said when it was typed. */
export const amountsStartAgain = (ad: AdView, x: { bid: number | null; target: number | null; daily: number | null }): boolean =>
  (x.daily !== null && x.daily !== ad.later?.dailyCents && bigChange(ad.dailyCents, x.daily)) || (wayOf(ad) === 'cap' && x.bid !== null && x.bid !== ad.later?.bidCents && bigChange(ad.bidCents, x.bid)) || (wayOf(ad) === 'target' && !!ad.targetCents && x.target !== null && x.target !== ad.later?.targetCents && bigChange(ad.targetCents, x.target));

/** One quiet line under where the ad stands. */
export function StillLearning({ ad }: { ad: AdView }) {
  const { w } = useApp();
  return ad.learning ? <Text variant="body.secondary" tone="secondary" testID="ad-learning">{w.t('ads.learn.soFar', { n: w.number(ad.learning.views), of: w.number(ad.learning.of) })}</Text> : null;
}

/** Higher amounts that wait until the day changes: what will change, now, or take it back. */
export function Waiting({ ad, busy, onChange }: { ad: AdView; busy: boolean; onChange: (body: object) => void }) {
  const { w } = useApp();
  if (!ad.later) return null;
  const { dailyCents, bidCents, targetCents } = ad.later;
  const lines: Array<[string, number]> = [
    ...(dailyCents ? [[w.t('ads.b.daily'), dailyCents] as [string, number]] : []),
    ...(bidCents ? [[w.t(bidLabel[ad.payBy]), bidCents] as [string, number]] : []),
    ...(targetCents ? [[w.t('ads.way.targetFor', { what: w.t(`ads.res.${resultOf(goalOf(ad))}` as WordKey) }), targetCents] as [string, number]] : []),
  ];
  return (
    <Card testID="ad-later">
      <View style={{ gap: space.sm }}>
        <Text variant="heading.card" accessibilityRole="header">{w.t('ads.later.title')}</Text>
        {lines.map(([k, v]) => (
          <View key={k} accessible accessibilityLabel={`${k}: ${usd(w, v)}`} style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: space.md }}>
            <Text variant="body.primary" tone="secondary">{k}</Text>
            <Text variant="body.primary" style={{ fontWeight: '700' }}>{usd(w, v)}</Text>
          </View>
        ))}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          <Button size="sm" label={w.t('ads.later.now')} disabled={busy} onPress={() => onChange({ now: true })} testID="ad-later-now" />
          <Button size="sm" variant="secondary" label={w.t('ads.later.back')} disabled={busy} onPress={() => onChange({ later: null })} testID="ad-later-back" />
        </View>
      </View>
    </Card>
  );
}

/** What is left: only the owner of the business gets it from the server. */
export function WhatIsLeft({ ad, busy, onChange, err }: { ad: AdView; busy: boolean; onChange: (body: object) => void; err: (k: string) => { error?: string } }) {
  const { w } = useApp();
  const own = useOwnMoney();
  const money = (n: number | null) => (n === null ? '' : plain(w, n));
  const [cost, setCost] = useState(money(ad.left?.costCents ?? null));
  const [worth, setWorth] = useState(money(ad.left?.worthCents ?? null));
  const [wrong, setWrong] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  if (!ad.left) return null;
  const { left } = ad;
  const read = (t: string) => (t.trim() ? centsOf(t) : null);
  const save = () => {
    const bad = cost.trim() && read(cost) === null ? 'costCents' : worth.trim() && read(worth) === null ? 'worthCents' : null;
    setWrong(bad);
    if (!bad) onChange({ costCents: read(cost), worthCents: read(worth) });
    return !bad;
  };
  const said = (k: string) => (wrong === k ? { error: w.t('market.notAPrice') } : err(k));
  return (
    <Card testID="ad-left">
      <View style={{ gap: space.sm }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm }}>
          <Text variant="heading.card" accessibilityRole="header" style={{ flex: 1, minWidth: 0 }}>{w.t('ads.left.title')}</Text>
          {left.cents === null ? null : own.eye(w.t('ads.left.title'), 'ad-left-eye')}
        </View>
        {left.cents === null ? <Text variant="body.primary" testID="ad-left-few">{w.t('ads.left.few', { n: w.number(R.few) })}</Text> : <Text variant="heading.section" {...own.aloud} testID="ad-left-cents">{own.say(usd(w, left.cents))}</Text>}
        <View><Button size="sm" variant="secondary" label={w.t('ads.left.costs')} onPress={() => setOpen(true)} testID="ad-left-open" /></View>
      </View>
      <AppSheet open={open} title={w.t('ads.left.costs')} onClose={() => setOpen(false)} testID="ad-left-sheet" footer={<Button fullWidth label={w.t('ads.left.save')} loading={busy} onPress={() => { if (save()) setOpen(false); }} testID="ad-left-save" />}>
        <View style={{ gap: space.md }}>
          <TextField label={w.t('ads.left.cost')} value={cost} onChangeText={setCost} keyboardType="decimal-pad" maxLength={10} {...said('costCents')} testID="ad-left-cost" />
          <TextField label={w.t('ads.left.worth')} hint={w.t('ads.left.worthHint')} value={worth} onChangeText={setWorth} keyboardType="decimal-pad" maxLength={10} {...said('worthCents')} testID="ad-left-worth" />
          <Text variant="meta.footnote" tone="secondary">{w.t('ads.left.hint')}</Text>
        </View>
      </AppSheet>
    </Card>
  );
}

/** What an amount a day has room for at the highest price one can cost: as written, a share of the day, or the target where it is for that very thing. */
export function bringsWords(w: ReturnType<typeof useApp>['w'], ad: AdView, x: { bid: number; target: number; daily: number }): string | null {
  const way = wayOf(ad);
  const price = ad.payBy === 'done' ? lowestCents('done') : way === 'cap' ? x.bid : way === 'most' ? (x.daily ? mostCents(ad.payBy, x.daily) : 0) : targetKept(ad.payBy, goalOf(ad)) ? x.target : 0;
  const n = price ? Math.floor(ad.payBy === 'views' ? (x.daily / price) * 1000 : x.daily / price) : 0;
  return n > 0 ? w.tn(ad.payBy === 'views' ? 'ads.b.mostViews' : ad.payBy === 'done' ? 'ads.b.mostDone' : ad.payBy === 'leads' ? 'ads.b.mostLeads' : ad.payBy === 'messages' ? 'ads.b.mostMessages' : 'ads.b.mostTaps', n, { count: w.number(n) }) : null;
}
