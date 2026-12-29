/**
 * Gift Circles (registers/gift-circles.v1.json): the circles someone is in or was asked to, and beginning one: which gift,
 * for whom, why, in how many parts, for how long, and who is asked. The person it is for never sees any of it before.
 */
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { giftCircles as R, giftsTogether, partsFor, type CircleReason } from '@yuhshi/registers/gift-circles';
import { gift as giftById } from '@yuhshi/registers/gifts';
import { space } from '@yuhshi/tokens';
import { Banner, Button, Choice, Row, Skeleton, Text } from '@yuhshi/ui';
import { AppSheet } from '../components/AppSheet';
import { Padded, Page, Section } from '../components/Chrome';
import { PeoplePick } from '../components/PeoplePick';
import { useApp } from '../context';
import { chosenGift, circleProblem, circleState, giftTaken, nameOf, openCircle, reasonWords, type CircleLine, type CircleView, type Person } from '../gift-circles';
import { useLocalPrice } from '../local-price';
import { isolate } from '../text-breaks';
import { useTaken } from '../use-taken';
import type { Navigate } from './Shell';

type Data = { open: boolean; circles: CircleLine[] };
export function GiftCircles({ nav }: { nav: Navigate }) {
  const { w, session } = useApp();
  const first = useTaken(chosenGift, giftTaken);
  const [data, setData] = useState<Data | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [making, setMaking] = useState(first !== null);
  const load = useCallback(async () => {
    const r = await session.api.get<Data>('/v1/gift-circles');
    if (r.ok) setData(r.data);
    setProblem(circleProblem(w, r));
  }, [session, w]);
  useEffect(() => void load(), [load]);
  if (!data)
    return (
      <Page testID="screen-profile.gift-circles">
        <Padded>{problem ? <Banner tone="info" icon="offline" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="circles-problem" /> : <Skeleton shape="list" />}</Padded>
      </Page>
    );
  const group = (title: string, rows: CircleLine[], id: string) =>
    rows.length ? (
      <Section title={title}>
        {rows.map((c) => <Row key={c.id} icon={c.state === 'open' && !c.joined ? 'friends' : 'rail-gift'} title={w.t('circle.giftFor', { gift: isolate(giftById(c.gift).name), name: nameOf(w, c.receiver) })} detail={circleState(w, c)} onPress={() => openCircle(nav, c.id)} testID={`circle-${id}-${c.id}`} />)}
      </Section>
    ) : null;
  const on = data.circles.filter((c) => c.state === 'open');
  return (
    <Page testID="screen-profile.gift-circles">
      <Padded>
        <View style={{ gap: space.md, paddingTop: space.md }}>
          {problem ? <Banner tone="warning" icon="failed" message={problem} testID="circles-problem" /> : null}
          {data.open ? null : <Banner tone="info" icon="pending" message={w.t('giftShop.stop.country-closed')} testID="circles-closed" />}
          <Text variant="body.secondary" tone="secondary">{w.t('circle.intro')}</Text>
          {data.open ? <View style={{ alignItems: 'flex-start' }}><Button size="sm" icon="add" label={w.t('circle.begin')} onPress={() => setMaking(true)} testID="circle-begin" /></View> : null}
        </View>
      </Padded>
      {group(w.t('circle.asked'), on.filter((c) => !c.joined), 'asked')}
      {group(w.t('circle.open'), on.filter((c) => c.joined), 'open')}
      {group(w.t('circle.past'), data.circles.filter((c) => c.state !== 'open'), 'past')}
      {making && data.open ? <Begin gift={first} onClose={() => setMaking(false)} onMade={(id) => { setMaking(false); openCircle(nav, id); }} /> : null}
    </Page>
  );
}

/** One question at a time, each with what was chosen before it still in reach. */
function Begin({ gift: chosen, onClose, onMade }: { gift: string | null; onClose: () => void; onMade: (id: string) => void }) {
  const { w, session } = useApp();
  const price = useLocalPrice();
  const [people, setPeople] = useState<{ receivers: Person[]; friends: Person[] } | null>(null);
  const [to, setTo] = useState<Person | null>(null);
  const [gift, setGift] = useState<string | null>(chosen);
  const [reason, setReason] = useState<CircleReason | null>(null);
  const [parts, setParts] = useState<string | null>(null);
  const [days, setDays] = useState('7');
  const [ask, setAsk] = useState<string[]>([]);
  const [step, setStep] = useState<'who' | 'what' | 'ask'>('who');
  const [prices, setPrices] = useState<Record<string, { eachCents: number }> | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void session.api.get<{ receivers: Person[]; friends: Person[] }>('/v1/gift-circles/people').then((r) => (r.ok ? setPeople(r.data) : setProblem(circleProblem(w, r))));
    void session.api.get<{ prices: Record<string, { eachCents: number }> }>('/v1/gifts/shop').then((r) => r.ok && setPrices(r.data.prices));
  }, [session, w]);
  const cents = gift && prices ? (prices[gift]?.eachCents ?? null) : null;
  const sizes = gift ? partsFor(gift) : [];
  const pick = (id: string) => {
    setGift(id);
    if (parts && !partsFor(id).includes(Number(parts))) setParts(null);
  };
  const make = async () => {
    setBusy(true);
    const r = await session.api.post<{ circle: CircleView }>('/v1/gift-circles', { gift, to: to!.userId, reason, parts: Number(parts), days: Number(days), ask });
    setBusy(false);
    if (r.ok) return onMade(r.data.circle.id);
    setProblem(circleProblem(w, r));
  };
  const ready = !!gift && !!reason && !!parts;
  return (
    <AppSheet
      open
      title={step === 'who' ? w.t('circle.who') : step === 'what' ? w.t('circle.forName', { name: nameOf(w, to) }) : w.t('circle.askWho')}
      onClose={onClose}
      footer={
        step === 'who' ? undefined : (
          <View style={{ gap: space.sm }}>
            {step === 'what' ? <Button fullWidth label={w.t('common.continue')} needs={[!gift && { say: w.t('need.chooseOne'), field: 'circle-gift' }, !reason && { say: w.t('need.reason'), field: 'circle-reason' }, !parts && { say: w.t('need.chooseOne'), field: 'circle-parts' }]} onPress={() => { setProblem(null); setStep('ask'); }} testID="circle-next" /> : <Button fullWidth label={w.t('circle.start')} needs={[!ask.length && w.t('need.people')]} loading={busy} onPress={() => void make()} testID="circle-start" />}
            <Button fullWidth variant="ghost" label={w.t('common.back')} onPress={() => { setProblem(null); setStep(step === 'ask' ? 'what' : 'who'); }} testID="circle-back" />
          </View>
        )
      }
      testID="circle-sheet"
    >
      <View style={{ gap: space.md }}>
        {problem ? <Banner tone="warning" icon="failed" message={problem} testID="circle-sheet-problem" /> : null}
        {!people ? (problem ? null : <Skeleton shape="list" />) : step === 'who' ? (
          people.receivers.length ? (
            <>
              <Text variant="body.secondary" tone="secondary">{w.t('circle.whoHint')}</Text>
              <PeoplePick people={people.receivers} onPick={(p) => { setTo(p); setAsk((a) => a.filter((x) => x !== p.userId)); setStep('what'); }} testID="circle-to" />
            </>
          ) : <Text variant="body.primary" testID="circle-nobody">{w.t('circle.nobody')}</Text>
        ) : step === 'what' ? (
          <>
            <Choice flush order={{ fixed: 'amounts' }} layout="menu" label={w.t('circle.gift')} value={gift} onChange={pick} options={giftsTogether().map((g) => ({ value: g.id, label: prices?.[g.id] ? `${g.name} · ${price(prices[g.id]!.eachCents)}` : g.name }))} testID="circle-gift" />
            <Choice flush layout="menu" label={w.t('circle.reason')} value={reason} onChange={setReason} options={(R.circle.reasons as CircleReason[]).map((x) => ({ value: x, label: reasonWords(w, x) }))} testID="circle-reason" />
            {gift ? <Choice flush order={{ fixed: 'amounts' }} layout="list" label={w.t('circle.parts')} value={parts} onChange={setParts} options={sizes.map((x) => ({ value: String(x), label: cents ? w.t('circle.partsOf', { n: w.number(x), price: price(Math.max(1, Math.round(cents / x))) }) : w.number(x) }))} testID="circle-parts" /> : null}
            <Choice flush order={{ fixed: 'amounts' }} layout="list" label={w.t('circle.howLong')} value={days} onChange={setDays} options={R.circle.days.map((d) => ({ value: String(d), label: w.tn('circle.days', d, { count: w.number(d) }) }))} testID="circle-days" />
            <Text variant="meta.footnote" tone="secondary">{w.t('circle.rule')}</Text>
          </>
        ) : people.friends.some((p) => p.userId !== to?.userId) ? (
          <>
            <Text variant="body.secondary" tone="secondary">{w.t('circle.askHint', { name: nameOf(w, to) })}</Text>
            <PeoplePick people={people.friends.filter((p) => p.userId !== to?.userId)} chosen={ask} most={R.circle.peopleMax - 1} onPick={(p) => setAsk((a) => (a.includes(p.userId) ? a.filter((x) => x !== p.userId) : [...a, p.userId]))} testID="circle-ask" />
          </>
        ) : <Text variant="body.primary" testID="circle-no-friends">{w.t('circle.noFriends')}</Text>}
      </View>
    </AppSheet>
  );
}
