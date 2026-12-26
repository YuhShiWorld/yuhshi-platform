/**
 * YuhWallet (MVP2 section 9; owner 2026-12-16; registers/points.v1.json): your YuhPoints, split by whether they can ever
 * be cashed out, the week's "you showed up" progress (no streaks), how to earn, and what changed. Only you see it.
 */
import { CouldntLoad } from '../components/CouldntLoad';
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { space } from '@yuhshi/tokens';
import { planNames } from '@yuhshi/contracts';
import { formatMoney } from '@yuhshi/registers';
import { planIncludes } from '@yuhshi/registers/billing';
import { cashOutCents, earnRule, points as POINTS } from '@yuhshi/registers/points';
import { Banner, Button, Card, Choice, Row, Skeleton, Text } from '@yuhshi/ui';
import { CART_ICON } from '../components/CartButton';
import { withConfirm } from '../components/Confirm';
import { useApp } from '../context';
import { useCart } from '../cart';
import { buy } from '../pay';
import { useOwnMoney } from '../show-hide';
import { Padded, Page, Section } from '../components/Chrome';
import type { Navigate } from './Shell';

type Wallet = {
  plan: string;
  giftChoice: 'points' | 'cash';
  cashOut: { minimumPoints: number | null; pointsPer10Usd: number | null; open: boolean; thisMonth: { points: number; amountMinor: number; status: string } | null };
  canEarn: boolean;
  spending: number;
  cashable: number;
  pointsPerUsd: number;
  week: { days: number; needed: number; earned: boolean };
  schedule: { id: string; points: number; per: string; dayMax?: number; today?: number; monthMax?: number; done?: boolean }[];
  history: { id: string; amount: number; source: string; rule: string; at: string; cashable: boolean }[];
};

/** What each ledger line is called: an earning rule, a plan's bonus, or Life's welcome. */
function lineName(w: { t: (k: WordKey, v?: Record<string, string | number>) => string }, rule: string): string {
  if (rule.startsWith('plan-bonus-')) return w.t('wallet.line.planBonus');
  if (rule === 'life-welcome') return w.t('wallet.line.lifeWelcome');
  return w.t(`wallet.rule.${rule}` as WordKey);
}

export function YuhWallet({ nav }: { nav: Navigate }) {
  const { w, session } = useApp();
  const own = useOwnMoney();
  const inside = useCart().items.filter((i) => i.state === 'in').length;
  const [data, setData] = useState<Wallet | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState<{ text: string; where: 'choice' | 'cash' } | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const r = await session.api.get<Wallet>('/v1/me/points');
    if (r.ok) setData(r.data);
    else setProblem(r.kind === 'offline' ? w.t('wallet.offline') : (r.message ?? w.t('common.somethingWrong')));
  }, [session, w]);
  useEffect(() => {
    void load();
  }, [load]);
  if (!data)
    return (
      <Page testID="screen-profile.wallet">
        <Padded>{problem ? <CouldntLoad onRetry={() => { setProblem(null); void load(); }} message={problem} testID="wallet-problem" /> : <Skeleton shape="record" />}</Padded>
      </Page>
    );
  const n = (x: number) => w.number(x);
  const weekly = earnRule('weekly-bonus').points;
  const usd = (cents: number) => `\u2068${formatMoney(cents, 'USD', w.lang as never)}\u2069`;
  const share = (POINTS.gifts.receiverShare as Record<string, number>)[data.plan] ?? POINTS.gifts.receiverShare.free;
  const cash = data.cashOut;
  const cashCents = cash.minimumPoints !== null ? cashOutCents(data.plan, data.cashable) : null;
  const choose = async (choice: 'points' | 'cash') => {
    setData({ ...data, giftChoice: choice });
    const r = await session.api.post('/v1/me/gifts/choice', { choice });
    setNote({ where: 'choice', text: r.ok ? w.t('wallet.saved') : r.kind === 'offline' ? w.t('wallet.offline') : (r.message ?? w.t('common.somethingWrong')) });
    if (!r.ok) void load();
  };
  const cashOut = async () => {
    if (cashCents === null) return;
    setBusy(true);
    setNote(null);
    const r = await withConfirm(() => session.api.post<{ amountMinor: number }>('/v1/me/points/cash-out', { points: data.cashable }));
    setBusy(false);
    if (r.ok) {
      setNote({ where: 'cash', text: w.t('payouts.cashDone', { amount: usd(r.data.amountMinor) }) });
      void load();
    } else if (r.code !== 'confirmNeeded') setNote({ where: 'cash', text: r.kind === 'offline' ? w.t('wallet.offline') : (r.message ?? w.t('common.somethingWrong')) });
  };
  return (
    <Page testID="screen-profile.wallet">
      <Padded>
        <View style={{ gap: space.md, paddingTop: space.md }}>
          <Card testID="wallet-balance">
            <View style={{ gap: space.xs }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                <View style={{ flex: 1, minWidth: 0, gap: space.xs }}>
                  <Text variant="meta.footnote" tone="secondary">
                    {w.t('wallet.points')}
                  </Text>
                  <Text variant="heading.section" {...own.aloud} testID="wallet-spending">
                    {own.say(n(data.spending + data.cashable))}
                  </Text>
                </View>
                {own.eye(w.t('wallet.points'), 'wallet-eye')}
              </View>
              <Text variant="body.secondary" tone="secondary" testID="wallet-split">
                {data.cashable > 0 ? w.t('wallet.split', { spend: own.say(n(data.spending)), cash: own.say(n(data.cashable)) }) : w.t('wallet.allSpending')}
              </Text>
            </View>
          </Card>
          {data.canEarn ? null : (
            <Banner tone="info" icon="safety" message={w.t('wallet.ageFirst')} action={{ label: w.t('wallet.ageFirstButton'), onPress: () => nav.open('settings.age-check') }} testID="wallet-age-first" />
          )}
          <Text variant="body.secondary" testID="wallet-week">
            {data.week.earned ? w.t('wallet.weekDone', { points: n(weekly) }) : w.t('wallet.week', { days: n(data.week.days), needed: n(data.week.needed), points: n(weekly) })}
          </Text>
          <Text variant="meta.footnote" tone="secondary">
            {w.t('wallet.noStreaks')}
          </Text>
        </View>
      </Padded>
      {/* Gifts you receive (owner, 2026-12-16): how gifts paid with money arrive, and cash-out on Pro and above. */}
      <Section title={w.t('wallet.giftsTitle')}>
        <Padded>
          <View style={{ gap: space.sm, paddingVertical: space.sm }}>
            {cash.minimumPoints === null ? (
              <Text variant="body.secondary" testID="wallet-choice-points-only">{w.t('wallet.choicePointsOnly')}</Text>
            ) : (
              <Choice order={{ fixed: 'pairs' }}
                label={w.t('wallet.choiceLabel')}
                value={data.giftChoice}
                onChange={(v) => v && void choose(v as 'points' | 'cash')}
                options={[{ value: 'points', label: w.t('wallet.choice.points') }, { value: 'cash', label: w.t('wallet.choice.cash') }]}
                testID="wallet-choice"
                flush
              />
            )}
            {note?.where === 'choice' ? <Text variant="meta.footnote" tone="secondary" accessibilityLiveRegion="polite" testID="wallet-choice-note">{note.text}</Text> : null}
            <Text variant="meta.footnote" tone="secondary" testID="wallet-choice-share">{w.t('wallet.choiceNote', { share: w.number(share, { style: 'percent' }) })}</Text>
          </View>
        </Padded>
      </Section>
      {cash.minimumPoints !== null && cash.pointsPer10Usd !== null ? (
        <Section title={w.t('wallet.cashTitle')}>
          <Padded>
            <View style={{ gap: space.sm, paddingVertical: space.sm }} testID="wallet-cash">
              <Text variant="body.secondary" tone="secondary" testID="wallet-cash-rate">
                {w.t('wallet.cashRate', { points: n(cash.pointsPer10Usd), amount: usd(1000), minimum: usd(POINTS.cashOut.minimumUsd * 100) })}
              </Text>
              {!cash.open ? (
                <Banner tone="info" icon="pending" message={w.t('wallet.cashClosed')} testID="wallet-cash-closed" />
              ) : cash.thisMonth ? (
                <Text variant="body.secondary" testID="wallet-cash-requested">{w.t('payouts.cashAsked', { points: own.say(n(cash.thisMonth.points)), amount: own.say(usd(cash.thisMonth.amountMinor)) })}</Text>
              ) : cashCents !== null ? (
                <Button fullWidth icon="on-its-way" label={w.t('wallet.cashButton', { points: n(data.cashable), amount: usd(cashCents) })} loading={busy} onPress={() => void cashOut()} testID="wallet-cash-out" />
              ) : (
                <Text variant="body.secondary" testID="wallet-cash-short">{w.t('wallet.cashShort', { have: own.say(n(data.cashable)), minimum: n(cash.minimumPoints) })}</Text>
              )}
              {note?.where === 'cash' ? <Text variant="meta.footnote" tone="secondary" accessibilityLiveRegion="polite" testID="wallet-cash-note">{note.text}</Text> : null}
            </View>
          </Padded>
        </Section>
      ) : null}
      {/* The plan, and what can be added to it (registers/billing.v1.json). YuhPub Hours only where the plan has YuhPub. */}
      <Section>
        <Row icon="yuh-pass" title={w.t('plans.rowTitle')} detail={({ ...planNames.pass, ...planNames.org } as Record<string, string>)[data.plan] ?? planNames.pass.free} onPress={() => nav.open('profile.plans')} testID="wallet-plan" />
        <Row icon={CART_ICON} title={w.t('cart.title')} detail={inside ? w.tn('cart.things', inside) : w.t('cart.row')} onPress={() => nav.open('profile.cart')} testID="wallet-cart" />
        <Row icon="pay-card" title={w.t('paying.title')} detail={w.t('paying.row')} onPress={() => nav.open('profile.paying')} testID="wallet-paying" />
        <Row icon="rail-gift" title={w.t('giftShop.title')} detail={w.t('giftShop.row')} onPress={() => nav.open('profile.gifts')} testID="wallet-gift-shop" />
        <Row icon="pay-bank" title={w.t('payouts.title')} detail={w.t('payouts.row')} onPress={() => nav.open('profile.getting-paid')} testID="wallet-getting-paid" />
        <Row icon="pay-receipt" title={w.t('receipts.title')} detail={w.t('receipts.row')} onPress={() => nav.open('profile.receipts')} testID="wallet-receipts" />
        <Row icon="yuh-pass" title={planNames.addon.giftPass} detail={w.t('giftPass.row')} onPress={() => nav.open('profile.gift-pass')} testID="wallet-gift-pass" />
        <Row icon="storage" title={w.t('kept.title')} detail={w.t('kept.row')} onPress={() => nav.open('profile.kept')} testID="wallet-storage" />
        {planIncludes(data.plan, 'plus') ? <Row icon="live" title={planNames.addon.liveHours} detail={w.t('wallet.hoursRow')} onPress={() => void buy({ kind: 'hours', id: 'liveHours' })} testID="wallet-hours" /> : null}
      </Section>
      <Section title={w.t('wallet.howTitle')}>
        {data.schedule.map((r) => (
          <Row
            key={r.id}
            icon={r.done ? 'check' : 'rising'}
            title={w.t(`wallet.rule.${r.id}` as WordKey)}
            detail={[
              w.t('wallet.plus', { points: n(r.points) }),
              r.per === 'once' ? (r.done ? w.t('wallet.done') : w.t('wallet.once')) : null,
              r.dayMax !== undefined ? w.t('wallet.today', { today: n(r.today ?? 0), max: n(r.dayMax) }) : null,
              r.monthMax !== undefined ? w.t('wallet.monthMax', { n: n(r.monthMax) }) : null,
            ]
              .filter(Boolean)
              .join(' · ')}
            testID={`wallet-rule-${r.id}`}
          />
        ))}
      </Section>
      <Padded>
        <Text variant="meta.footnote" tone="secondary" testID="wallet-rules-note">
          {w.t('wallet.rulesNote', { rate: n(data.pointsPerUsd) })}
        </Text>
      </Padded>
      {data.history.length ? (
        <Section title={w.t('wallet.historyTitle')}>
          {data.history.map((h) => (
            <Row key={h.id} icon={h.amount > 0 ? 'add' : 'forward'} title={lineName(w, h.rule)} detail={`${own.say(`${h.amount > 0 ? '+' : ''}${n(h.amount)}`)} · ${w.ago(h.at).short}`} testID={`wallet-line-${h.id}`} />
          ))}
        </Section>
      ) : (
        <Padded>
          <Text variant="body.secondary" tone="secondary" testID="wallet-empty">
            {w.t('wallet.empty')}
          </Text>
        </Padded>
      )}
    </Page>
  );
}
