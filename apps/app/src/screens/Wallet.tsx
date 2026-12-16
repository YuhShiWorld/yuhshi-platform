/**
 * YuhWallet (MVP2 section 9; owner 2026-12-16; registers/points.v1.json): your YuhPoints, split by whether they can ever
 * be cashed out, the week's "you showed up" progress (no streaks), how to earn, and what changed. Only you see it.
 */
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { space } from '@yuhshi/tokens';
import { earnRule } from '@yuhshi/registers/points';
import { Banner, Card, Row, Skeleton, Text } from '@yuhshi/ui';
import { useApp } from '../context';
import { Padded, Page, Section } from '../components/Chrome';
import type { Navigate } from './Shell';

type Wallet = {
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
  const [data, setData] = useState<Wallet | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    void session.api.get<Wallet>('/v1/me/points').then((r) => {
      if (r.ok) setData(r.data);
      else setProblem(r.kind === 'offline' ? w.t('wallet.offline') : (r.message ?? w.t('common.somethingWrong')));
    });
  }, [session, w]);
  if (!data)
    return (
      <Page testID="screen-profile.wallet">
        <Padded>{problem ? <Banner tone="info" icon="offline" message={problem} testID="wallet-problem" /> : <Skeleton shape="record" />}</Padded>
      </Page>
    );
  const n = (x: number) => w.number(x);
  const weekly = earnRule('weekly-bonus').points;
  return (
    <Page testID="screen-profile.wallet">
      <Padded>
        <View style={{ gap: space.md, paddingTop: space.md }}>
          <Card testID="wallet-balance">
            <View style={{ gap: space.xs }}>
              <Text variant="meta.footnote" tone="secondary">
                {w.t('wallet.points')}
              </Text>
              <Text variant="heading.section" testID="wallet-spending">
                {n(data.spending + data.cashable)}
              </Text>
              <Text variant="body.secondary" tone="secondary" testID="wallet-split">
                {data.cashable > 0 ? w.t('wallet.split', { spend: n(data.spending), cash: n(data.cashable) }) : w.t('wallet.allSpending')}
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
            <Row key={h.id} icon={h.amount > 0 ? 'add' : 'forward'} title={lineName(w, h.rule)} detail={`${h.amount > 0 ? '+' : ''}${n(h.amount)} · ${w.ago(h.at).short}`} testID={`wallet-line-${h.id}`} />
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
