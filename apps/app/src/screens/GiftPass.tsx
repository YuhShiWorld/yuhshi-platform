/**
 * YuhAddon Gift Pass (registers/gift-pass.v1.json): a YuhPass for someone who keeps up with you too. What someone gave
 * you comes first, with your answer; then giving one: who, which plan, how long. Nobody is told what it cost, and you
 * are never told which plan they have.
 */
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { planNames } from '@yuhshi/contracts';
import { formatMoney } from '@yuhshi/registers';
import { giftPass as R, type GiftPeriod, type GiftTier } from '@yuhshi/registers/gift-pass';
import { space } from '@yuhshi/tokens';
import { Banner, Button, Card, Row, Segmented, Skeleton, Text } from '@yuhshi/ui';
import type { ApiResult } from '../api';
import { AppSheet } from '../components/AppSheet';
import { Padded, Page, Section } from '../components/Chrome';
import { useApp } from '../context';
import { buy } from '../pay';
import { asPrice } from '../price-words';
import { breakable, isolate } from '../text-breaks';

type Person = { userId: string; username: string | null; displayName: string | null };
type Pass = { id: string; person: Person | null; tier: GiftTier; period: GiftPeriod; at: string; openUntil: string };
type Given = Pass & { state: 'waiting' | 'used' | 'back'; moneyBack: boolean };
type Data = { got: Pass[]; given: Given[] };
type Item = { id: string; tier: GiftTier; period: GiftPeriod; amountMinor: number; note?: string };
type Choices = { currency: string; open: boolean; items: Item[] };

export function GiftPass() {
  const { w, session } = useApp();
  const [data, setData] = useState<Data | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [sure, setSure] = useState<{ did: 'no' | 'back'; pass: Pass } | null>(null);
  const [people, setPeople] = useState<Person[] | null>(null);
  const [asking, setAsking] = useState(false);
  const [to, setTo] = useState<Person | null>(null);
  const [choices, setChoices] = useState<Choices | null>(null);
  const [period, setPeriod] = useState<GiftPeriod>('monthly');
  const says = useCallback((r: ApiResult<unknown>) => (r.ok ? null : r.kind === 'offline' ? w.t('giftPass.offline') : (r.message ?? w.t('common.somethingWrong'))), [w]);
  const load = useCallback(async () => {
    const r = await session.api.get<Data>('/v1/me/gift-passes');
    if (r.ok) setData(r.data);
    return says(r);
  }, [session, says]);
  useEffect(() => {
    void load().then(setProblem);
  }, [load]);
  const choose = useCallback(async (p: Person) => {
    setAsking(false);
    setTo(p);
    setChoices(null);
    const r = await session.api.get<Choices>(`/v1/me/gift-passes/choices?to=${encodeURIComponent(p.userId)}`);
    if (r.ok) setChoices(r.data);
    else {
      setTo(null);
      setProblem(says(r));
    }
  }, [session, says]);
  const nameOf = (p: Person | null) => isolate(p?.displayName ?? (p?.username ? `@${p.username}` : w.t('video.someone')));
  const what = (p: Pass) => w.t(p.period === 'yearly' ? 'giftPass.forYear' : 'giftPass.forMonth', { plan: isolate(planNames.pass[p.tier]) });
  const answer = async (p: Pass, did: 'use' | 'no' | 'back') => {
    setBusy(p.id);
    setProblem(null);
    setDone(null);
    const r = await session.api.post(`/v1/me/gift-passes/${p.id}`, { did });
    setSure(null);
    await load();
    setBusy(null);
    if (!r.ok) return setProblem(says(r));
    setDone(did === 'use' ? w.t('giftPass.usedNow', { plan: isolate(planNames.pass[p.tier]) }) : did === 'no' ? w.t('giftPass.saidNo') : w.t('giftPass.takenBack'));
  };
  const openPeople = async () => {
    setAsking(true);
    setPeople(null);
    const r = await session.api.get<{ people: Person[] }>('/v1/go/people');
    if (r.ok) setPeople(r.data.people);
    else {
      setAsking(false);
      setProblem(says(r));
    }
  };
  const get = async (id: string) => {
    const r = await buy({ kind: 'gift-pass', id });
    if (r !== 'closed') setTo(null);
    void load().then(setProblem);
  };

  if (!data)
    return (
      <Page testID="screen-profile.gift-pass">
        <Padded>{problem ? <Banner tone="info" icon="offline" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => void load().then(setProblem) }} testID="gift-pass-problem" /> : <Skeleton shape="record" />}</Padded>
      </Page>
    );
  return (
    <Page testID="screen-profile.gift-pass">
      <Padded>
        <View style={{ gap: space.md, paddingTop: space.md }}>
          {problem ? <Banner tone="warning" icon="failed" message={problem} testID="gift-pass-problem" /> : done ? <Banner tone="success" icon="check" message={done} testID="gift-pass-done" /> : null}
          {data.got.map((p) => (
            <Card key={p.id} testID={`gift-pass-got-${p.id}`}>
              <View style={{ gap: space.md }}>
                <View style={{ gap: space.xs }}>
                  <Text variant="heading.card" accessibilityRole="header">{w.t('giftPass.got', { name: nameOf(p.person) })}</Text>
                  <Text variant="body.primary">{what(p)}</Text>
                  <Text variant="body.secondary" tone="secondary">{w.t('giftPass.gotNote', { date: w.date(p.openUntil) })}</Text>
                </View>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                  <Button size="sm" label={w.t('giftPass.use')} loading={busy === p.id && !sure} onPress={() => void answer(p, 'use')} testID={`gift-pass-use-${p.id}`} />
                  <Button size="sm" variant="secondary" label={w.t('giftPass.no')} disabled={busy === p.id} onPress={() => setSure({ did: 'no', pass: p })} testID={`gift-pass-no-${p.id}`} />
                </View>
              </View>
            </Card>
          ))}
          <Card testID="gift-pass-give">
            <View style={{ gap: space.md }}>
              <Text variant="heading.card" accessibilityRole="header">{w.t('giftPass.giveTitle')}</Text>
              <Text variant="body.secondary" tone="secondary">{w.t('giftPass.giveBody', { days: w.number(R.openDays) })}</Text>
              <View style={{ alignItems: 'flex-start' }}>
                <Button size="sm" variant="secondary" icon="friends" label={w.t('giftPass.choosePerson')} onPress={() => void openPeople()} testID="gift-pass-person" />
              </View>
            </View>
          </Card>
        </View>
      </Padded>
      {data.given.length ? (
        <Section title={w.t('giftPass.given')} hint={w.t('giftPass.givenHint')}>
          {data.given.map((p) => (
            <Row
              key={p.id}
              icon={p.state === 'used' ? 'check' : p.state === 'waiting' ? 'pending' : 'back'}
              title={nameOf(p.person)}
              detail={[what(p), p.state === 'used' ? w.t('giftPass.is.used') : p.state === 'waiting' ? w.t('giftPass.is.waiting', { date: w.date(p.openUntil) }) : w.t(p.moneyBack ? 'giftPass.is.back' : 'giftPass.is.going')].join(' · ')}
              {...(p.state === 'waiting' ? { action: true, accessibilityLabel: w.t('giftPass.takeBackFrom', { name: nameOf(p.person) }), onPress: () => setSure({ did: 'back' as const, pass: p }) } : {})}
              testID={`gift-pass-given-${p.id}`}
            />
          ))}
        </Section>
      ) : null}

      <AppSheet open={asking} title={w.t('giftPass.choosePerson')} onClose={() => setAsking(false)} testID="gift-pass-people">
        <View style={{ gap: space.md }}>
          <Text variant="body.secondary" tone="secondary">{w.t('giftPass.whoCan')}</Text>
          {!people ? <Skeleton shape="list" /> : people.length ? (
            <View>
              {people.map((p) => <Row key={p.userId} icon="friends" title={nameOf(p)} {...(p.username ? { detail: isolate(breakable(`@${p.username}`)) } : {})} action onPress={() => void choose(p)} testID={`gift-pass-to-${p.userId}`} />)}
            </View>
          ) : <Text variant="body.primary" testID="gift-pass-nobody">{w.t('giftPass.nobody')}</Text>}
        </View>
      </AppSheet>
      <AppSheet open={to !== null} title={w.t('giftPass.forName', { name: nameOf(to) })} onClose={() => setTo(null)} testID="gift-pass-choose">
        {!choices ? <Skeleton shape="list" /> : (
          <View style={{ gap: space.md }}>
            {choices.open ? null : <Banner tone="info" icon="pending" message={w.t('giftPass.closed')} testID="gift-pass-closed" />}
            <Segmented label={w.t('plans.period')} showLabel={false} value={period} onChange={setPeriod} options={[{ value: 'monthly', label: w.t('giftPass.oneMonth') }, { value: 'yearly', label: w.t('giftPass.oneYear') }]} testID="gift-pass-period" />
            {choices.items.filter((i) => i.period === period).map((i) => (
              <Card key={i.id} testID={`gift-pass-item-${i.tier}`}>
                <View style={{ gap: space.sm }}>
                  <Text variant="body.primary" style={{ fontWeight: '700' }}>{planNames.pass[i.tier]}</Text>
                  <Text variant="body.secondary" tone="secondary">{i.note ?? asPrice(formatMoney(i.amountMinor, choices.currency, w.lang as never))}</Text>
                  {i.note || !choices.open ? null : (
                    <View style={{ alignItems: 'flex-start' }}>
                      <Button size="sm" label={w.t('giftPass.giveOne')} accessibilityLabel={`${w.t('giftPass.giveOne')}: ${planNames.pass[i.tier]}`} onPress={() => void get(i.id)} testID={`gift-pass-buy-${i.tier}`} />
                    </View>
                  )}
                </View>
              </Card>
            ))}
            <Text variant="meta.footnote" tone="secondary">{w.t('giftPass.priceNote')}</Text>
          </View>
        )}
      </AppSheet>
      <AppSheet
        open={sure !== null}
        title={w.t(sure?.did === 'back' ? 'giftPass.takeBack' : 'giftPass.no')}
        onClose={() => setSure(null)}
        footer={
          <View style={{ gap: space.sm }}>
            <Button fullWidth {...(sure?.did === 'back' ? { variant: 'destructive' as const } : {})} loading={busy !== null} label={w.t(sure?.did === 'back' ? 'giftPass.takeBack' : 'giftPass.noYes')} onPress={() => sure && void answer(sure.pass, sure.did)} testID="gift-pass-sure" />
            <Button fullWidth variant="ghost" label={w.t('common.cancel')} onPress={() => setSure(null)} testID="gift-pass-unsure" />
          </View>
        }
        testID="gift-pass-sure-sheet"
      >
        <Text variant="body.primary">{w.t(sure?.did === 'back' ? 'giftPass.takeBackSure' : 'giftPass.noSure', { name: nameOf(sure?.pass.person ?? null) })}</Text>
      </AppSheet>
    </Page>
  );
}
