/**
 * YuhGifts, the Gift Shop (Master Blueprint L25; registers/gifts.v1.json shop): every gift with its price here, the ones
 * someone has and can still give back, gifts on their way to them, and what keeps giving calm: receiving on or off, a
 * day to think, a monthly limit and a break. No offers, countdowns or totals. Only its owner sees any of it.
 */
import { useCallback, useEffect, useState } from 'react';
import { Image, Platform, View } from 'react-native';
import { partsFor } from '@yuhshi/registers/gift-circles';
import { isCultureId } from '@yuhshi/registers/culture-art';
import { giving as G, gift as giftById, type Gift } from '@yuhshi/registers/gifts';
import { giftSale } from '@yuhshi/registers/points';
import { space } from '@yuhshi/tokens';
import { Banner, Button, Check, Choice, Row, Skeleton, Text, useTheme } from '@yuhshi/ui';
import type { ApiResult } from '../api';
import { AppSheet } from '../components/AppSheet';
import { Padded, Page, Section } from '../components/Chrome';
import { withConfirm } from '../components/Confirm';
import { AboutGift, GiftGrid, giftMeaning, GiftStill } from '../components/GiftsSheet';
import { useApp } from '../context';
import { useCultureGifts } from '../culture-art';
import { openCircles } from '../gift-circles';
import { giftMoments } from '../gift-moments';
import { useLocalPrice } from '../local-price';
import { buy } from '../pay';
import { useReducedMotion } from '../reduced-motion';
import { breakable, isolate } from '../text-breaks';
import type { Navigate } from './Shell';

type Mine = { gift: string; left: number; refundable: number; until: string | null };
type Wait = { id: string; readyAt: string; ready: boolean };
type Coming = { id: string; gift: string; from: string | null; together?: boolean; checked?: boolean; readyAt?: string; points?: number; cashMinor?: number };
type Stop = 'age-check' | 'country-closed' | 'paused' | 'restricted' | 'daily-limit' | 'unused-limit' | 'monthly-limit' | 'new-account-limit';
type Shop = { stop: Stop | null; roomMinor: number; prices: Record<string, { eachCents: number; pack: number }>; mine: Mine[]; thinkFirst: boolean; waits: Wait[]; coming: Coming[] };
type Giving = { receiving: boolean; monthlyLimitMinor: number | null; pendingLimit: { minor: number | null; from: string } | null; coolingOff: boolean; pausedUntil: string | null; defaultMonthlyLimitMinor?: number | null };
const MOMENT = 160;
const LIMITS = [10, 25, 50, 100, 250, 500];
const BREAKS = ['1', '3', '6', '12'] as const;

/** A gift's moment: it moves and never fades. The still with reduced motion, in Lite, and in the phone apps for now. */
function Moment({ g }: { g: Gift }) {
  const { lite } = useApp();
  const { scheme } = useTheme();
  const reduced = useReducedMotion();
  const art = giftMoments[g.id];
  if (!art || lite || reduced || Platform.OS !== 'web') return <GiftStill id={g.id} lite={lite} {...(isCultureId(g.id) ? { size: MOMENT } : {})} />;
  return <Image source={scheme === 'dark' ? art.dark : art.light} style={{ width: MOMENT, height: MOMENT }} accessibilityIgnoresInvertColors />;
}

export function Gifts({ nav }: { nav: Navigate }) {
  const { w, session, lite } = useApp();
  const price = useLocalPrice();
  const cultures = useCultureGifts();
  const [shop, setShop] = useState<Shop | null>(null);
  const [giving, setGiving] = useState<Giving | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [picked, setPicked] = useState<Gift | null>(null);
  const [n, setN] = useState<string | null>(null);
  const [back, setBack] = useState<Mine | null>(null);
  const [resting, setResting] = useState(false);
  const [months, setMonths] = useState<(typeof BREAKS)[number]>('1');
  const [busy, setBusy] = useState<string | null>(null);
  const says = useCallback((r: ApiResult<unknown>) => (r.ok ? null : r.kind === 'offline' ? w.t('giftShop.offline') : (r.message ?? w.t('common.somethingWrong'))), [w]);
  const load = useCallback(async () => {
    const [s, g] = await Promise.all([session.api.get<Shop>('/v1/gifts/shop'), session.api.get<Giving>('/v1/me/giving')]);
    if (s.ok) setShop(s.data);
    if (g.ok) setGiving(g.data);
    setProblem(says(s) ?? says(g));
  }, [session, says]);
  useEffect(() => {
    void load();
  }, [load]);
  if (!shop || !giving)
    return (
      <Page testID="screen-profile.gifts">
        <Padded>{problem ? <Banner tone="info" icon="offline" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="gift-shop-problem" /> : <Skeleton shape="record" />}</Padded>
      </Page>
    );

  const change = async (what: string, run: () => Promise<ApiResult<Shop>>, words: string | null) => {
    setBusy(what);
    const r = await run();
    setBusy(null);
    setBack(null);
    if (r.ok) setShop(r.data);
    setProblem(says(r));
    setDone(r.ok ? words : null);
  };
  const set = async (what: string, body: object) => {
    setBusy(what);
    const r = await withConfirm(() => session.api.post<Giving>('/v1/me/giving', body));
    setBusy(null);
    if (!r.ok && r.code === 'confirmNeeded') return;
    setResting(false);
    setDone(null);
    if (r.ok) setGiving({ ...giving, ...r.data });
    setProblem(says(r));
    if (r.ok) void session.api.get<Shop>('/v1/gifts/shop').then((s) => s.ok && setShop(s.data));
  };
  const open = (g: Gift, count?: number) => {
    setDone(null);
    const p = shop.prices[g.id];
    // Taken down since this page was opened.
    if (!p) return;
    setPicked(g);
    setN(String(count ?? p.pack));
  };
  const culture = cultures.find((c) => c.id === picked?.id);
  const cost = picked ? (shop.prices[picked.id] ?? null) : null;
  const amounts = cost ? G.shop.amounts.map((x) => x * cost.pack).filter((x, i) => i === 0 || x * cost.eachCents <= shop.roomMinor) : [];
  const count = Number(n ?? 0);
  if (cost && count && !amounts.includes(count)) amounts.push(count);
  const total = cost ? count * cost.eachCents : 0;
  const saleId = picked ? `${picked.id}:${count}` : '';
  const thought = !shop.thinkFirst || shop.waits.some((x) => x.id === saleId && x.ready);
  const pay = async () => {
    const how = await buy({ kind: 'gift', id: saleId });
    if (how === 'closed') return void load();
    setPicked(null);
    await load();
    setDone(w.t(how === 'paid' ? 'giftShop.bought' : 'giftShop.paidSoon'));
  };
  const named = (id: string, k: number) => (k === 1 ? giftById(id).name : w.t('giftShop.count', { gift: isolate(giftById(id).name), n: w.number(k) }));
  const time = (at: string) => w.date(at, { dateStyle: 'medium', timeStyle: 'short' });
  const limit = giving.monthlyLimitMinor ?? giving.defaultMonthlyLimitMinor ?? null;
  const limits = [...new Set([...LIMITS, ...(limit ? [limit / 100] : [])])].sort((a, b) => a - b);

  return (
    <Page testID="screen-profile.gifts">
      <Padded>
        <View style={{ gap: space.md, paddingTop: space.lg }}>
          {problem ? <Banner tone="warning" icon="failed" message={problem} testID="gift-shop-problem" /> : done ? <Banner tone="success" icon="check" message={done} testID="gift-shop-done" /> : null}
          {shop.stop ? (
            <Banner
              tone="info"
              icon="pending"
              message={w.t(`giftShop.stop.${shop.stop}`, { price: price(G.safety.newAccount.maxBuyPerDayUsd * 100) })}
              {...(shop.stop === 'age-check' ? { action: { label: w.t('payouts.need.age'), onPress: () => nav.open('settings.age-check') } } : {})}
              testID="gift-shop-stop"
            />
          ) : null}
          <Text variant="body.secondary" tone="secondary">{w.t('giftShop.intro')}</Text>
        </View>
      </Padded>
      <Section>
        <Row icon="rail-gift" title={w.t('album.title')} detail={w.t('album.row')} onPress={() => nav.open('profile.gift-album')} testID="gift-album" />
        <Row icon="friends" title={w.t('circle.title')} detail={w.t('circle.row')} onPress={() => openCircles(nav)} testID="gift-circles" />
      </Section>
      {shop.mine.length ? (
        <Section title={w.t('giftShop.yours')}>
          {shop.mine.map((m) => (
            <Row key={m.gift} icon="rail-gift" title={named(m.gift, m.left)} detail={m.until ? w.t('giftShop.until', { date: w.date(m.until) }) : w.t('giftShop.keeps')} {...(m.refundable ? { onPress: () => setBack(m) } : {})} testID={`gift-mine-${m.gift}`} />
          ))}
        </Section>
      ) : null}
      {shop.waits.length ? (
        <Section title={w.t('giftShop.waiting')}>
          {shop.waits.map((x) => {
            const s = giftSale(x.id)!;
            return <Row key={x.id} icon="pending" title={named(s.gift, s.n)} detail={x.ready ? w.t('giftShop.waitReady') : w.t('giftShop.waitUntil', { time: time(x.readyAt) })} onPress={() => open(giftById(s.gift), s.n)} testID={`gift-wait-${s.gift}`} />;
          })}
        </Section>
      ) : null}
      <Padded>
        <View style={{ gap: space.lg, paddingTop: space.lg }}>
          <GiftGrid sold picked={null} onPick={(g) => open(g)} under={(g) => (shop.prices[g.id] ? price(shop.prices[g.id]!.eachCents) : null)} />
        </View>
      </Padded>
      {shop.coming.length ? (
        <Section title={w.t('giftShop.coming')} hint={w.t('giftShop.comingNote')}>
          {shop.coming.map((c) => (
            <Row
              key={c.id}
              icon="on-its-way"
              title={c.together ? w.t('circle.comingFrom', { gift: isolate(giftById(c.gift).name) }) : c.from ? w.t('giftShop.comingFrom', { gift: isolate(giftById(c.gift).name), name: isolate(breakable(`@${c.from}`)) }) : giftById(c.gift).name}
              detail={c.checked ? w.t('giftShop.comingCheck') : c.cashMinor ? w.t('giftShop.comingCash', { price: price(c.cashMinor), date: w.date(c.readyAt!) }) : w.t('giftShop.comingPoints', { points: w.number(c.points ?? 0), date: w.date(c.readyAt!) })}
              testID={`gift-coming-${c.id}`}
            />
          ))}
        </Section>
      ) : null}
      <Section title={w.t('giftShop.control')}>
        <Check label={w.t('giftShop.receive')} hint={w.t('giftShop.receiveHint')} checked={giving.receiving} onChange={(on) => void set('receiving', { receiving: on })} testID="gift-receive" />
        <Check label={w.t('giftShop.thinkFirst')} hint={w.t('giftShop.thinkFirstHint')} checked={giving.coolingOff} onChange={(on) => void set('think', { coolingOff: on })} testID="gift-think" />
        <Padded>
          <View style={{ gap: space.sm, paddingVertical: space.md }}>
            <Text variant="body.secondary">{w.t('giftShop.limit')}</Text>
            <Choice flush layout="menu" order={{ fixed: 'amounts' }} label={w.t('giftShop.limit')} value={limit ? String(limit / 100) : 'none'} onChange={(v) => void set('limit', { monthlyLimitUsd: v === 'none' ? null : Number(v) })} options={[{ value: 'none', label: w.t('giftShop.noLimit') }, ...limits.map((x) => ({ value: String(x), label: price(x * 100) }))]} testID="gift-limit" />
            {giving.pendingLimit ? <Text variant="meta.footnote" tone="secondary" testID="gift-limit-soon">{w.t('giftShop.limitSoon', { time: time(giving.pendingLimit.from) })}</Text> : null}
          </View>
        </Padded>
        <Row icon="pause" title={w.t('giftShop.break')} detail={giving.pausedUntil ? w.t('giftShop.breakOn', { date: w.date(giving.pausedUntil) }) : w.t('giftShop.breakHint')} onPress={() => setResting(true)} testID="gift-break" />
      </Section>

      <AppSheet
        open={picked !== null}
        title={picked?.name ?? ''}
        onClose={() => setPicked(null)}
        footer={
          shop.stop || !cost ? undefined : total > shop.roomMinor ? (
            <Text variant="body.secondary" align="center" testID="gift-too-much">{w.t('giftShop.tooMuch')}</Text>
          ) : (
            <View style={{ gap: space.sm }}>
              {thought ? (
                <Button fullWidth icon="lock" label={count === 1 ? w.t('giftShop.buyOne', { price: price(total) }) : w.t('giftShop.buy', { n: w.number(count), price: price(total) })} onPress={() => void pay()} testID="gift-buy" />
              ) : shop.waits.some((x) => x.id === saleId) ? null : (
                <Button fullWidth label={w.t('giftShop.think')} loading={busy === 'wait'} onPress={() => void change('wait', () => session.api.post<Shop>('/v1/gifts/waits', { id: saleId }), null).then(() => setPicked(null))} testID="gift-wait" />
              )}
              {picked && partsFor(picked.id).length ? <Button fullWidth variant="secondary" icon="friends" label={w.t('circle.together')} onPress={() => { const id = picked.id; setPicked(null); openCircles(nav, id); }} testID="gift-together" /> : null}
              {shop.waits.some((x) => x.id === saleId) ? <Button fullWidth variant="ghost" label={w.t('giftShop.away')} loading={busy === 'away'} onPress={() => void change('away', () => session.api.del<Shop>(`/v1/gifts/waits/${encodeURIComponent(saleId)}`), null).then(() => setPicked(null))} testID="gift-wait-away" /> : null}
            </View>
          )
        }
        testID="gift-sheet"
      >
        {picked && cost ? (
          <View style={{ gap: space.md }}>
            <View style={{ alignItems: 'center' }}><Moment g={picked} /></View>
            {culture ? <AboutGift gift={culture} /> : <Text variant="body.primary" align="center">{giftMeaning(w, picked)}</Text>}
            {shop.stop ? <Text variant="body.secondary" tone="secondary" align="center" testID="gift-sheet-stop">{w.t(`giftShop.stop.${shop.stop}`, { price: price(G.safety.newAccount.maxBuyPerDayUsd * 100) })}</Text> : null}
            {!shop.stop && amounts.length > 1 ? <Choice flush order={{ fixed: 'amounts' }} label={w.t('giftShop.howMany')} value={n} onChange={setN} options={amounts.map((x) => ({ value: String(x), label: w.t('giftShop.amount', { n: w.number(x), price: price(x * cost.eachCents) }) }))} layout="list" testID="gift-amount" /> : null}
            {shop.stop ? null : <Text variant="meta.footnote" tone="secondary" align="center">{shop.thinkFirst && !thought ? w.t('giftShop.thinkNote') : w.t('gifts.each', { price: price(cost.eachCents), days: G.rules.refundUnusedDays })}</Text>}
          </View>
        ) : null}
      </AppSheet>
      <AppSheet
        open={back !== null}
        title={back ? named(back.gift, back.left) : ''}
        onClose={() => setBack(null)}
        footer={
          <View style={{ gap: space.sm }}>
            <Button fullWidth variant="secondary" label={w.t('giftShop.back', { n: w.number(back?.refundable ?? 0) })} loading={busy === 'back'} onPress={() => back && void change('back', () => session.api.post<Shop>('/v1/gifts/refunds', { gift: back.gift }), w.t('giftShop.backDone'))} testID="gift-back-yes" />
            <Button fullWidth variant="ghost" label={w.t('common.cancel')} onPress={() => setBack(null)} testID="gift-back-no" />
          </View>
        }
        testID="gift-back-sheet"
      >
        {back ? (
          <View style={{ gap: space.md }}>
            <View style={{ alignItems: 'center' }}><GiftStill id={back.gift} lite={lite} /></View>
            <Text variant="body.primary">{w.t('giftShop.backSure', { n: w.number(back.refundable) })}</Text>
          </View>
        ) : null}
      </AppSheet>
      <AppSheet
        open={resting}
        title={w.t('giftShop.break')}
        onClose={() => setResting(false)}
        footer={
          <View style={{ gap: space.sm }}>
            <Button fullWidth label={w.t('giftShop.breakYes')} loading={busy === 'break'} onPress={() => void set('break', { pauseMonths: Number(months) })} testID="gift-break-yes" />
            <Button fullWidth variant="ghost" label={w.t('common.cancel')} onPress={() => setResting(false)} testID="gift-break-no" />
          </View>
        }
        testID="gift-break-sheet"
      >
        <View style={{ gap: space.md }}>
          <Text variant="body.primary">{w.t('giftShop.breakHint')}</Text>
          <Choice flush order={{ fixed: 'amounts' }} label={w.t('giftShop.breakFor')} value={months} onChange={setMonths} options={BREAKS.map((m) => ({ value: m, label: w.tn('giftShop.months', Number(m)) }))} layout="list" testID="gift-break-months" />
        </View>
      </AppSheet>
    </Page>
  );
}
