/**
 * Plans (registers/billing.v1.json): the YuhPass someone has and until when, every plan with what it costs them now,
 * the people in their YuhPass Fam, and what they bought. Prices come from the server; what a plan includes comes from
 * the registers the features themselves read, so this screen can't promise something YuhShi doesn't do. No plan is
 * pushed: every button looks the same, nothing counts down and nothing is ticked beforehand.
 */
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { planAllowances, planNames, planPrices } from '@yuhshi/contracts';
import type { WordKey } from '@yuhshi/i18n';
import { formatMoney } from '@yuhshi/registers';
import type { PlanTier } from '@yuhshi/registers/billing';
import { points as POINTS } from '@yuhshi/registers/points';
import { iconSize, space } from '@yuhshi/tokens';
import { Banner, Button, Card, Icon, Row, Segmented, Skeleton, Text, useTheme } from '@yuhshi/ui';
import { AppSheet } from '../components/AppSheet';
import { CameThrough } from '../components/CameThrough';
import { Padded, Page, Section } from '../components/Chrome';
import { useApp } from '../context';
import { buy, type PayOrder } from '../pay';
import { isolate } from '../text-breaks';
import { asPrice } from '../price-words';
import type { Navigate } from './Shell';

type Person = { userId: string; username: string | null; displayName: string | null; country: string | null };
type Paid = Exclude<PlanTier, 'free'>;
type Item = { id: string; tier: Paid; period: 'monthly' | 'yearly' | 'once'; amountMinor?: number; fullMinor?: number; extend?: boolean; founders?: boolean; note?: string };
export type PlansData = {
  plan: string;
  endsAt: string | null;
  /** It goes on by itself (chosen in Paying). */
  renews?: boolean;
  /** The business whose seat gives them this plan. */
  seatIn?: string | null;
  familyOf: Person | null;
  family: { seats: number; people: Array<Person & { state: 'invited' | 'in' }> } | null;
  invites: Person[];
  currency: string;
  items: Item[];
  pubHours: Record<Paid, number>;
  open: boolean;
  test: boolean;
};
/** Taking someone out, taking back a question nobody answered yet, or leaving: each asked once more. */
type Sure = { kind: 'leave' } | { kind: 'out' | 'back'; person: Person };

const SURE = {
  leave: { title: 'plans.leave', body: 'plans.leaveSure', yes: 'plans.leave' },
  out: { title: 'plans.takeOut', body: 'plans.takeOutSure', yes: 'plans.takeOutYes' },
  back: { title: 'plans.takeBack', body: 'plans.takeBackSure', yes: 'plans.takeBackYes' },
} as const;

export function Plans({ nav }: { nav: Navigate }) {
  const { w, session } = useApp();
  const [data, setData] = useState<PlansData | null>(null);
  const [bought, setBought] = useState<Array<PayOrder & { paidAt: string }>>([]);
  const [period, setPeriod] = useState<'monthly' | 'yearly'>('monthly');
  const [problem, setProblem] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [sure, setSure] = useState<Sure | null>(null);
  const [busy, setBusy] = useState(false);
  const says = useCallback((r: { ok: boolean; kind?: string; message?: string | null }) => (r.ok ? null : r.kind === 'offline' ? w.t('plans.offline') : (r.message ?? w.t('common.somethingWrong'))), [w]);
  const load = useCallback(async () => {
    const [r, o] = await Promise.all([session.api.get<PlansData>('/v1/pay/plans'), session.api.get<{ items: Array<PayOrder & { paidAt: string }> }>('/v1/me/orders')]);
    if (r.ok) setData(r.data);
    if (o.ok) setBought(o.data.items);
    setProblem(says(r));
  }, [session, says]);
  useEffect(() => {
    void load();
  }, [load]);

  if (!data)
    return (
      <Page testID="screen-profile.plans">
        <Padded>{problem ? <Banner tone="info" icon="offline" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="plans-problem" /> : <Skeleton shape="record" />}</Padded>
      </Page>
    );

  const nameOf = (p: Person) => isolate(p.displayName ?? (p.username ? `@${p.username}` : w.t('video.someone')));
  const sureName = !sure ? '' : sure.kind !== 'leave' ? nameOf(sure.person) : data.familyOf ? nameOf(data.familyOf) : '';
  const planName = ({ ...planNames.pass, ...planNames.org } as Record<string, string>)[data.plan] ?? planNames.pass.free;
  const act = async (run: () => Promise<{ ok: boolean; kind?: string; message?: string | null }>) => {
    setBusy(true);
    const r = await run();
    setBusy(false);
    setSure(null);
    await load();
    if (!r.ok) setProblem(says(r));
  };
  const get = async (id: string) => {
    await buy({ kind: 'plan', id });
    void load();
  };
  // Year against twelve months, worked out from what this person is asked for.
  const full = (id: string) => data.items.find((i) => i.id === id)?.fullMinor;
  const [month, year] = [full('plus:monthly') ?? planPrices.pass.plus.monthly, full('plus:yearly') ?? planPrices.pass.plus.yearly];
  const saves = Math.floor((1 - year / (12 * month)) * 100) / 100;
  const shown = data.items.filter((i) => i.period === period || i.period === 'once');
  const status = data.seatIn
    ? w.t('biz.seatFrom', { business: isolate(data.seatIn) })
    : data.familyOf
    ? w.t('plans.now.family', { name: nameOf(data.familyOf) })
    : data.plan === 'free'
      ? w.t('plans.now.freeBody')
      : data.plan === 'life'
        ? w.t('plans.now.life')
        : data.endsAt
          ? w.t(data.renews ? 'plans.now.renews' : 'plans.now.until', { date: w.date(data.endsAt) })
          : w.t('plans.now.given');

  return (
    <Page testID="screen-profile.plans">
      <Padded>
        <View style={{ gap: space.md, paddingTop: space.md }}>
          <Card testID="plans-now">
            <View style={{ gap: space.xs }}>
              <Text variant="heading.section">{data.plan === 'free' ? w.t('plans.now.free', { plan: isolate(planName) }) : planName}</Text>
              <Text variant="body.secondary" tone="secondary" testID="plans-status">{status}</Text>
              {data.seatIn ? (
                <View style={{ alignItems: 'flex-start', paddingTop: space.xs }}>
                  <Button size="sm" variant="secondary" label="YuhBusiness" onPress={() => nav.open('business.home')} testID="plans-business" />
                </View>
              ) : null}
              {data.endsAt && !data.familyOf && !data.seatIn ? (
                <View style={{ alignItems: 'flex-start', paddingTop: space.xs }}>
                  <Button size="sm" variant="secondary" label={w.t('paying.title')} onPress={() => nav.open('profile.paying')} testID="plans-paying" />
                </View>
              ) : null}
              {data.familyOf ? (
                <View style={{ alignItems: 'flex-start', paddingTop: space.xs }}>
                  <Button size="sm" variant="secondary" label={w.t('plans.leave')} onPress={() => setSure({ kind: 'leave' })} testID="plans-leave" />
                </View>
              ) : null}
            </View>
          </Card>
          {data.familyOf || data.seatIn ? null : <CameThrough />}
          {data.invites.map((p) => (
            <Card key={p.userId} testID={`plans-invite-${p.userId}`}>
              <View style={{ gap: space.md }}>
                <Text variant="body.primary">{w.t('plans.invited', { name: nameOf(p) })}</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                  <Button size="sm" label={w.t('plans.join')} loading={busy} onPress={() => void act(() => session.api.post('/v1/me/family/answer', { ownerId: p.userId, yes: true }))} testID="plans-join" />
                  <Button size="sm" variant="secondary" label={w.t('plans.notNow')} disabled={busy} onPress={() => void act(() => session.api.post('/v1/me/family/answer', { ownerId: p.userId, yes: false }))} testID="plans-not-now" />
                </View>
              </View>
            </Card>
          ))}
          {problem ? <Banner tone="warning" icon="failed" message={problem} testID="plans-problem" /> : null}
        </View>
      </Padded>

      {data.family ? (
        <Section title={w.t('plans.familyTitle')} hint={w.t('plans.familyHint', { used: w.number(data.family.people.length + 1), n: w.number(data.family.seats) })}>
          {data.family.people.map((p) => (
            <Row key={p.userId} icon="friends" title={nameOf(p)} {...(p.state === 'invited' ? { detail: w.t('plans.asked') } : p.username ? { detail: isolate(`@${p.username}`) } : {})} action accessibilityLabel={w.t(p.state === 'in' ? 'plans.takeOut' : 'plans.takeBack', { name: nameOf(p) })} onPress={() => setSure({ kind: p.state === 'in' ? 'out' : 'back', person: p })} testID={`plans-member-${p.userId}`} />
          ))}
          {data.family.people.length + 1 < data.family.seats ? <Row icon="add" title={w.t('plans.ask')} action onPress={() => setAsking(true)} testID="plans-ask" /> : null}
        </Section>
      ) : null}

      {data.plan === 'life' ? null : (
        <Padded>
          <View style={{ gap: space.md }}>
            <Segmented
              label={w.t('plans.period')}
              showLabel={false}
              value={period}
              onChange={setPeriod}
              options={[
                { value: 'monthly', label: w.t('plans.monthly') },
                { value: 'yearly', label: w.t('plans.yearly'), hint: w.t('plans.yearlySaves', { percent: w.number(saves, { style: 'percent' }) }) },
              ]}
              testID="plans-period"
            />
            {shown.map((i) => (
              <PlanCard currency={data.currency} key={i.id} item={i} hours={data.pubHours[i.tier]} seats={data.family?.seats ?? planPrices.pass.fam.seats} onGet={() => void get(i.id)} />
            ))}
            <Text variant="meta.footnote" tone="secondary">{w.t('plans.openNote')}</Text>
          </View>
        </Padded>
      )}

      {bought.length ? (
        <Section title={w.t('plans.boughtTitle')}>
          {bought.map((o) => (
            <Row key={o.orderId} icon={o.status === 'needs-attention' ? 'pending' : 'check'} title={o.title ?? ''} detail={[asPrice(formatMoney(o.amountMinor, o.currency, w.lang as never)), w.date(o.paidAt)].join(' · ')} testID={`plans-order-${o.orderId}`} />
          ))}
        </Section>
      ) : null}

      <AskSheet open={asking} taken={new Set(data.family?.people.map((p) => p.userId))} nameOf={nameOf} onClose={() => setAsking(false)} onAsk={(p) => {
        setAsking(false);
        void act(() => session.api.post('/v1/me/family/invite', { userId: p.userId }));
      }} />
      <AppSheet
        open={sure !== null}
        title={sure ? w.t(SURE[sure.kind].title, { name: sureName }) : ''}
        onClose={() => setSure(null)}
        footer={
          <View style={{ gap: space.sm }}>
            <Button fullWidth variant="destructive" loading={busy} label={w.t(SURE[sure?.kind ?? 'leave'].yes)} onPress={() => sure && void act(() => session.api.del(`/v1/me/family/${sure.kind === 'leave' ? 'me' : sure.person.userId}`))} testID="plans-sure" />
            <Button fullWidth variant="ghost" label={w.t(sure?.kind === 'leave' ? 'plans.stay' : 'common.cancel')} onPress={() => setSure(null)} testID="plans-unsure" />
          </View>
        }
        testID="plans-sure-sheet"
      >
        <Text variant="body.primary">{sure ? w.t(SURE[sure.kind].body, { name: sureName }) : ''}</Text>
      </AppSheet>
    </Page>
  );
}

/** What each plan adds, read from the registers and contracts the features use. */
export function planPoints(w: ReturnType<typeof useApp>['w'], tier: Paid, hours: number, seats: number): string[] {
  const n = (x: number) => w.number(x);
  const a = planAllowances[tier];
  const share = (t: Paid) => w.t('plans.f.gifts', { share: w.number(POINTS.gifts.receiverShare[t], { style: 'percent' }) });
  const all = (t: 'plus' | 'pro' | 'max') => w.t('plans.includes', { plan: planNames.pass[t] });
  const pub = w.tn('plans.f.pub', hours, { count: n(hours) });
  const bonus = w.t('plans.f.points', { points: n(a.bonusPoints) });
  switch (tier) {
    case 'plus':
      return [w.t('plans.f.hopHd'), w.t('plans.f.goVideo'), pub, bonus];
    case 'pro':
      return [all('plus'), w.t('plans.f.cash'), pub, bonus];
    case 'max':
      return [all('pro'), share('max'), pub, bonus];
    case 'fam':
      return [w.t('plans.f.seats', { n: n(seats), others: n(seats - 1) }), all('max'), w.t('plans.f.pubShared', { hours: n(hours) }), w.t('plans.f.pointsShared', { points: n(a.bonusPoints) })];
    case 'life':
      return [w.t('plans.f.life'), all('pro'), share('life'), pub, w.t('plans.f.welcome', { points: n(POINTS.lifeWelcome) })];
  }
}

function PlanCard({ item, currency, hours, seats, onGet }: { item: Item; currency: string; hours: number; seats: number; onGet: () => void }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const name = planNames.pass[item.tier];
  const price = item.fullMinor === undefined ? null : asPrice(formatMoney(item.fullMinor, currency, w.lang as never));
  const per: Record<Item['period'], WordKey> = { monthly: 'plans.aMonth', yearly: 'plans.aYear', once: 'plans.once' };
  return (
    <Card testID={`plan-${item.id}`}>
      <View style={{ gap: space.md }}>
        <View style={{ gap: space.xxs }}>
          <Text variant="heading.card" accessibilityRole="header">{name}</Text>
          {price ? <Text variant="body.primary" testID={`plan-price-${item.id}`}>{w.t(per[item.period], { price })}</Text> : null}
          {item.founders ? <Text variant="meta.footnote" tone="secondary">{w.t('plans.founders', { n: w.number(planPrices.pass.life.foundersLimit) })}</Text> : null}
        </View>
        <View style={{ gap: space.sm }}>
          {planPoints(w, item.tier, hours, seats).map((line) => (
            <View key={line} style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' }}>
              <Icon name="check" size={iconSize.sm} color={colors.brand.text} />
              <Text variant="body.secondary" style={{ flex: 1 }}>{line}</Text>
            </View>
          ))}
        </View>
        {item.note ? (
          <Text variant="body.secondary" tone="secondary" testID={`plan-note-${item.id}`}>{item.note}</Text>
        ) : (
          <View style={{ alignItems: 'flex-start' }}>
            <Button size="sm" label={item.extend ? w.t(item.period === 'yearly' ? 'plans.addYear' : 'plans.addMonth') : w.t('plans.get', { plan: name })} onPress={onGet} testID={`plan-get-${item.id}`} />
          </View>
        )}
      </View>
    </Card>
  );
}

/** People who keep up with this person too, to ask into the family (the same people YuhGo can ring). */
function AskSheet({ open, taken, nameOf, onClose, onAsk }: { open: boolean; taken: ReadonlySet<string>; nameOf: (p: Person) => string; onClose: () => void; onAsk: (p: Person) => void }) {
  const { w, session } = useApp();
  const [people, setPeople] = useState<Person[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    setPeople(null);
    setProblem(null);
    void session.api.get<{ people: Person[] }>('/v1/go/people').then((r) => (r.ok ? setPeople(r.data.people) : setProblem(r.kind === 'offline' ? w.t('plans.offline') : (r.message ?? w.t('common.somethingWrong')))));
  }, [open, session, w]);
  const left = people?.filter((p) => !taken.has(p.userId));
  return (
    <AppSheet open={open} title={w.t('plans.askTitle')} onClose={onClose} testID="plans-ask-sheet">
      <View style={{ gap: space.md }}>
        <Text variant="body.secondary" tone="secondary">{w.t('plans.askBody')}</Text>
        {problem ? <Banner tone="info" icon="offline" message={problem} testID="plans-ask-problem" /> : !left ? <Skeleton shape="list" /> : left.length ? (
          <View>
            {left.map((p) => (
              <Row key={p.userId} icon="friends" title={nameOf(p)} {...(p.username ? { detail: isolate(`@${p.username}`) } : {})} action onPress={() => onAsk(p)} testID={`plans-ask-${p.userId}`} />
            ))}
          </View>
        ) : (
          <Text variant="body.primary" testID="plans-ask-none">{w.t('plans.askNone')}</Text>
        )}
      </View>
    </AppSheet>
  );
}
